const { Server } = require('socket.io');
const { randomInt, randomUUID, createHash } = require('node:crypto');
const { commandSchema } = require('@calling-internal/protocol');
const { ApiError, fail, errorBody } = require('../utils/errors');
function attachSignaling(httpServer,runtime) {
  const io=new Server(httpServer,{
    maxHttpBufferSize:65536,transports:['websocket'],serveClient:false,
    cors:{origin:runtime.origins,methods:['GET','POST']},
    allowRequest:(req,callback)=>callback(null,(!req.headers.origin || runtime.origins.includes(req.headers.origin)) &&
      (!runtime.production || !!req.socket.encrypted || (runtime.trustLoopbackProxy && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && req.headers['x-forwarded-proto']==='https')))
  });
  const namespace=io.of('/calls');
  namespace.use(async(socket,next)=> {
    try {
      await runtime.redis.limit(`socket-ip:${socket.handshake.address}`,60);
      socket.data.token=socket.handshake.auth?.token;
      socket.data.principal=await runtime.tokens.authenticate(socket.data.token,'signaling:write');
      socket.data.epoch=randomInt(1,2**48);socket.data.seq=-1;socket.data.outSeq=0;
      next();
    } catch(error) { const connectionError=new Error('Signaling authentication failed');connectionError.data=errorBody(error,randomUUID());next(connectionError); }
  });
  function output(socket,message) {
    socket.emit('event',{v:1,eventId:message.eventId||randomUUID(),requestId:message.requestId||message.eventId||randomUUID(),
      callId:message.callId,deviceId:socket.data.principal.deviceId,epoch:socket.data.epoch,seq:socket.data.outSeq++,type:message.type,payload:message.payload,revision:message.revision});
  }
  namespace.on('connection',socket=> {
    let queue=Promise.resolve(),queued=0;
    let expiration;
    function armExpiry() { clearTimeout(expiration);expiration=setTimeout(()=>socket.disconnect(true),Math.max(1,socket.data.principal.exp*1000-Date.now()));expiration.unref(); }
    armExpiry();
    socket.emit('session',{epoch:socket.data.epoch,userId:socket.data.principal.sub,deviceId:socket.data.principal.deviceId,expiresAt:new Date(socket.data.principal.exp*1000).toISOString()});
    runtime.redis.present(socket.data.principal,socket.id).catch(()=>socket.disconnect(true));
    const presence=setInterval(()=>runtime.redis.present(socket.data.principal,socket.id).catch(()=>socket.disconnect(true)),10000);presence.unref();
    socket.on('session:refresh',(input,ack)=> {
      if(queued>=32){if(typeof ack==='function')ack({ok:false,error:errorBody(new ApiError(429,'RATE_LIMITED','Command queue is full',true),randomUUID())});return;}
      queued++;
      queue=queue.then(async()=> {
        await runtime.redis.limit(`socket-user:${socket.data.principal.tenantId}:${socket.data.principal.sub}`,240);
        const p=await runtime.tokens.authenticate(input?.token,'signaling:write'),old=socket.data.principal;
        if (p.tenantId!==old.tenantId||p.applicationId!==old.applicationId||p.sub!==old.sub||p.deviceId!==old.deviceId) fail(403,'FORBIDDEN','Refresh cannot change identity');
        socket.data.token=input.token;socket.data.principal=p;armExpiry();
        if (typeof ack==='function') ack({ok:true,expiresAt:new Date(p.exp*1000).toISOString()});
      }).catch(error=> { if(typeof ack==='function')ack({ok:false,error:errorBody(error,randomUUID())}); }).finally(()=>{queued--;});
    });
    socket.on('command',(input,ack)=> {
      if(queued>=32){if(typeof ack==='function')ack({ok:false,error:errorBody(new ApiError(429,'RATE_LIMITED','Command queue is full',true),randomUUID())});return;}
      queued++;
      queue=queue.then(async()=> {
        if (typeof ack!=='function') return;
        await runtime.redis.limit(`socket-user:${socket.data.principal.tenantId}:${socket.data.principal.sub}`,240);
        const parsed=commandSchema.safeParse(input);
        if (!parsed.success) fail(400,'INVALID_REQUEST','Invalid event envelope or payload');
        const e=parsed.data;
        const mutation=['call:accept','call:reject','call:cancel','call:end','call:leave','call:invite','call:state'].includes(e.type);
        const required=e.type==='call:resume'?'calls:read':mutation?'calls:write':'signaling:write';
        const p=await runtime.tokens.authenticate(socket.data.token,required);
        if (e.deviceId!==p.deviceId||e.epoch!==socket.data.epoch) fail(403,'INVALID_EPOCH','Device or connection epoch mismatch');
        if (e.seq<=socket.data.seq) fail(409,'REPLAY','Sequence must increase within the connection epoch');
        socket.data.seq=e.seq;
        let result;
        if (e.type==='call:resume') {
          result=await runtime.calls.get(p,e.callId);
          output(socket,{eventId:randomUUID(),requestId:e.requestId,callId:e.callId,type:'call:state',payload:{call:result},revision:result.revision});
        } else if (e.type==='call:state') result=await runtime.calls.connectivity(p,e.callId,e.payload.state,e.requestId);
        else if (mutation) result=await runtime.calls.action(p,e.callId,{action:e.type.slice(5),...(e.type==='call:invite'?{peerIds:e.payload.peerIds}:{})},e.requestId);
        else {
          const revision=await runtime.calls.signal(p,e.callId,e.payload.targetDeviceId);
          const digest=createHash('sha256').update(JSON.stringify([e.callId,e.type,e.payload])).digest('hex');
          const duplicate=await runtime.redis.replay(p,e.requestId,digest);
          if (!duplicate) {
            for(const remote of namespace.sockets.values()) {
              const target=remote.data.principal;
              if (target.tenantId!==p.tenantId||target.applicationId!==p.applicationId||target.deviceId!==e.payload.targetDeviceId) continue;
              try {
                await runtime.tokens.authenticate(remote.data.token,'signaling:write');
                output(remote,{eventId:e.eventId,requestId:e.requestId,callId:e.callId,type:e.type,
                  payload:{...e.payload,fromUserId:p.sub,fromDeviceId:p.deviceId},revision});
              } catch { remote.disconnect(true); }
            }
          }
          result={revision};
        }
        ack({ok:true,eventId:e.eventId,revision:result.revision});
      }).catch(error=> { if (typeof ack==='function') ack({ok:false,eventId:input?.eventId,error:errorBody(error,input?.requestId||randomUUID())}); }).finally(()=>{queued--;});
    });
    socket.on('disconnect',()=> {
      clearTimeout(expiration);clearInterval(presence);
      runtime.redis.absent(socket.data.principal,socket.id).catch(()=>{});
      const p=socket.data.principal;
      const another=[...namespace.sockets.values()].some(s=>s.data.principal.tenantId===p.tenantId&&s.data.principal.deviceId===p.deviceId);
      if (!another) runtime.calls.disconnect(p).catch(()=>{});
    });
  });
  runtime.disconnectDevice=(tenantId,deviceId)=> {
    for(const socket of namespace.sockets.values()) if(socket.data.principal.tenantId===tenantId&&socket.data.principal.deviceId===deviceId) socket.disconnect(true);
  };
  runtime.deliver=async(message,tenantId)=> {
    for(const socket of namespace.sockets.values()) {
      const p=socket.data.principal;
      if (p.tenantId!==tenantId||p.applicationId!==message.applicationId) continue;
      try {
        await runtime.tokens.authenticate(socket.data.token,'calls:read');
        await runtime.calls.get(p,message.call.id);
        const participant=message.call.participants.find(row=>row.userId===p.sub);
        const answeredElsewhere=!!participant.deviceId&&participant.deviceId!==p.deviceId;
        output(socket,{eventId:message.eventId,callId:message.call.id,type:message.type,revision:message.call.revision,
          payload:{call:message.call,answeredElsewhere}});
      } catch(error) { if(error instanceof ApiError&&[401,403,404].includes(error.status)) continue; throw error; }
    }
  };
  return io;
}
module.exports = { attachSignaling };
