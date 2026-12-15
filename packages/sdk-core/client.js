const {io}=require('socket.io-client');
const {PeerCall,TERMINAL}=require('./peer-call');
const {CallingError,asError}=require('./errors');
const {callSnapshotSchema}=require('@calling-internal/protocol');
const {createStreamReleaser}=require('./media-resources');
/**
 * Build a UI-independent, single-device calling client.
 * @param {object} options
 * @param {string} options.apiUrl Calling REST origin (HTTPS outside loopback development).
 * @param {string} options.signalingUrl Socket.IO origin.
 * @param {function({forceRefresh:boolean}):Promise<string|{accessToken:string}>} options.getAccessToken Host backend token provider.
 * @param {object} options.mediaAdapter Platform capture/peer/UUID adapter; must not contain host credentials.
 * @param {'all'|'relay'} [options.iceTransportPolicy='all']
 * @param {boolean} [options.directOnly=false] Explicit direct lab mode; never inferred as offline support.
 * @returns {object} Client with independent lifecycle and unsubscribe/dispose methods.
 */
function createCallingClient(options) {
  const adapter=options.mediaAdapter;
  if(!adapter||typeof options.getAccessToken!=='function')throw new CallingError('INVALID_CONFIGURATION','A media adapter and token provider are required');
  const fetcher=options.fetch||globalThis.fetch;
  const listeners=new Map(),calls=new Map(),requests=new Set(),seen=new Set();
  let socket,sessionToken,refreshTimer,connectPromise,disposed=false,disposing=false,pendingCapture=false,epoch,seq=0,eventQueue=Promise.resolve();
  const api=(options.apiUrl||'').replace(/\/$/,'');
  const client={options,adapter,releaseStream:createStreamReleaser(adapter),identity:null,connected:false,uuid:()=>adapter.uuid(),
    emit(event,data){for(const listener of listeners.get(event)||[]){try{listener(data);}catch{/* UI listener errors cannot corrupt call state. */}}},
    on(event,listener){if(typeof listener!=='function')throw new TypeError('Listener must be a function');if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(listener);return ()=>listeners.get(event)?.delete(listener);},
    getCapabilities(){return Object.freeze({...Object.fromEntries(Object.entries(adapter.capabilities).map(([name,supported])=>[name,!!supported&&options.capabilities?.[name]!==false])),online:true,localCalling:false,groupCalling:false});},
    getCalls(){return Object.freeze([...calls.values()]);},
    async iceServers(){
      if(options.directOnly===true){if(options.iceTransportPolicy==='relay')throw new CallingError('INVALID_CONFIGURATION','Relay-only requires TURN');return [];}
      const data=options.getIceServers?await options.getIceServers():await request('/api/v1/ice-servers');
      client.iceExpiration=Date.parse(data.expiresAt)||null;
      const iceServers=Array.isArray(data)?data:data.iceServers;
      if(!Array.isArray(iceServers)||!iceServers.some(server=>(Array.isArray(server.urls)?server.urls:[server.urls]).some(url=>/^turns?:/.test(url))))throw new CallingError('TURN_UNAVAILABLE','A TURN server is required; directOnly must be explicitly selected for a local direct test');
      return iceServers;
    },
    async snapshot(id){return request('/api/v1/calls/'+id);},
    async getHistory({cursor,limit=20}={}){return request('/api/v1/calls?limit='+limit+(cursor?'&cursor='+encodeURIComponent(cursor):''));},
    async command(callId,type,payload={},requestId=adapter.uuid()){
      if(!client.connected||!socket)throw new CallingError('SIGNALING_OFFLINE','Signaling is disconnected',{retryable:true});
      const envelope={v:1,eventId:adapter.uuid(),requestId,callId,deviceId:client.identity.deviceId,epoch,seq:seq++,type,payload};
      return new Promise((resolve,reject)=>socket.timeout(8000).emit('command',envelope,(error,ack)=>{
        if(error)return reject(new CallingError('SIGNALING_TIMEOUT','Signaling acknowledgement timed out',{retryable:true,requestId}));
        if(!ack?.ok)return reject(new CallingError(ack?.error?.code||'SIGNALING_ERROR',ack?.error?.message||'Signaling failed',ack?.error));
        resolve(ack);
      }));
    },
    async connect(){
      if(disposed)throw new CallingError('DISPOSED','Client is disposed');
      if(client.connected)return client;
      if(connectPromise)return connectPromise;
      connectPromise=new Promise((resolve,reject)=>{
        socket=(options.createSocket||io)((options.signalingUrl||api)+'/calls',{
          transports:['websocket'],autoConnect:false,reconnection:true,reconnectionAttempts:8,reconnectionDelay:500,reconnectionDelayMax:3000,
          auth:callback=>token().then(accessToken=>callback({token:accessToken})).catch(error=>{callback({});reject(asError(error));})
        });
        socket.on('session',session=>{
          if(disposed)return;
          if(client.identity&&(client.identity.userId!==session.userId||client.identity.deviceId!==session.deviceId)){reject(new CallingError('IDENTITY_CHANGED','Token refresh changed identity'));socket.disconnect();return;}
          client.identity=Object.freeze({userId:session.userId,deviceId:session.deviceId});epoch=session.epoch;seq=0;client.connected=true;
          scheduleRefresh(session.expiresAt);client.emit('connectionChanged',{connected:true});
          reconcile().then(()=>resolve(client)).catch(error=>{client.emit('error',{error:asError(error)});resolve(client);});
        });
        socket.on('event',message=>{eventQueue=eventQueue.then(()=>receive(message)).catch(error=>client.emit('error',{error:asError(error)}));});
        socket.on('disconnect',reason=>{client.connected=false;clearTimeout(refreshTimer);client.emit('connectionChanged',{connected:false});
          if(!disposed)for(const call of calls.values())if(!call.closed)call.timer(()=>{if(!client.connected)call.cleanup();},30000);
          if(!disposed&&!disposing&&reason==='io server disconnect')token(true).then(()=>{if(!disposed)socket.connect();}).catch(error=>{calls.forEach(call=>call.cleanup());client.emit('error',{error:asError(error)});});
        });
        socket.on('connect_error',error=>{client.emit('error',{error:new CallingError(error.data?.code||'CONNECTION_FAILED',error.data?.message||'Unable to connect to signaling',{retryable:true})});reject(new CallingError('CONNECTION_FAILED','Unable to connect to signaling',{retryable:true}));});
        socket.io.on('reconnect_failed',()=>{for(const call of calls.values())call.cleanup();client.emit('error',{error:new CallingError('RECONNECT_FAILED','Signaling reconnection exhausted')});});
        socket.connect();
      }).finally(()=>{connectPromise=null;});
      return connectPromise;
    },
    async refreshToken(){
      const accessToken=await token(true);
      if(!client.connected)return;
      const ack=await new Promise((resolve,reject)=>socket.timeout(5000).emit('session:refresh',{token:accessToken},(error,result)=>error?reject(new CallingError('TOKEN_REFRESH_FAILED','Token refresh timed out')):resolve(result)));
      if(!ack.ok)throw new CallingError(ack.error.code,ack.error.message,ack.error);
      scheduleRefresh(ack.expiresAt);
    },
    async startCall(input,{signal,...captureOptions}={}){
      ready();assertIdle();
      if(!Array.isArray(input.peerIds)||input.peerIds.length!==1||!['audio','video'].includes(input.kind)||input.mode&&input.mode!=='online')throw new CallingError('UNSUPPORTED','Only online 1:1 audio/video calls are supported');
      if(!client.getCapabilities().audio||input.kind==='video'&&!client.getCapabilities().video)throw new CallingError('UNSUPPORTED','Requested media capability is unavailable');
      let stream;pendingCapture=true;
      try {
        checkCanceled(signal);await client.iceServers();checkCanceled(signal);stream=await capture(input.kind,captureOptions);checkCanceled(signal);
        const snapshot=await request('/api/v1/calls',{method:'POST',body:{...input,mode:'online'},key:adapter.uuid()});
        const call=store(snapshot);call.attach(stream);stream=null;
        if(signal?.aborted||disposed){await client.action(call,'cancel');throw new CallingError('CANCELED','Operation canceled');}
        return call;
      } catch(error){client.releaseStream(stream);throw asError(error);}finally{pendingCapture=false;}
    },
    async accept(id,{signal,...captureOptions}={}){
      ready();assertIdle(id);
      let call,stream,attached=false;pendingCapture=true;
      try {
        checkCanceled(signal);call=calls.get(id)||store(await client.snapshot(id));
        if(call.closed||call.snapshot.state!=='RINGING'||call.initiator())throw new CallingError('INVALID_STATE','Only a ringing invitee can accept');
        if(!client.getCapabilities().audio||call.snapshot.kind==='video'&&!client.getCapabilities().video)throw new CallingError('UNSUPPORTED','Requested media capability is unavailable');
        await client.iceServers();checkCanceled(signal);stream=await capture(call.snapshot.kind,captureOptions);checkCanceled(signal);
        attached=true;call.attach(stream);stream=null;
        await client.action(call,'accept');checkCanceled(signal);await call.ensurePeer();checkCanceled(signal);return call;
      } catch(error){client.releaseStream(stream);if(call&&attached){if(call.pc||call.snapshot.state!=='RINGING')await call.fail(error);client.releaseStream(call.localStream);call.localStream=null;}throw asError(error);}finally{pendingCapture=false;}
    },
    async reject(id){return client.action(calls.get(id)||store(await client.snapshot(id)),'reject');},
    async cancel(id){return client.action(calls.get(id)||store(await client.snapshot(id)),'cancel');},
    async end(id){return client.action(calls.get(id)||store(await client.snapshot(id)),'end');},
    async logout(){if(client.identity)await request('/api/v1/devices/'+client.identity.deviceId,{method:'DELETE'});await client.dispose({endCalls:false});},
    async action(call,action){
      const key=adapter.uuid(),terminal=['reject','cancel','end','leave'].includes(action);
      if(terminal)call.cleanup();
      try{const snapshot=await request('/api/v1/calls/'+call.id+'/actions',{method:'POST',body:{action},key});call.update(snapshot);return call;}
      catch(error){if(!terminal||!error.retryable||!client.connected)throw error;await client.command(call.id,'call:'+action,{},key);return call;}
    },
    async dispose({endCalls=true}={}){
      if(disposed||disposing)return;disposing=true;
      if(endCalls)await Promise.all([...calls.values()].filter(call=>!call.closed&&(call.owns()||call.snapshot.state==='RINGING')).map(async call=>{
        try {await client.action(call,call.snapshot.state==='RINGING'?(call.initiator()?'cancel':'reject'):'end');}catch{/* Server timeout handles an unreachable terminal action. */}
      }));
      disposed=true;clearTimeout(refreshTimer);socket?.disconnect();socket?.removeAllListeners();
      requests.forEach(controller=>controller.abort());calls.forEach(call=>call.cleanup());calls.clear();seen.clear();listeners.clear();client.connected=false;
      adapter.dispose?.();
    }
  };
  function ready(){if(disposed||disposing)throw new CallingError('DISPOSED','Client is disposed');if(!client.connected)throw new CallingError('SIGNALING_OFFLINE','Connect the client first');}
  function scheduleRefresh(expiresAt){
    clearTimeout(refreshTimer);
    const remaining=Date.parse(expiresAt)-Date.now();
    if(!Number.isFinite(remaining))return;
    refreshTimer=setTimeout(()=>client.refreshToken().catch(error=>{
      client.emit('error',{error:asError(error)});
      if(!disposed&&client.connected)refreshTimer=setTimeout(()=>client.refreshToken().catch(error=>client.emit('error',{error:asError(error)})),5000);
    }),Math.max(1000,remaining-Math.min(30000,remaining/3)));
  }
  function assertIdle(except){if(pendingCapture||[...calls.values()].some(call=>call.id!==except&&!call.closed&&call.localStream))throw new CallingError('BUSY','A local call is already using media');}
  function checkCanceled(signal){if(disposed||disposing||signal?.aborted)throw new CallingError('CANCELED','Operation canceled');}
  async function token(forceRefresh=false){
    if(!sessionToken||forceRefresh){const value=await options.getAccessToken({forceRefresh});sessionToken=typeof value==='string'?value:value?.accessToken;if(!sessionToken)throw new CallingError('TOKEN_REQUIRED','Token provider returned no access token');}
    return sessionToken;
  }
  async function request(path,{method='GET',body,key,retried=false}={}){
    if(disposed)throw new CallingError('DISPOSED','Client is disposed');
    const controller=new AbortController();requests.add(controller);const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await fetcher(api+path,{method,signal:controller.signal,cache:'no-store',headers:{authorization:'Bearer '+await token(),...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{})},body:body?JSON.stringify(body):undefined});
      if(response.status===401&&!retried){await client.refreshToken();return request(path,{method,body,key,retried:true});}
      const result=await response.json();
      if(response.status===503&&!retried&&(key||method==='GET'))return request(path,{method,body,key,retried:true});
      if(!response.ok)throw new CallingError(result.error?.code||'REQUEST_FAILED',result.error?.message||'Calling request failed',result.error);
      return result.data;
    } catch(error){
      if(error instanceof CallingError)throw error;
      if(!disposed&&!retried&&(key||method==='GET')&&error.name!=='AbortError')return request(path,{method,body,key,retried:true});
      throw new CallingError(disposed?'CANCELED':error.name==='AbortError'?'REQUEST_TIMEOUT':'NETWORK_ERROR',disposed?'Client was disposed':'Calling API request failed',{retryable:!disposed,cause:error});
    } finally {clearTimeout(timeout);requests.delete(controller);}
  }
  async function capture(kind,captureOptions){
    try {return await adapter.capture({kind,...captureOptions});}
    catch(error){if(kind==='video'&&options.allowAudioFallback&&!['NotAllowedError','SecurityError'].includes(error.name)&&!['PERMISSION_DENIED','MEDIA_INCOMPLETE'].includes(error.code))return adapter.capture({kind:'audio',...captureOptions});throw error;}
  }
  function store(snapshot){
    const parsed=callSnapshotSchema.safeParse(snapshot);if(!parsed.success)throw new CallingError('INVALID_SNAPSHOT','Server returned an invalid call snapshot');
    let call=calls.get(snapshot.id);
    if(call){call.update(snapshot);return call;}
    if(calls.size>=100){const old=[...calls.values()].find(item=>item.closed);if(old)calls.delete(old.id);else throw new CallingError('CALL_LIMIT','Too many pending calls');}
    call=new PeerCall(client,parsed.data);calls.set(call.id,call);client.emit('stateChanged',{callId:call.id,state:call.snapshot});return call;
  }
  async function receive(message){
    if(disposed||message.epoch!==epoch||message.deviceId!==client.identity?.deviceId||seen.has(message.eventId))return;
    seen.add(message.eventId);if(seen.size>1000)seen.delete(seen.values().next().value);
    if(message.payload?.call){
      // Resolve stale durable invites against current state before presenting a ring.
      const current=message.type==='call:invite'?await client.snapshot(message.callId):message.payload.call;
      const existed=calls.has(current.id),call=store(current);
      if(!existed&&current.state==='RINGING'&&current.initiatorId!==client.identity.userId&&(!current.deadlineAt||Date.parse(current.deadlineAt)>Date.now()))client.emit('incomingCall',{callId:call.id,call});
    } else {
      const call=calls.get(message.callId);if(call&&!call.closed)await call.receive(message);
    }
  }
  async function reconcile(){
    const history=await client.getHistory({limit:100});
    for(const snapshot of history.calls){
      const existed=calls.has(snapshot.id),call=store(snapshot);
      if(!TERMINAL.has(snapshot.state)&&!call.closed){
        if(existed&&call.localStream)await call.resumed();
        else if(snapshot.state==='RINGING'&&snapshot.initiatorId!==client.identity.userId&&Date.parse(snapshot.deadlineAt)>Date.now())client.emit('incomingCall',{callId:call.id,call});
      }
    }
  }
  client.subscribe=(event,listener)=>client.on(event,listener);
  return client;
}
module.exports={createCallingClient};
