const {CallingError,asError,immutable}=require('./errors');
const {summarizeStats}=require('./stats');
const {createStreamReleaser}=require('./media-resources');
const TERMINAL=new Set(['ENDED','REJECTED','CANCELED','MISSED','FAILED']);
function fingerprints(sdp) {
  const values=[...sdp.matchAll(/^a=fingerprint:sha-256 ([0-9A-F:]+)\r?$/gim)].map(match=>match[1].toUpperCase());
  if(!values.length||values.some(value=>!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value)))throw new CallingError('INVALID_FINGERPRINT','Peer description has no valid SHA-256 DTLS fingerprint');
  return [...new Set(values)].sort().join(',');
}
class PeerCall {
  constructor(client,snapshot,localStream=null) {
    this.client=client;this.snapshot=immutable(snapshot);this.localStream=localStream;this.remoteStream=null;
    this.releaseStream=client.releaseStream||createStreamReleaser(client.adapter);
    this.pc=null;this.closed=TERMINAL.has(snapshot.state);this.negotiationId=null;this.candidates=[];this.outgoing=[];this.signalQueue=Promise.resolve();
    this.restartCount=0;this.timers=new Set();this.microphoneEnabled=true;this.cameraEnabled=snapshot.kind==='video';
  }
  get id(){return this.snapshot.id;}
  getState(){return this.snapshot;}
  getTracks(){return Object.freeze({local:this.localStream,remote:this.remoteStream});}
  getCapabilities(){return this.client.getCapabilities();}
  on(event,listener){return this.client.on(event,data=>{if(data.callId===this.id)listener(data);});}
  subscribe(event,listener){return this.on(event,listener);}
  emit(event,data={}){this.client.emit(event,{callId:this.id,...data});}
  owns(){return this.snapshot.participants.find(p=>p.userId===this.client.identity.userId)?.deviceId===this.client.identity.deviceId;}
  peer(){return this.snapshot.participants.find(p=>p.userId!==this.client.identity.userId);}
  initiator(){return this.snapshot.initiatorId===this.client.identity.userId;}
  timer(fn,ms){const timer=setTimeout(()=>{this.timers.delete(timer);fn();},ms);this.timers.add(timer);return timer;}
  attach(stream) {
    if(this.closed){this.releaseStream(stream);throw new CallingError('CALL_CLOSED','Call ended before capture could be attached');}
    this.localStream=stream;
    this.microphoneEnabled=stream.getAudioTracks().some(track=>track.enabled);
    this.cameraEnabled=stream.getVideoTracks().some(track=>track.enabled);
    for(const track of stream.getTracks())this.emit('trackAdded',{origin:'local',track,stream});
    this.emit('mediaChanged',{microphoneEnabled:this.microphoneEnabled,cameraEnabled:this.cameraEnabled});
  }
  update(snapshot) {
    if(snapshot.revision<=this.snapshot.revision)return;
    require('./index').applySnapshot(this.snapshot,snapshot);
    this.snapshot=immutable(snapshot);
    this.emit('stateChanged',{state:this.snapshot});this.emit('participantChanged',{participants:this.snapshot.participants});
    if(TERMINAL.has(snapshot.state)){this.cleanup();this.emit('ended',{state:this.snapshot});return;}
    if(!this.owns()&&snapshot.participants.find(p=>p.userId===this.client.identity.userId)?.deviceId){this.cleanup();return;}
    if(this.localStream&&['CONNECTING','ACTIVE','RECONNECTING'].includes(snapshot.state)) {
      this.ensurePeer().then(()=>{
        if(this.pc?.connectionState==='connected'&&snapshot.participants.find(p=>p.deviceId===this.client.identity.deviceId)?.state==='joining'){this.reported=false;this.reportConnected();}
      }).catch(error=>this.fail(error));
    }
  }
  async ensurePeer() {
    if(this.closed)throw new CallingError('CALL_CLOSED','Call is closed');
    if(this.pc)return this.pc;
    if(this.creating)return this.creating;
    this.creating=(async()=>{
      if(!this.localStream||!this.peer()?.deviceId)return null;
      const iceServers=await this.client.iceServers();
      if(this.closed)return null;
      const pc=this.client.adapter.createPeer({iceServers,iceTransportPolicy:this.client.options.iceTransportPolicy||'all'});
      this.pc=pc;
      for(const track of this.localStream.getTracks()) {
        const sender=pc.addTrack(track,this.localStream);
        if(track.kind==='video')this.videoSender=sender;
      }
      if(this.snapshot.kind==='video'&&!this.videoSender)this.videoSender=pc.addTransceiver('video',{direction:'sendrecv'}).sender;
      pc.onicecandidate=event=> {
        if(this.closed||!this.negotiationId)return;
        const candidate=event.candidate?.toJSON?event.candidate.toJSON():event.candidate;
        const safe=candidate?{candidate:candidate.candidate,sdpMid:candidate.sdpMid??null,sdpMLineIndex:candidate.sdpMLineIndex??null,...(candidate.usernameFragment?{usernameFragment:candidate.usernameFragment}:{})}:null;
        this.outgoing.push({candidate:safe,negotiationId:this.negotiationId});
        this.flushOutgoing().catch(error=>this.fail(error));
      };
      pc.ontrack=event=> {
        if(this.closed)return;
        const stream=event.streams?.[0]||this.remoteStream||this.client.adapter.createStream();
        if(!stream.getTracks().some(track=>track.id===event.track.id))stream.addTrack(event.track);
        this.remoteStream=stream;this.emit('trackAdded',{origin:'remote',track:event.track,stream});
      };
      pc.onconnectionstatechange=()=>this.connectionChanged();
      pc.oniceconnectionstatechange=()=>this.connectionChanged();
      this.pollStats();
      if(this.initiator())await this.offer(false);
      return pc;
    })().finally(()=>{this.creating=null;});
    return this.creating;
  }
  async signal(type,payload,requestId) {
    if(this.closed)throw new CallingError('CALL_CLOSED','Call is closed');
    return this.client.command(this.id,type,{targetDeviceId:this.peer().deviceId,...payload},requestId);
  }
  async offer(restart) {
    if(this.closed||!this.initiator()||!this.pc||this.pc.signalingState!=='stable'||this.offering)return;
    this.offering=true;this.descriptionSent=false;this.negotiationId=this.client.uuid();
    this.outgoing=[];
    try {
      const description=await this.pc.createOffer({iceRestart:restart});
      if(this.closed)return;
      await this.pc.setLocalDescription(description);fingerprints(this.pc.localDescription.sdp);
      await this.signal('rtc:offer',{sdp:this.pc.localDescription.sdp,negotiationId:this.negotiationId});
      this.descriptionSent=true;await this.flushOutgoing();
    } finally {this.offering=false;}
  }
  async flushOutgoing() {
    if(!this.descriptionSent||this.flushing||this.closed)return;
    this.flushing=true;
    try {while(this.outgoing.length&&!this.closed)await this.signal('rtc:ice',this.outgoing.shift());}
    finally {this.flushing=false;}
  }
  receive(message) {
    this.signalQueue=this.signalQueue.then(async()=>{
      if(this.closed)return;
      // Fetch authoritative selected devices when an offer races the accept response.
      if(!this.peer()?.deviceId||this.snapshot.state==='RINGING')this.update(await this.client.snapshot(this.id));
      const peer=this.peer();
      if(message.payload.fromUserId!==peer?.userId||message.payload.fromDeviceId!==peer?.deviceId||!this.owns())throw new CallingError('PEER_IDENTITY_MISMATCH','Signaling peer does not match the accepted device');
      if(message.type==='call:quality'){this.emit('qualityChanged',{origin:'remote',stats:immutable({...message.payload,targetDeviceId:undefined,fromUserId:undefined,fromDeviceId:undefined})});return;}
      if(message.type==='rtc:restart'){await this.restartIce();return;}
      if(!this.localStream)return;
      const pc=await this.ensurePeer();if(!pc||this.closed)return;
      const payload=message.payload;
      if(message.type==='rtc:ice') {
        if(!payload.negotiationId)return;
        if(!pc.remoteDescription||payload.negotiationId!==this.negotiationId){
          if(this.candidates.length>=128)throw new CallingError('SIGNAL_LIMIT','Too many pending ICE candidates');
          this.candidates.push(payload);return;
        }
        if(payload.candidate)await pc.addIceCandidate(this.client.adapter.iceCandidate(payload.candidate));return;
      }
      if(message.type==='rtc:offer'||message.type==='rtc:answer') {
        const offer=message.type==='rtc:offer';
        if(offer===this.initiator())throw new CallingError('NEGOTIATION_DIRECTION','Only the initiator may send an offer');
        if(!payload.negotiationId||(!offer&&payload.negotiationId!==this.negotiationId))return;
        const fingerprint=fingerprints(payload.sdp);
        if(this.peerFingerprint&&this.peerFingerprint!==fingerprint)throw new CallingError('PEER_IDENTITY_MISMATCH','Peer DTLS fingerprint changed during this call');
        this.peerFingerprint=fingerprint;
        if(offer){this.negotiationId=payload.negotiationId;this.descriptionSent=false;this.outgoing=[];}
        await pc.setRemoteDescription(this.client.adapter.description({type:offer?'offer':'answer',sdp:payload.sdp}));
        const buffered=this.candidates;this.candidates=[];
        for(const candidate of buffered)if(candidate.negotiationId===this.negotiationId&&candidate.candidate)await pc.addIceCandidate(this.client.adapter.iceCandidate(candidate.candidate));
        if(offer) {
          await pc.setLocalDescription(await pc.createAnswer());
          await this.signal('rtc:answer',{sdp:pc.localDescription.sdp,negotiationId:this.negotiationId});
          this.descriptionSent=true;await this.flushOutgoing();
        }
      }
    }).catch(error=>this.fail(error));
    return this.signalQueue;
  }
  connectionChanged() {
    if(this.closed||!this.pc)return;
    const state=this.pc.connectionState||this.pc.iceConnectionState;
    if(state==='connected'||state==='completed'){this.restartCount=0;this.reportConnected();}
    else if(['failed','disconnected'].includes(state)||['failed','disconnected'].includes(this.pc.iceConnectionState)) {
      this.reported=false;
      if(this.restarting)return;
      this.restarting=true;
      this.timer(()=>{this.restarting=false;if(this.pc&&!['connected','completed'].includes(this.pc.connectionState||this.pc.iceConnectionState))this.restartIce().catch(error=>this.fail(error));},1000);
    }
  }
  async reportConnected() {
    if(this.reported||this.closed||!this.client.connected)return;
    this.reported=true;
    try {await this.client.command(this.id,'call:state',{state:'ACTIVE'});}
    catch(error){this.reported=false;if(!this.closed)this.emit('error',{error:asError(error)});}
  }
  async restartIce() {
    if(this.closed||!this.pc)return;
    if(!this.client.connected)return;
    if(this.restartingOffer)return this.restartingOffer;
    if(this.restartCount>=3)throw new CallingError('RECONNECT_FAILED','ICE recovery exhausted its retry limit');
    this.restartCount++;this.reported=false;
    this.restartingOffer=(async()=>{
      if(this.snapshot.state==='ACTIVE')await this.client.command(this.id,'call:state',{state:'RECONNECTING'});
      if(this.initiator()) {
        const iceServers=await this.client.iceServers();if(this.closed)return;
        this.pc.setConfiguration({iceServers,iceTransportPolicy:this.client.options.iceTransportPolicy||'all'});
        await this.offer(true);
      } else await this.signal('rtc:restart',{});
      this.timer(()=>{if(this.pc&&!['connected','completed'].includes(this.pc.connectionState||this.pc.iceConnectionState))this.restartIce().catch(error=>this.fail(error));},4000);
    })().finally(()=>{this.restartingOffer=null;});
    return this.restartingOffer;
  }
  async resumed() {
    this.reported=false;this.update(await this.client.snapshot(this.id));
    if(this.closed||!this.pc)return;
    await this.client.command(this.id,'call:resume',{});
    if(['connected','completed'].includes(this.pc.connectionState||this.pc.iceConnectionState))await this.reportConnected();
    else await this.restartIce();
  }
  async getStats() {
    if(!this.pc||this.closed)return null;
    const report=await this.pc.getStats();if(this.closed)return null;
    const stats=summarizeStats(report,this.previousStats);this.previousStats=stats;
    return immutable(stats);
  }
  async getDiagnostics() {
    const stats=await this.getStats()||this.previousStats||null;
    return immutable({version:1,collectedAt:new Date().toISOString(),call:{id:this.id,kind:this.snapshot.kind,mode:this.snapshot.mode,topology:this.snapshot.topology,state:this.snapshot.state,revision:this.snapshot.revision},
      iceTransportPolicy:this.client.options.iceTransportPolicy||'all',directOnly:this.client.options.directOnly===true,
      peerConnectionState:this.pc?.connectionState||'closed',capturePresent:!!this.localStream,screenSharing:!!this.screenStream,
      capabilities:{...this.getCapabilities()},statistics:stats?{...stats,codecs:[...(stats.codecs||[])]}:null});
  }
  pollStats() {
    this.timer(async()=>{
      if(this.closed)return;
      try {
        const stats=await this.getStats();if(stats){this.emit('qualityChanged',{origin:'local',stats});
          if(this.client.iceExpiration&&this.client.iceExpiration-Date.now()<60000&&this.client.connected)await this.restartIce();
          if(this.videoSender?.setParameters) {
            const parameters=this.videoSender.getParameters();
            if(parameters.encodings?.length){parameters.encodings.forEach(encoding=>{encoding.maxBitrate=stats.packetLoss>.08||stats.rttMs>600?250000:1000000;});await this.videoSender.setParameters(parameters).catch(()=>{});}
          }
        }
      } catch(error){if(!this.closed)this.emit('error',{error:asError(error)});}
      if(!this.closed)this.pollStats();
    },2000);
  }
  async accept(options={}){return this.client.accept(this.id,options);}
  async reject(){return this.client.action(this,'reject');}
  async cancel(){return this.client.action(this,'cancel');}
  async end(){return this.client.action(this,'end');}
  async leave(){return this.client.action(this,'leave');}
  async inviteParticipant(){throw new CallingError('UNSUPPORTED','Group calling requires C4');}
  async setMicrophoneEnabled(enabled) {
    if(typeof enabled!=='boolean')throw new CallingError('INVALID_REQUEST','Enabled must be boolean');
    if(this.closed||!this.localStream)throw new CallingError('CALL_CLOSED','Local capture is not active');
    this.localStream.getAudioTracks().forEach(track=>{track.enabled=enabled;});this.microphoneEnabled=enabled;
    this.emit('mediaChanged',{microphoneEnabled:enabled,cameraEnabled:this.cameraEnabled});
  }
  async setCameraEnabled(enabled) {
    if(typeof enabled!=='boolean')throw new CallingError('INVALID_REQUEST','Enabled must be boolean');
    if(this.snapshot.kind!=='video')throw new CallingError('UNSUPPORTED','Camera is unavailable in an audio call');
    if(this.closed||!this.localStream)throw new CallingError('CALL_CLOSED','Local capture is not active');
    if(enabled&&!this.localStream.getVideoTracks().length)await this.replaceInput('videoinput');
    this.localStream.getVideoTracks().forEach(track=>{track.enabled=enabled;});this.cameraEnabled=enabled;
    this.emit('mediaChanged',{microphoneEnabled:this.microphoneEnabled,cameraEnabled:enabled});
  }
  async replaceInput(kind,deviceId) {
    if(this.closed||!this.localStream)throw new CallingError('CALL_CLOSED','Local capture is not active');
    const type=kind==='audioinput'?'audio':'video';
    const stream=await this.client.adapter.capture({kind:type==='video'?'video':'audio',audio:type==='audio',video:type==='video',deviceId});
    const track=stream.getTracks().find(item=>item.kind===type);
    if(this.closed){this.releaseStream(stream);return;}
    const sender=type==='video'?this.videoSender:this.pc?.getSenders().find(item=>item.track?.kind==='audio');
    try{if(sender)await sender.replaceTrack(track);}catch(error){this.releaseStream(stream);throw asError(error);}
    if(this.closed){this.releaseStream(stream);return;}
    const previous=this.localStream.getTracks().filter(item=>item.kind===type);
    previous.forEach(item=>{this.localStream.removeTrack(item);item.stop();this.client.adapter.releaseTrack?.(item);this.emit('trackRemoved',{origin:'local',track:item});});
    stream.removeTrack(track);
    this.localStream.addTrack(track);track.enabled=type==='audio'?this.microphoneEnabled:this.cameraEnabled;
    this.releaseStream(stream);
    this.emit('trackAdded',{origin:'local',track,stream:this.localStream});
  }
  async switchCamera(deviceId) {
    if(this.screenStream)throw new CallingError('INVALID_STATE','Stop screen sharing before switching the camera');
    if(this.client.adapter.switchCamera&&!deviceId)return this.client.adapter.switchCamera(this.localStream);
    if(!deviceId){
      const cameras=(await this.client.adapter.enumerateDevices()).filter(device=>device.kind==='videoinput');
      if(cameras.length<2)throw new CallingError('UNSUPPORTED','No second camera is available');
      const current=this.localStream?.getVideoTracks()[0]?.getSettings?.().deviceId;
      deviceId=cameras[(cameras.findIndex(device=>device.deviceId===current)+1)%cameras.length].deviceId;
    }
    return this.replaceInput('videoinput',deviceId);
  }
  async setAudioInput(deviceId){return this.replaceInput('audioinput',deviceId);}
  async setAudioOutput(deviceId,element){
    if(!this.client.adapter.setAudioOutput)throw new CallingError('UNSUPPORTED','Audio output selection is unavailable');
    return this.client.adapter.setAudioOutput(deviceId,element);
  }
  async startScreenShare() {
    if(!this.getCapabilities().screenShare||this.snapshot.kind!=='video'||!this.videoSender||this.screenStream)throw new CallingError('UNSUPPORTED','Screen sharing is unavailable in this call');
    const stream=await this.client.adapter.captureScreen();
    if(this.closed){this.releaseStream(stream);return;}
    try {await this.videoSender.replaceTrack(stream.getVideoTracks()[0]);this.screenStream=stream;stream.getVideoTracks()[0].onended=()=>this.stopScreenShare().catch(error=>this.fail(error));this.emit('mediaChanged',{screenSharing:true});}
    catch(error){this.releaseStream(stream);throw asError(error);}
  }
  async stopScreenShare(){
    if(!this.screenStream)return;
    const stream=this.screenStream;this.screenStream=null;
    this.releaseStream(stream);
    if(!this.closed)await this.videoSender.replaceTrack(this.localStream.getVideoTracks()[0]||null);
    this.emit('mediaChanged',{screenSharing:false});
  }
  async fail(error) {
    if(this.closed||this.failing)return;this.failing=true;
    this.emit('error',{error:asError(error)});
    this.cleanup();
    try {await this.client.action(this,this.snapshot.state==='RINGING'?(this.initiator()?'cancel':'reject'):'end');}
    catch {this.cleanup();}
  }
  cleanup() {
    if(this.closed)return;this.closed=true;
    this.timers.forEach(clearTimeout);this.timers.clear();
    if(this.pc){this.pc.ontrack=null;this.pc.onicecandidate=null;this.pc.onconnectionstatechange=null;this.pc.oniceconnectionstatechange=null;this.pc.close();this.pc=null;}
    for(const [origin,stream] of [['local',this.localStream],['remote',this.remoteStream],['screen',this.screenStream]]) {
      stream?.getTracks().forEach(track=>this.emit('trackRemoved',{origin,track}));
      this.releaseStream(stream);
    }
    this.candidates=[];this.outgoing=[];this.localStream=null;this.remoteStream=null;this.screenStream=null;
  }
}
module.exports={PeerCall,TERMINAL,fingerprints};
