const { test }=require('node:test');
const assert=require('node:assert/strict');
const { randomBytes,randomUUID,createHmac }=require('node:crypto');
const http=require('node:http');
const { Pool }=require('pg');
const { createClient }=require('redis');
const { io:connectSocket }=require('socket.io-client');
const jwt=require('jsonwebtoken');
const { createApp }=require('../app');
const { createRuntime }=require('../config/runtime');
const { attachSignaling }=require('../websocket');
const { startControlWorker }=require('../workers/control.worker');
const { issueKey }=require('../services/api-key.service');
const { scopes }=require('../validators/control');

test('C1 PostgreSQL / Redis / HTTP / Socket.IO acceptance',{
  skip:!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL,timeout:60000
},async t=> {
  const pool=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL,max:15});
  const redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});
  await redis.connect();
  const signingKey=randomBytes(48),operatorSecret=randomBytes(32).toString('hex');
  const namespace='c1-test:'+randomUUID();
  const runtime=createRuntime(pool,redis,{signingKey,namespace,operatorSecret,origins:['http://127.0.0.1:5173'],turnSecret:'test-only-turn-secret',turnUrls:['turn:127.0.0.1:3478?transport=udp']});
  const server=http.createServer(createApp(pool,runtime));
  const io=attachSignaling(server,runtime),worker=startControlWorker(pool,runtime,{intervalMs:60000});
  const sockets=[],tenants=[];
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  async function request(method,path,token,body,key) {
    const response=await fetch(base+path,{method,headers:{...(token?{authorization:`Bearer ${token}`} :{}),...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{})},body:body?JSON.stringify(body):undefined});
    return {status:response.status,body:await response.json()};
  }
  async function app() {
    const tenantId=randomUUID(),applicationId=randomUUID();tenants.push(tenantId);
    await pool.query("INSERT INTO tenants (id,status) VALUES ($1,'active')",[tenantId]);
    await pool.query('INSERT INTO applications (id,tenant_id,credential_hash) VALUES ($1,$2,$3)',[applicationId,tenantId,'test-marker']);
    return {tenantId,applicationId,...await issueKey(pool,{tenantId,applicationId,expiresAt:new Date(Date.now()+3600000)})};
  }
  async function user(application,userId,allowedScopes=scopes,deviceId=randomUUID()) {
    const input={userId,deviceId,platform:'web',scopes:allowedScopes};
    const issued=await request('POST','/api/v1/tokens',application.key,input);
    assert.equal(issued.status,201,JSON.stringify(issued.body));
    const token=issued.body.data.accessToken;
    return {userId,deviceId,token,input,principal:await runtime.tokens.authenticate(token)};
  }
  async function pair(application,name) {
    const a=await user(application,name+'-a'),b=await user(application,name+'-b');
    await pool.query("UPDATE tenants SET policy=jsonb_set(policy,'{allowedPairs}',COALESCE(policy->'allowedPairs','[]'::jsonb)||$2::jsonb) WHERE id=$1",[application.tenantId,JSON.stringify([[a.userId,b.userId]])]);
    return {a,b};
  }
  async function create(a,b,key=randomUUID()) {return request('POST','/api/v1/calls',a.token,{peerIds:[b.userId],kind:'audio',mode:'online'},key);}
  async function action(u,id,actionName,key=randomUUID()) {return request('POST',`/api/v1/calls/${id}/actions`,u.token,{action:actionName},key);}
  async function socket(u) {
    const s=connectSocket(base+'/calls',{auth:{token:u.token},transports:['websocket'],reconnection:false,autoConnect:false});sockets.push(s);
    s.events=[];s.seq=0;s.user=u;
    s.on('event',e=>s.events.push(e));
    await new Promise((resolve,reject)=> {s.once('session',session=>{s.epoch=session.epoch;resolve();});s.once('connect_error',reject);s.connect();});
    return s;
  }
  async function command(s,callId,type,payload={},requestId=randomUUID(),override={}) {
    const envelope={v:1,eventId:randomUUID(),requestId,callId,deviceId:s.user.deviceId,epoch:s.epoch,seq:s.seq++,type,payload,...override};
    return new Promise((resolve,reject)=>s.timeout(3000).emit('command',envelope,(error,result)=>error?reject(error):resolve(result)));
  }
  let application,other;
  try {
    application=await app();other=await app();
    await t.test('readiness checks migrations and Redis',async()=> {
      assert.equal((await request('GET','/health/ready')).status,200);
      const response=await fetch(base+'/health/live',{headers:{origin:'http://evil.invalid'}});
      assert.equal(response.status,200);
      const forbidden=await fetch(base+'/api/v1/calls',{headers:{origin:'http://evil.invalid'}});
      assert.equal(forbidden.status,403);
    });
    await t.test('operator-only provisioning and server-only token exchange',async()=> {
      assert.equal((await request('POST','/api/v1/applications',undefined,{})).status,401);
      const provisioned=await request('POST','/api/v1/applications',operatorSecret,{});
      assert.equal(provisioned.status,201);tenants.push(provisioned.body.data.tenantId);
      assert.match(provisioned.body.data.key,/^ck_/);
      assert.equal((await request('POST','/api/v1/tokens',undefined,{userId:'forged'})).status,401);
    });
    await t.test('default policy denies calls; identity fields and insufficient scopes are rejected',async()=> {
      const a=await user(application,'deny-a'),b=await user(application,'deny-b');
      assert.equal((await create(a,b)).status,403);
      const forged=await request('POST','/api/v1/tokens',application.key,{...a.input,tenantId:other.tenantId});assert.equal(forged.status,400);
      const restricted=await user(application,'read-only',['calls:read']);
      assert.equal((await create(restricted,b)).status,403);
      const binding=await request('POST','/api/v1/tokens',application.key,{...a.input,userId:'impersonator'});assert.equal(binding.status,403);
    });
    await t.test('JWT audience, algorithm, signature, expiration and session revocation fail closed',async()=> {
      const u=await user(application,'jwt-user'),claims=jwt.decode(u.token);
      for(const altered of [
        jwt.sign({...claims,aud:'other'},signingKey,{algorithm:'HS256'}),
        jwt.sign({...claims,exp:Math.floor(Date.now()/1000)-1},signingKey,{algorithm:'HS256'}),
        jwt.sign(claims,randomBytes(48),{algorithm:'HS256'}),
        jwt.sign(claims,signingKey,{algorithm:'HS384'})
      ])assert.equal((await request('GET','/api/v1/calls',altered)).status,401);
      await pool.query('UPDATE calling_sessions SET revoked_at=now() WHERE jti=$1',[claims.jti]);
      assert.equal((await request('GET','/api/v1/calls',u.token)).status,401);
    });
    await t.test('durable create idempotency, tenant isolation, user membership and history pagination',async()=> {
      const {a,b}=await pair(application,'create'),key=randomUUID();
      const first=await create(a,b,key),again=await create(a,b,key);assert.equal(first.status,201);assert.deepEqual(again.body,first.body);
      const recreated=require('../services/call.service').createCallService(pool);
      assert.deepEqual(await recreated.create(a.principal,{peerIds:[b.userId],kind:'audio',mode:'online'},key),first.body.data);
      const id=first.body.data.id;
      const outsider=await user(application,'outsider'),foreign=await user(other,a.userId);
      assert.equal((await request('GET',`/api/v1/calls/${id}`,outsider.token)).status,404);
      assert.equal((await request('GET',`/api/v1/calls/${id}`,foreign.token)).status,404);
      assert.equal((await action(outsider,id,'accept')).status,404);
      const changed=await request('POST','/api/v1/calls',a.token,{peerIds:[b.userId],kind:'video',mode:'online'},key);assert.equal(changed.status,409);
      assert.equal((await action(a,id,'cancel')).status,200);
      assert.equal((await create(a,b)).status,201);
      const history=await request('GET','/api/v1/calls?limit=1',a.token);assert.equal(history.body.data.calls.length,1);assert.ok(history.body.data.nextCursor);
      const next=await request('GET','/api/v1/calls?limit=1&cursor='+history.body.data.nextCursor,a.token);assert.equal(next.body.data.calls[0].id,id);
      assert.equal((await request('GET','/api/v1/calls?cursor=bad',a.token)).status,400);
    });
    await t.test('simultaneous acceptance has exactly one winning device',async()=> {
      const {a,b}=await pair(application,'accept-race'),b2=await user(application,b.userId);
      const sb=await socket(b),sb2=await socket(b2);
      const id=(await create(a,b)).body.data.id;
      const results=await Promise.all([action(b,id,'accept'),action(b2,id,'accept')]);
      assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
      const snapshot=(await request('GET',`/api/v1/calls/${id}`,a.token)).body.data;
      const winner=results[0].status===200?b:b2,loser=winner===b?b2:b;
      assert.equal(snapshot.participants.find(p=>p.userId===b.userId).deviceId,winner.deviceId);
      await worker.tick();
      const losingSocket=loser===b?sb:sb2;
      assert.ok(losingSocket.events.some(e=>e.callId===id&&e.payload.answeredElsewhere===true));
      assert.equal((await action(loser,id,'end')).body.error.code,'ANSWERED_ELSEWHERE');
      const revision=(await action(a,id,'end')).body.data.revision;
      assert.equal((await action(a,id,'end')).body.data.revision,revision);
      assert.equal((await action(winner,id,'accept')).status,409);
    });
    await t.test('participant device ownership includes the user and same-tenant applications stay isolated',async()=> {
      const {a,b}=await pair(application,'owner'),id=(await create(a,b)).body.data.id;
      await assert.rejects(pool.query('UPDATE call_participants SET device_id=$3 WHERE tenant_id=$1 AND call_id=$2 AND user_id=$4',[application.tenantId,id,a.deviceId,b.userId]),e=>e.code==='23503');
      const applicationId=randomUUID();
      await pool.query('INSERT INTO applications (id,tenant_id,credential_hash) VALUES ($1,$2,$3)',[applicationId,application.tenantId,'other-app']);
      const key=await issueKey(pool,{tenantId:application.tenantId,applicationId,expiresAt:new Date(Date.now()+60000)});
      const sameUser=await user({key:key.key},a.userId);
      assert.equal((await request('GET',`/api/v1/calls/${id}`,sameUser.token)).status,404);
    });
    await t.test('cancel/accept and reciprocal invite races preserve a single terminal/live result',async()=> {
      const {a,b}=await pair(application,'cancel-race');const id=(await create(a,b)).body.data.id;
      const results=await Promise.all([action(a,id,'cancel'),action(b,id,'accept')]);
      assert.equal(results[0].status,200);
      assert.ok([200,409].includes(results[1].status));
      assert.equal((await request('GET',`/api/v1/calls/${id}`,a.token)).body.data.state,'CANCELED');
      const reciprocal=await pair(application,'reciprocal');
      assert.deepEqual((await Promise.all([create(reciprocal.a,reciprocal.b),create(reciprocal.b,reciprocal.a)])).map(r=>r.status).sort(),[201,409]);
    });
    await t.test('ring and setup deadlines survive service recreation and late acceptance is denied',async()=> {
      for(const setup of [false,true]) {
        const {a,b}=await pair(application,'deadline-'+setup),id=(await create(a,b)).body.data.id;
        if(setup)assert.equal((await action(b,id,'accept')).status,200);
        await pool.query("UPDATE calls SET deadline_at=now()-interval '1 second' WHERE tenant_id=$1 AND id=$2",[application.tenantId,id]);
        if(!setup)assert.equal((await action(b,id,'accept')).body.error.code,'CALL_EXPIRED');
        await runtime.calls.expire();
        assert.equal((await runtime.calls.get(a.principal,id)).state,setup?'FAILED':'MISSED');
      }
    });
    await t.test('REST/socket share idempotency; signaling is targeted and validates ownership, direction, epoch and replay',async()=> {
      const {a,b}=await pair(application,'socket');const unrelated=await user(other,'socket-outsider');
      const sa=await socket(a),sb=await socket(b),sx=await socket(unrelated);
      const id=(await create(a,b)).body.data.id;
      await worker.tick();assert.ok(sb.events.some(e=>e.type==='call:invite'&&e.callId===id));assert.equal(sx.events.length,0);
      const acceptId=randomUUID();assert.equal((await command(sb,id,'call:accept',{},acceptId)).ok,true);
      const duplicate=await action(b,id,'accept',acceptId);assert.equal(duplicate.status,200);
      const offerId=randomUUID();
      const ack=await command(sa,id,'rtc:offer',{targetDeviceId:b.deviceId,sdp:'test-sdp-no-media'},offerId);assert.equal(ack.ok,true);
      assert.ok(sb.events.some(e=>e.type==='rtc:offer'&&e.payload.fromDeviceId===a.deviceId));assert.equal(sx.events.length,0);
      assert.equal((await command(sa,id,'rtc:offer',{targetDeviceId:b.deviceId,sdp:'test-sdp-no-media'},offerId)).ok,true);
      assert.equal(sb.events.filter(e=>e.type==='rtc:offer').length,1);
      assert.equal((await command(sa,id,'rtc:offer',{targetDeviceId:unrelated.deviceId,sdp:'private'})).error.code,'FORBIDDEN');
      assert.equal((await command(sa,id,'call:participant',{})).error.code,'INVALID_REQUEST');
      assert.equal((await command(sa,id,'call:resume',{},randomUUID(),{epoch:sa.epoch+1})).error.code,'INVALID_EPOCH');
      assert.equal((await command(sa,id,'call:resume',{},randomUUID(),{seq:0})).error.code,'REPLAY');
      assert.equal((await command(sx,id,'call:resume')).error.code,'NOT_FOUND');
      assert.equal((await command(sa,id,'call:state',{state:'ACTIVE'})).ok,true);
      assert.equal((await command(sb,id,'call:state',{state:'ACTIVE'})).ok,true);
      assert.equal((await runtime.calls.get(a.principal,id)).state,'ACTIVE');
      const fresh=await runtime.tokens.issue(application,a.input);
      const refreshed=await new Promise(resolve=>sa.emit('session:refresh',{token:fresh.accessToken},resolve));assert.equal(refreshed.ok,true);
      await runtime.calls.recover();assert.equal((await runtime.calls.get(b.principal,id)).state,'RECONNECTING');
      assert.equal((await command(sa,id,'call:resume')).ok,true);
      const persisted=await pool.query('SELECT payload::text FROM call_events WHERE tenant_id=$1 AND call_id=$2',[application.tenantId,id]);
      assert.ok(persisted.rows.every(row=>!row.payload.includes('test-sdp-no-media')));
      await pool.query("UPDATE tenants SET policy=jsonb_set(policy,'{allowedPairs}',(SELECT COALESCE(jsonb_agg(value),'[]'::jsonb) FROM jsonb_array_elements(policy->'allowedPairs') WHERE value<>$2::jsonb)) WHERE id=$1",[application.tenantId,JSON.stringify([a.userId,b.userId])]);
      assert.equal((await command(sa,id,'rtc:restart',{targetDeviceId:b.deviceId})).error.code,'FORBIDDEN');
      assert.equal((await action(a,id,'end')).status,200);
    });
    await t.test('outbox retries metadata delivery and reconnect deadlines terminate durably',async()=> {
      const {a,b}=await pair(application,'outbox'),id=(await create(a,b)).body.data.id;
      const deliver=runtime.deliver;runtime.deliver=async()=>{throw new Error('Injected delivery failure');};
      try {await worker.tick();}finally{runtime.deliver=deliver;}
      let saved=(await pool.query('SELECT attempts,published_at FROM outbox WHERE tenant_id=$1 AND payload->\'call\'->>\'id\'=$2',[application.tenantId,id])).rows[0];
      assert.ok(saved.attempts>=1);assert.equal(saved.published_at,null);
      await pool.query('UPDATE outbox SET next_attempt_at=now() WHERE tenant_id=$1',[application.tenantId]);await worker.tick();
      saved=(await pool.query('SELECT published_at FROM outbox WHERE tenant_id=$1 AND payload->\'call\'->>\'id\'=$2',[application.tenantId,id])).rows[0];assert.ok(saved.published_at);
      await action(b,id,'accept');
      await runtime.calls.connectivity(a.principal,id,'ACTIVE',randomUUID());await runtime.calls.connectivity(b.principal,id,'ACTIVE',randomUUID());
      await runtime.calls.disconnect(a.principal);assert.equal((await runtime.calls.get(b.principal,id)).state,'RECONNECTING');
      await pool.query("UPDATE calls SET deadline_at=now()-interval '1 second' WHERE tenant_id=$1 AND id=$2",[application.tenantId,id]);
      await runtime.calls.expire();assert.equal((await runtime.calls.get(b.principal,id)).state,'FAILED');
    });
    await t.test('revocation blocks existing REST and socket sessions; device registration is bound',async()=> {
      const u=await user(application,'revoke-user');const s=await socket(u);
      assert.equal((await request('POST','/api/v1/devices',u.token,{platform:'web'})).status,200);
      assert.equal((await request('POST','/api/v1/devices',u.token,{platform:'web',deviceId:randomUUID()})).status,400);
      const disconnected=new Promise(resolve=>s.once('disconnect',resolve));
      assert.equal((await request('DELETE','/api/v1/devices/'+u.deviceId,u.token)).status,200);await disconnected;
      assert.equal((await request('GET','/api/v1/calls',u.token)).status,401);
      assert.equal((await request('POST','/api/v1/tokens',application.key,u.input)).status,403);
    });
    await t.test('TURN credentials are ephemeral and no relay support is claimed',async()=> {
      const u=await user(application,'turn-user');const result=await request('GET','/api/v1/ice-servers',u.token);
      assert.equal(result.status,200);const ice=result.body.data.iceServers[0];
      assert.equal(ice.credential,createHmac('sha1','test-only-turn-secret').update(ice.username).digest('base64'));
      assert.ok(Date.parse(result.body.data.expiresAt)>Date.now());
    });
    await t.test('Redis rate limits, presence expiry and single-instance lease enforce boundaries',async()=> {
      const key=randomUUID();await runtime.redis.limit(key,1);
      await assert.rejects(runtime.redis.limit(key,1),e=>e.code==='RATE_LIMITED');
      const lease=await runtime.redis.acquireLease();await assert.rejects(runtime.redis.acquireLease());await lease.renew();await lease.release();
      const u=await user(application,'presence-user');await runtime.redis.present(u.principal,'test-socket');
      const keys=await redis.keys(namespace+':presence:*');assert.ok(keys.length>0);assert.ok((await redis.pTTL(keys[0]))>0);
      await runtime.redis.absent(u.principal,'test-socket');
    });
    await t.test('payload and group gates reject unsupported input',async()=> {
      const {a,b}=await pair(application,'limits');
      const id=(await create(a,b)).body.data.id;
      assert.equal((await request('POST',`/api/v1/calls/${id}/actions`,a.token,{action:'invite',peerIds:['third']},randomUUID())).status,501);
      assert.equal((await request('POST','/api/v1/calls',a.token,{peerIds:[b.userId],kind:'audio',mode:'local'},randomUUID())).status,400);
      assert.equal((await request('POST','/api/v1/calls',a.token,{peerIds:[b.userId],kind:'audio'})).status,400);
      const large=await request('POST','/api/v1/calls',a.token,{junk:'x'.repeat(70000)});assert.equal(large.status,413);
    });
  } finally {
    sockets.forEach(s=>s.disconnect());
    await worker.stop();await new Promise(resolve=>io.close(resolve));
    // Only rows for this test's generated tenant IDs are deleted.
    for(const table of ['calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','webhook_subscriptions','applications','tenants']) {
      await pool.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=ANY($1::uuid[])`,[tenants]);
    }
    const keys=await redis.keys(namespace+':*');if(keys.length)await redis.del(keys);
    await redis.quit();await pool.end();
  }
});
