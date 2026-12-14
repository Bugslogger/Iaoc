const { Router } = require('express');
const { controls } = require('../controllers/control.controller');
const { fail } = require('../utils/errors');
function controlRoutes(db,runtime) {
  const router=Router(),c=controls(db,runtime);
  router.post('/applications',c.ready,c.provision);
  router.post('/tokens',...c.host,c.token);
  router.post('/devices/revoke',...c.host,c.revoke);
  router.post('/devices',...c.client('devices:write'),c.register);
  router.delete('/devices/:id',...c.client('devices:write'),c.revoke);
  router.post('/calls',...c.client('calls:write'),c.create);
  router.get('/calls',...c.client('calls:read'),c.list);
  router.get('/calls/:id',...c.client('calls:read'),c.get);
  router.post('/calls/:id/actions',...c.client('calls:write'),c.action);
  router.get('/ice-servers',...c.client('ice:read'),c.ice);
  router.post('/webhooks/subscriptions',...c.host,()=>fail(501,'UNSUPPORTED','Webhook delivery requires the C6 integration gate'));
  return router;
}
module.exports = { controlRoutes };
