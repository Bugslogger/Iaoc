const fs=require('node:fs');
const path=require('node:path');
const { createTokenService }=require('../services/token.service');
const { createCallService }=require('../services/call.service');
const { createRedisServices }=require('../services/redis.service');
const { createIceService }=require('../services/ice.service');
const { createPushService }=require('../services/push.service');
function readSecret(filename) { return filename?fs.readFileSync(path.resolve(__dirname,'../..',filename)):undefined; }
function createRuntime(pool,redisClient,config={}) {
  if(config.operatorSecret && config.operatorSecret.length<32)throw new Error('Operator secret requires at least 32 characters');
  const push=createPushService(config.pushDispatch);
  return {
    tokens:createTokenService(pool,{signingKey:config.signingKey,issuer:config.issuer}),
    calls:createCallService(pool,{...config,push}),push,redis:createRedisServices(redisClient,config.namespace),
    ice:createIceService(config),origins:config.origins||[],production:!!config.production,
    operatorSecret:config.operatorSecret,trustLoopbackProxy:!!config.trustLoopbackProxy
  };
}
function runtimeConfig() {
  const production=process.env.NODE_ENV==='production';
  const origins=(process.env.ALLOWED_ORIGINS||'http://127.0.0.1:5173,http://localhost:5173').split(',').filter(Boolean);
  if (production && (!process.env.ALLOWED_ORIGINS || origins.some(origin=>!origin.startsWith('https://')))) throw new Error('Production requires explicit HTTPS ALLOWED_ORIGINS');
  const turnUrls=(process.env.TURN_URLS||'').split(',').filter(Boolean);
  if (turnUrls.some(url=>!/^turns?:[^\s]+$/.test(url))) throw new Error('Invalid TURN_URLS');
  let pushDispatch;
  if(process.env.CALLING_PUSH_ADAPTER_MODULE){
    const adapterPath=path.resolve(process.env.CALLING_PUSH_ADAPTER_MODULE);
    const adapter=require(adapterPath);
    if(typeof adapter.dispatch!=='function')throw new Error('Calling push adapter must export dispatch(event)');
    pushDispatch=adapter.dispatch;
  }
  return {signingKey:readSecret(process.env.TOKEN_SIGNING_KEY_PATH),operatorSecret:readSecret(process.env.OPERATOR_SECRET_PATH)?.toString().trim(),
    turnSecret:readSecret(process.env.TURN_SHARED_SECRET_PATH)?.toString().trim(),turnUrls,
    pushDispatch,
    issuer:process.env.TOKEN_ISSUER||'independent-calling-system',origins,production,namespace:process.env.REDIS_NAMESPACE||'calling-system',
    trustLoopbackProxy:process.env.TRUST_LOOPBACK_PROXY==='true'};
}
module.exports={createRuntime,runtimeConfig};
