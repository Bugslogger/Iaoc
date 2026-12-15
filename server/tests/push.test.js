const test=require('node:test');
const assert=require('node:assert/strict');
const {createPushService}=require('../services/push.service');
const tenantId='33333333-3333-4333-8333-333333333333';
const event={applicationId:'11111111-1111-4111-8111-111111111111',callId:'22222222-2222-4222-8222-222222222222',userId:'peer-1',expiresAt:new Date(Date.now()+30000).toISOString()};

test('push delivery dispatches only expiring call references and recipient identity',async()=>{
  const delivered=[],service=createPushService(async value=>delivered.push(value));
  assert.equal(service.enabled,true);assert.equal(await service.deliver(tenantId,event),true);
  assert.deepEqual(delivered,[{tenantId,...event}]);
});

test('expired, malformed, and unconfigured push invitations are not dispatched',async()=>{
  let count=0;const service=createPushService(async()=>count++);
  assert.equal(await service.deliver(tenantId,{...event,expiresAt:new Date(Date.now()-1000).toISOString()}),false);
  await assert.rejects(service.deliver(tenantId,{...event,accessToken:'secret'}));
  assert.equal(count,0);assert.equal(await createPushService().deliver(tenantId,event),false);
});
