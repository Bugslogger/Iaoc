const { createHash, randomUUID } = require('node:crypto');
const { fail } = require('../utils/errors');
function createRedisServices(client, namespace = 'calling') {
  const prefix = `${namespace}:`;
  const hash = value => createHash('sha256').update(value).digest('hex');
  async function limit(key,maximum=120,windowMs=60000) {
    if (!client.isReady) fail(503,'UNAVAILABLE','Rate limiter unavailable',true);
    const count = await client.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n", { keys:[prefix+'rate:'+hash(key)],arguments:[String(windowMs)] });
    if (count>maximum) fail(429,'RATE_LIMITED','Request rate exceeded',true);
  }
  const presenceKey = (p,socketId) => prefix+'presence:'+hash(JSON.stringify([p.tenantId,p.deviceId,socketId]));
  async function present(p,socketId) { await client.set(presenceKey(p,socketId),'1',{PX:30000}); }
  async function absent(p,socketId) { await client.del(presenceKey(p,socketId)); }
  async function replay(p,requestId,digest) {
    const key=prefix+'replay:'+hash(JSON.stringify([p.tenantId,p.sub,p.deviceId,requestId]));
    const added=await client.set(key,digest,{NX:true,PX:120000});
    if (added) return false;
    if (await client.get(key)!==digest) fail(409,'IDEMPOTENCY_CONFLICT','Request ID was already used');
    return true;
  }
  async function acquireLease() {
    const key=prefix+'control-plane-lease',owner=randomUUID();
    if (!await client.set(key,owner,{NX:true,PX:15000})) throw new Error('Another control plane owns this database namespace; C1 supports one signaling instance');
    return {
      async renew() { const ok=await client.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('PEXPIRE',KEYS[1],15000) else return 0 end",{keys:[key],arguments:[owner]}); if (!ok) throw new Error('Control plane lease lost'); },
      async release() { await client.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",{keys:[key],arguments:[owner]}); }
    };
  }
  return {limit,present,absent,replay,acquireLease,ready:()=>client.isReady,ping:()=>client.ping()};
}
module.exports = { createRedisServices };
