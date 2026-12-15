const {uuid,userId,parse}=require('../validators/control');

function createPushService(dispatch) {
  if(dispatch!==undefined&&typeof dispatch!=='function')throw new TypeError('Push dispatch adapter must be a function');
  return Object.freeze({
    enabled:typeof dispatch==='function',
    async deliver(tenantId,payload) {
      if(!dispatch)return false;
      const event=parse(require('zod').z.object({applicationId:uuid,callId:uuid,userId,expiresAt:require('zod').z.iso.datetime()}).strict(),payload);
      if(Date.parse(event.expiresAt)<=Date.now())return false;
      // Adapters receive only an expiring call reference and opaque recipient identity.
      await dispatch(Object.freeze({tenantId,...event}));
      return true;
    }
  });
}
module.exports={createPushService};
