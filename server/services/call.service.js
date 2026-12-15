const { randomUUID, createHash } = require('node:crypto');
const { transaction } = require('../models/database');
const { idempotent } = require('./idempotency.service');
const { canTransition } = require('./lifecycle');
const { authorizeFromPolicy } = require('./authorization.service');
const { fail } = require('../utils/errors');
const TERMINAL = ['ENDED','REJECTED','CANCELED','MISSED','FAILED'];
function createCallService(pool, options = {}) {
  const authorize = options.authorize || authorizeFromPolicy;
  const ringMs = options.ringMs || 30000, setupMs = options.setupMs || 20000, reconnectMs = options.reconnectMs || 30000;
  async function live(db,p) {
    const result = await db.query(`SELECT d.id FROM devices d JOIN calling_sessions s ON s.tenant_id=d.tenant_id AND s.device_id=d.id
      JOIN tenants t ON t.id=d.tenant_id WHERE d.tenant_id=$1 AND d.id=$2 AND d.external_user_id=$3
      AND d.revoked_at IS NULL AND d.token_version=$4 AND s.jti=$5 AND s.revoked_at IS NULL AND s.expires_at>now()
      AND t.status='active' FOR SHARE OF d,s`, [p.tenantId,p.deviceId,p.sub,p.ver,p.jti]);
    if (!result.rowCount) fail(401,'UNAUTHORIZED','Calling session is revoked');
  }
  async function snapshot(db, tenantId, callId) {
    const result = await db.query('SELECT * FROM calls WHERE tenant_id=$1 AND id=$2', [tenantId,callId]);
    if (!result.rowCount) fail(404,'NOT_FOUND','Call not found');
    const row = result.rows[0];
    const participants = await db.query('SELECT user_id AS "userId", device_id AS "deviceId", role, state FROM call_participants WHERE tenant_id=$1 AND call_id=$2 ORDER BY user_id', [tenantId,callId]);
    return { id:row.id,kind:row.kind,mode:row.mode,topology:row.topology,state:row.state,revision:Number(row.revision),
      initiatorId:row.initiator_id,createdAt:row.created_at.toISOString(),answeredAt:row.answered_at?.toISOString() || null,
      endedAt:row.ended_at?.toISOString() || null,deadlineAt:row.deadline_at?.toISOString() || null,endReason:row.end_reason,participants:participants.rows };
  }
  async function member(db,p,id,lock=false) {
    const result = await db.query(`SELECT c.* FROM calls c WHERE c.tenant_id=$1 AND c.id=$2 AND c.application_id=$3
      AND EXISTS (SELECT 1 FROM call_participants cp WHERE cp.tenant_id=c.tenant_id AND cp.call_id=c.id AND cp.user_id=$4) ${lock?'FOR UPDATE OF c':''}`, [p.tenantId,id,p.applicationId,p.sub]);
    if (!result.rowCount) fail(404,'NOT_FOUND','Call not found');
    return result.rows[0];
  }
  async function policy(db,p,id) {
    const peers = await db.query('SELECT user_id FROM call_participants WHERE tenant_id=$1 AND call_id=$2 AND user_id<>$3', [p.tenantId,id,p.sub]);
    if (!await authorize(db,{principal:p,peerIds:peers.rows.map(r=>r.user_id)})) fail(403,'FORBIDDEN','Host policy denies this call');
  }
  async function event(db,row,type,actorId) {
    const state = await snapshot(db,row.tenant_id,row.id);
    const payload = { type,call:state };
    const eventId = randomUUID();
    await db.query('INSERT INTO call_events (id,tenant_id,call_id,revision,type,actor_id,payload) VALUES ($1,$2,$3,$4,$5,$6,$7)', [eventId,row.tenant_id,row.id,state.revision,type,actorId,payload]);
    await db.query('INSERT INTO outbox (id,tenant_id,type,payload) VALUES ($1,$2,$3,$4)', [eventId,row.tenant_id,'signal',{eventId,applicationId:row.application_id,...payload}]);
    return state;
  }
  async function transition(db,row,to,reason,actorId) {
    if (!canTransition(row.state,to)) fail(409,'INVALID_STATE','Call cannot perform this transition');
    const deadline = to==='RINGING'?ringMs:to==='CONNECTING'?setupMs:to==='RECONNECTING'?reconnectMs:null;
    await db.query(`UPDATE calls SET state=$3,revision=revision+1,deadline_at=$4,end_reason=$5,
      answered_at=CASE WHEN $3='CONNECTING' THEN COALESCE(answered_at,now()) ELSE answered_at END,
      ended_at=CASE WHEN $6 THEN now() ELSE ended_at END WHERE tenant_id=$1 AND id=$2`,
      [row.tenant_id,row.id,to,deadline?new Date(Date.now()+deadline):null,reason,TERMINAL.includes(to)]);
    if (TERMINAL.includes(to)) await db.query("UPDATE call_participants SET state=CASE WHEN state='declined' THEN state ELSE 'left' END,left_at=now() WHERE tenant_id=$1 AND call_id=$2", [row.tenant_id,row.id]);
    const type=to==='REJECTED'?'call:reject':to==='CANCELED'?'call:cancel':TERMINAL.includes(to)?'call:end':'call:state';
    return event(db,row,type,actorId);
  }
  async function get(p,id) {
    return transaction(pool,async db=> { await live(db,p); await member(db,p,id); return snapshot(db,p.tenantId,id); });
  }
  async function list(p,cursor,limit=20) {
    let after=null;
    if (cursor) {
      try { after=JSON.parse(Buffer.from(cursor,'base64url').toString()); if (!Array.isArray(after)||after.length!==2||!Number.isFinite(Date.parse(after[0]))||!require('../validators/control').uuid.safeParse(after[1]).success) throw new Error(); }
      catch { fail(400,'INVALID_CURSOR','Invalid history cursor'); }
    }
    return transaction(pool,async db=> {
      await live(db,p);
      const rows=await db.query(`SELECT c.id,c.created_at FROM calls c WHERE c.tenant_id=$1 AND c.application_id=$2
        AND EXISTS (SELECT 1 FROM call_participants p WHERE p.tenant_id=c.tenant_id AND p.call_id=c.id AND p.user_id=$3)
        ${after?'AND (c.created_at,c.id)<($4::timestamptz,$5::uuid)':''} ORDER BY c.created_at DESC,c.id DESC LIMIT ${limit+1}`,
        after?[p.tenantId,p.applicationId,p.sub,...after]:[p.tenantId,p.applicationId,p.sub]);
      const page=rows.rows.slice(0,limit), last=page.at(-1);
      const snapshots=[];for(const row of page)snapshots.push(await snapshot(db,p.tenantId,row.id));
      return { calls:snapshots,
        nextCursor:rows.rowCount>limit?Buffer.from(JSON.stringify([last.created_at.toISOString(),last.id])).toString('base64url'):null };
    });
  }
  async function create(p,input,key) {
    return transaction(pool,async db=> {
      await live(db,p);
      return idempotent(db,p,key,'create',input,async()=> {
        const peer=input.peerIds[0];
        if (peer===p.sub) fail(400,'INVALID_REQUEST','Cannot call yourself');
        if (!await authorize(db,{principal:p,peerIds:input.peerIds})) fail(403,'FORBIDDEN','Host policy denies this call');
        const pair=createHash('sha256').update(JSON.stringify([p.applicationId,...[p.sub,peer].sort()])).digest('hex');
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))',[JSON.stringify([p.tenantId,pair])]);
        // Pair locking gives reciprocal/simultaneous invites one durable winner.
        if ((await db.query('SELECT id FROM calls WHERE tenant_id=$1 AND pair_key=$2 AND state=ANY($3)',[p.tenantId,pair,['CREATED','RINGING','CONNECTING','ACTIVE','RECONNECTING']])).rowCount) fail(409,'CALL_EXISTS','A live call already exists for this pair');
        // The tenant lock makes quota checks atomic across unrelated pairs.
        await db.query('SELECT id FROM tenants WHERE id=$1 FOR UPDATE',[p.tenantId]);
        const active=await db.query('SELECT count(*)::int AS count FROM calls WHERE tenant_id=$1 AND state=ANY($2)',[p.tenantId,['CREATED','RINGING','CONNECTING','ACTIVE','RECONNECTING']]);
        if (active.rows[0].count>=100) fail(429,'QUOTA_EXCEEDED','Tenant active call limit reached',true);
        const id=randomUUID();
        await db.query("INSERT INTO calls (id,tenant_id,application_id,initiator_id,kind,mode,topology,state,revision,deadline_at,pair_key) VALUES ($1,$2,$3,$4,$5,'online','p2p','RINGING',1,$6,$7)",[id,p.tenantId,p.applicationId,p.sub,input.kind,new Date(Date.now()+ringMs),pair]);
        for (const [user,deviceId,role,state] of [[p.sub,p.deviceId,'initiator','joining'],[peer,null,'member','ringing']]) {
          await db.query('INSERT INTO call_participants (id,tenant_id,call_id,user_id,device_id,role,state) VALUES ($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),p.tenantId,id,user,deviceId,role,state]);
        }
        const invited=await event(db,{tenant_id:p.tenantId,id,application_id:p.applicationId},'call:invite',p.sub);
        if(options.push?.enabled)await db.query('INSERT INTO outbox (id,tenant_id,type,payload) VALUES ($1,$2,$3,$4)',
          [randomUUID(),p.tenantId,'push:invite',{applicationId:p.applicationId,callId:id,userId:peer,expiresAt:invited.deadlineAt}]);
        return invited;
      });
    });
  }
  async function action(p,id,input,key) {
    return transaction(pool,async db=> {
      await live(db,p);
      return idempotent(db,p,key,`action:${id}`,input,async()=> {
        const row=await member(db,p,id,true);
        const participant=(await db.query('SELECT * FROM call_participants WHERE tenant_id=$1 AND call_id=$2 AND user_id=$3',[p.tenantId,id,p.sub])).rows[0];
        const initiator=row.initiator_id===p.sub;
        if (participant.device_id && participant.device_id!==p.deviceId) fail(409,'ANSWERED_ELSEWHERE','Another device owns this participant');
        if (TERMINAL.includes(row.state)) {
          if (['end','leave','cancel'].includes(input.action)) return snapshot(db,p.tenantId,id);
          fail(409,'INVALID_STATE','Call is terminal');
        }
        if (row.deadline_at && row.deadline_at<=new Date()) fail(409,'CALL_EXPIRED','Call deadline has expired');
        if (input.action==='invite') fail(501,'UNSUPPORTED','Group calls require the C4 gate');
        // Ending or declining remains possible when a host blocks future connectivity.
        if (input.action==='accept') await policy(db,p,id);
        if (input.action==='accept') {
          if (initiator||row.state!=='RINGING') fail(409,'INVALID_STATE','Only a ringing invitee can accept');
          await db.query("UPDATE call_participants SET device_id=$4,state='joining',joined_at=now() WHERE tenant_id=$1 AND call_id=$2 AND user_id=$3",[p.tenantId,id,p.sub,p.deviceId]);
          return transition(db,row,'CONNECTING',null,p.sub);
        }
        if (input.action==='reject') {
          if (initiator||row.state!=='RINGING') fail(409,'INVALID_STATE','Only a ringing invitee can reject');
          await db.query("UPDATE call_participants SET state='declined' WHERE tenant_id=$1 AND call_id=$2 AND user_id=$3",[p.tenantId,id,p.sub]);
          return transition(db,row,'REJECTED','rejected',p.sub);
        }
        if (input.action==='cancel') {
          if (!initiator||!['CREATED','RINGING','CONNECTING'].includes(row.state)) fail(409,'INVALID_STATE','Only the initiator can cancel setup');
          return transition(db,row,'CANCELED','canceled',p.sub);
        }
        if (!participant.device_id || !['CONNECTING','ACTIVE','RECONNECTING'].includes(row.state)) fail(409,'INVALID_STATE','Only a joined device can end this call');
        return transition(db,row,'ENDED',input.action==='leave'?'left':'ended',p.sub);
      });
    });
  }
  async function connectivity(p,id,state,key) {
    return transaction(pool,async db=> {
      await live(db,p);
      return idempotent(db,p,key,`connectivity:${id}`,{state},async()=> {
        const row=await member(db,p,id,true);
        await policy(db,p,id);
        const participant=(await db.query('SELECT * FROM call_participants WHERE tenant_id=$1 AND call_id=$2 AND user_id=$3',[p.tenantId,id,p.sub])).rows[0];
        if (participant.device_id!==p.deviceId) fail(409,'ANSWERED_ELSEWHERE','This device is not joined');
        if (!['CONNECTING','ACTIVE','RECONNECTING'].includes(row.state)) fail(409,'INVALID_STATE','Call is not connecting or active');
        if (row.deadline_at && row.deadline_at<=new Date()) fail(409,'CALL_EXPIRED','Call deadline has expired');
        if (state==='RECONNECTING') {
          if (row.state==='CONNECTING') return snapshot(db,p.tenantId,id);
          await db.query("UPDATE call_participants SET state='joining' WHERE tenant_id=$1 AND call_id=$2 AND user_id=$3",[p.tenantId,id,p.sub]);
          if(row.state!=='RECONNECTING')return transition(db,row,'RECONNECTING',null,p.sub);
          await db.query('UPDATE calls SET revision=revision+1 WHERE tenant_id=$1 AND id=$2',[p.tenantId,id]);
          return event(db,row,'call:participant',p.sub);
        }
        await db.query("UPDATE call_participants SET state='connected',joined_at=COALESCE(joined_at,now()) WHERE tenant_id=$1 AND call_id=$2 AND user_id=$3",[p.tenantId,id,p.sub]);
        const waiting=await db.query("SELECT 1 FROM call_participants WHERE tenant_id=$1 AND call_id=$2 AND state<>'connected'",[p.tenantId,id]);
        if (!waiting.rowCount && row.state!=='ACTIVE') return transition(db,row,'ACTIVE',null,p.sub);
        await db.query('UPDATE calls SET revision=revision+1 WHERE tenant_id=$1 AND id=$2',[p.tenantId,id]);
        return event(db,row,'call:participant',p.sub);
      });
    });
  }
  async function signal(p,id,targetDeviceId) {
    return transaction(pool,async db=> {
      await live(db,p);
      const row=await member(db,p,id,true);
      await policy(db,p,id);
      if (!['CONNECTING','ACTIVE','RECONNECTING'].includes(row.state)) fail(409,'INVALID_STATE','Call is not joined');
      const participants=await db.query('SELECT p.*,d.revoked_at FROM call_participants p LEFT JOIN devices d ON d.tenant_id=p.tenant_id AND d.id=p.device_id WHERE p.tenant_id=$1 AND p.call_id=$2',[p.tenantId,id]);
      if (!participants.rows.some(r=>r.user_id===p.sub&&r.device_id===p.deviceId)) fail(403,'FORBIDDEN','Device is not joined');
      if (!participants.rows.some(r=>r.user_id!==p.sub&&r.device_id===targetDeviceId&&!r.revoked_at&&['joining','connected'].includes(r.state))) fail(403,'FORBIDDEN','Target device is not joined');
      return Number(row.revision);
    });
  }
  async function expire() {
    return transaction(pool,async db=> {
      const rows=await db.query('SELECT * FROM calls WHERE deadline_at<=now() AND state=ANY($1) FOR UPDATE SKIP LOCKED',['{RINGING,CONNECTING,RECONNECTING}']);
      for (const row of rows.rows) await transition(db,row,row.state==='RINGING'?'MISSED':'FAILED',`${row.state.toLowerCase()}_timeout`,'system');
      return rows.rowCount;
    });
  }
  async function disconnect(p) {
    return transaction(pool,async db=> {
      const rows=await db.query(`SELECT c.* FROM calls c JOIN call_participants cp ON cp.tenant_id=c.tenant_id AND cp.call_id=c.id
        WHERE c.tenant_id=$1 AND cp.device_id=$2 AND c.state='ACTIVE' FOR UPDATE OF c`,[p.tenantId,p.deviceId]);
      for (const row of rows.rows) {
        await db.query("UPDATE call_participants SET state='joining' WHERE tenant_id=$1 AND call_id=$2 AND device_id=$3",[p.tenantId,row.id,p.deviceId]);
        await transition(db,row,'RECONNECTING',null,p.sub);
      }
    });
  }
  async function recover() {
    return transaction(pool,async db=> {
      const rows=await db.query("SELECT * FROM calls WHERE state='ACTIVE' FOR UPDATE");
      for (const row of rows.rows) {
        await db.query("UPDATE call_participants SET state='joining' WHERE tenant_id=$1 AND call_id=$2",[row.tenant_id,row.id]);
        await transition(db,row,'RECONNECTING','server_restart','system');
      }
    });
  }
  return { create,action,get,list,connectivity,signal,expire,disconnect,recover };
}
module.exports = { createCallService, TERMINAL };
