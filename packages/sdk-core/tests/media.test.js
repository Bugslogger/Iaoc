const {test}=require('node:test');const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');const {EventEmitter}=require('node:events');
const {PeerCall,fingerprints}=require('../peer-call');const {summarizeStats}=require('../stats');
const {createCallingClient}=require('..');
const a=randomUUID(),b=randomUUID(),id=randomUUID(),negotiationId=randomUUID();
const sdp='v=0\r\na=fingerprint:sha-256 '+Array(32).fill('AB').join(':')+'\r\n';
const snapshot=()=>({id,kind:'video',mode:'online',topology:'p2p',state:'CONNECTING',revision:2,initiatorId:'alice',createdAt:new Date().toISOString(),answeredAt:new Date().toISOString(),endedAt:null,deadlineAt:new Date(Date.now()+20000).toISOString(),endReason:null,participants:[{userId:'alice',deviceId:a,role:'initiator',state:'joining'},{userId:'bob',deviceId:b,role:'member',state:'joining'}]});
function stream(){const tracks=['audio','video'].map(kind=>({id:randomUUID(),kind,enabled:true,stopped:false,stop(){this.stopped=true;}}));return {getTracks:()=>tracks,getAudioTracks:()=>tracks.filter(t=>t.kind==='audio'),getVideoTracks:()=>tracks.filter(t=>t.kind==='video'),addTrack:track=>tracks.push(track),removeTrack:track=>tracks.splice(tracks.indexOf(track),1)};}
class FakePeer{
  constructor(){this.signalingState='stable';this.senders=[];this.added=[];this.connectionState='new';}
  addTrack(track){const sender={track,replaceTrack:async value=>{sender.track=value;}};this.senders.push(sender);return sender;}
  getSenders(){return this.senders;}
  async createOffer(){return {type:'offer',sdp};}
  async createAnswer(){return {type:'answer',sdp};}
  async setLocalDescription(value){this.localDescription=value;this.signalingState=value.type==='offer'?'have-local-offer':'stable';}
  async setRemoteDescription(value){this.remoteDescription=value;this.signalingState=value.type==='offer'?'have-remote-offer':'stable';}
  async addIceCandidate(value){assert.ok(this.remoteDescription);this.added.push(value);}
  async getStats(){return new Map();}
  setConfiguration(){}
  close(){this.closed=true;}
}
function fixture(){const pc=new FakePeer(),messages=[],errors=[];const client={identity:{userId:'bob',deviceId:b},options:{},connected:true,uuid:randomUUID,adapter:{createPeer:()=>pc,description:v=>v,iceCandidate:v=>v},iceServers:async()=>[],command:async(...args)=>{messages.push(args);return {ok:true};},emit:(event,data)=>{if(event==='error')errors.push(data.error);},action:async call=>call.cleanup(),getCapabilities:()=>({screenShare:true})};const media=stream(),call=new PeerCall(client,snapshot(),media);return {pc,client,call,messages,errors,media};}
test('ICE is buffered until an authenticated offer sets the remote description',async()=>{
  const f=fixture();try{
    await f.call.receive({type:'rtc:ice',payload:{fromUserId:'alice',fromDeviceId:a,negotiationId,candidate:{candidate:'test'}}});assert.equal(f.pc.added.length,0);
    await f.call.receive({type:'rtc:offer',payload:{fromUserId:'alice',fromDeviceId:a,negotiationId,sdp}});
    assert.equal(f.pc.added.length,1);assert.equal(f.pc.remoteDescription.type,'offer');assert.equal(f.messages[0][1],'rtc:answer');assert.equal(f.errors.length,0);
  }finally{f.call.cleanup();}
});
test('selected device identity and DTLS fingerprint changes fail closed',async()=>{
  for(const wrongDevice of [true,false]){
    const f=fixture();
    if(!wrongDevice)await f.call.receive({type:'rtc:offer',payload:{fromUserId:'alice',fromDeviceId:a,negotiationId,sdp}});
    await f.call.receive({type:'rtc:offer',payload:{fromUserId:'alice',fromDeviceId:wrongDevice?randomUUID():a,negotiationId:randomUUID(),sdp:wrongDevice?sdp:sdp.replaceAll('AB','CD')}});
    assert.equal(f.errors[0].code,'PEER_IDENTITY_MISMATCH');assert.ok(f.call.closed);assert.ok(f.media.getTracks().every(track=>track.stopped));
  }
  assert.throws(()=>fingerprints('v=0'),error=>error.code==='INVALID_FINGERPRINT');
});
test('terminal cleanup closes the peer, media tracks, callbacks and timers',async()=>{
  const f=fixture();await f.call.ensurePeer();f.call.timer(()=>assert.fail('Leaked timer'),100);
  f.call.update({...snapshot(),state:'ENDED',revision:3,endedAt:new Date().toISOString()});
  assert.equal(f.pc.closed,true);assert.equal(f.pc.ontrack,null);assert.equal(f.call.timers.size,0);assert.ok(f.media.getTracks().every(track=>track.stopped));
});
test('native stream containers and replaced tracks are released without releasing a transferred live track',async()=>{
  const f=fixture();const releases=[],releasedTracks=[];
  f.client.adapter.releaseStream=value=>releases.push(value);f.client.adapter.releaseTrack=value=>releasedTracks.push(value);
  await f.call.ensurePeer();const original=f.media.getVideoTracks()[0],replacement=stream(),newCamera=replacement.getVideoTracks()[0];
  f.client.adapter.capture=async()=>replacement;
  await f.call.switchCamera('second');
  assert.equal(f.media.getVideoTracks()[0],newCamera);assert.equal(newCamera.stopped,false);assert.equal(replacement.getVideoTracks().length,0);
  assert.ok(releases.includes(replacement));assert.ok(releasedTracks.includes(original));
  f.call.cleanup();f.call.cleanup();assert.equal(releases.filter(value=>value===f.media).length,1);assert.ok(newCamera.stopped);
});
test('mute/camera controls affect tracks and replacement failure releases new capture',async()=>{
  const f=fixture();await f.call.ensurePeer();await f.call.setMicrophoneEnabled(false);await f.call.setCameraEnabled(false);
  assert.equal(f.media.getAudioTracks()[0].enabled,false);assert.equal(f.media.getVideoTracks()[0].enabled,false);
  const replacement=stream();f.client.adapter.capture=async()=>replacement;f.call.videoSender.replaceTrack=async()=>{throw new Error('replacement failed');};
  await assert.rejects(f.call.switchCamera('camera-2'));assert.ok(replacement.getTracks().every(track=>track.stopped));f.call.cleanup();
});
test('statistics derive bitrate and candidate type without leaking addresses',()=>{
  const reports=new Map([['local',{id:'local',type:'local-candidate',candidateType:'relay',address:'private-address',protocol:'udp'}],['remote',{id:'remote',type:'remote-candidate',candidateType:'host',address:'secret-address'}],['pair',{id:'pair',type:'candidate-pair',state:'succeeded',nominated:true,localCandidateId:'local',remoteCandidateId:'remote',currentRoundTripTime:.02}],['audio',{id:'audio',type:'inbound-rtp',bytesReceived:1000,packetsReceived:100,packetsLost:1,jitter:.003,timestamp:1000}]]);
  const first=summarizeStats(reports);reports.get('audio').bytesReceived=2000;reports.get('audio').timestamp=2000;
  const next=summarizeStats(reports,first);assert.equal(next.receiveBitrate,8000);assert.equal(next.connectionType,'relay');assert.equal(next.rttMs,20);assert.equal(next.jitterMs,3);assert.ok(!JSON.stringify(next).includes('address'));
});
test('call diagnostics retain path evidence after cleanup without identities, addresses or SDP',async()=>{
  const f=fixture();await f.call.ensurePeer();f.call.previousStats={connectionType:'relay',bytesSent:500,bytesReceived:900,codecs:['audio/opus']};f.call.cleanup();
  const report=await f.call.getDiagnostics();assert.equal(report.statistics.connectionType,'relay');assert.equal(report.capturePresent,false);assert.equal(report.call.id,id);
  assert.equal(Object.isFrozen(report),true);assert.equal(Object.isFrozen(report.statistics),true);
  const text=JSON.stringify(report);for(const forbidden of ['alice','bob',a,b,'fingerprint','sdp','candidate:'])assert.equal(text.includes(forbidden),false);
});
test('screen share replaces video and stopping it releases capture and restores camera',async()=>{
  const f=fixture();await f.call.ensurePeer();const screen=stream();f.client.adapter.captureScreen=async()=>screen;
  const camera=f.media.getVideoTracks()[0];await f.call.startScreenShare();assert.equal(f.call.videoSender.track,screen.getVideoTracks()[0]);
  await f.call.stopScreenShare();assert.equal(f.call.videoSender.track,camera);assert.ok(screen.getTracks().every(track=>track.stopped));f.call.cleanup();
});
test('disposing while permission capture is pending releases its late stream',async()=>{
  let resolveCapture,started;const pending=new Promise(resolve=>{started=resolve;});let posts=0;
  class Socket extends EventEmitter{constructor(){super();this.io=new EventEmitter();}connect(){queueMicrotask(()=>super.emit('session',{epoch:1,userId:'alice',deviceId:a,expiresAt:new Date(Date.now()+300000).toISOString()}));}disconnect(){super.emit('disconnect','io client disconnect');}timeout(){return this;}}
  const socket=new Socket();
  const client=createCallingClient({directOnly:true,apiUrl:'http://example.invalid',mediaAdapter:{uuid:randomUUID,capabilities:{audio:true,video:true},capture:()=>{started();return new Promise(resolve=>{resolveCapture=resolve;});}},getAccessToken:async()=>'scoped-test-token',createSocket:()=>socket,
    fetch:async(url,options)=>{if(options.method==='POST')posts++;return {ok:true,status:200,json:async()=>({data:{calls:[],nextCursor:null}})};}});
  await client.connect();const operation=client.startCall({peerIds:['bob'],kind:'video'});await pending;
  await assert.rejects(client.startCall({peerIds:['bob'],kind:'video'}),error=>error.code==='BUSY');
  await client.dispose();const media=stream();resolveCapture(media);await assert.rejects(operation,error=>error.code==='CANCELED');assert.equal(posts,0);assert.ok(media.getTracks().every(track=>track.stopped));
});
test('an already-canceled start/accept does not request capture or an invitation snapshot',async()=>{
  let captures=0,lookups=0;
  class Socket extends EventEmitter{constructor(){super();this.io=new EventEmitter();}connect(){queueMicrotask(()=>super.emit('session',{epoch:1,userId:'alice',deviceId:a,expiresAt:new Date(Date.now()+300000).toISOString()}));}disconnect(){}timeout(){return this;}}
  const client=createCallingClient({directOnly:true,apiUrl:'http://example.invalid',mediaAdapter:{uuid:randomUUID,capabilities:{audio:true,video:true},capture:async()=>{captures++;return stream();}},getAccessToken:async()=>'test',createSocket:()=>new Socket(),
    fetch:async url=>{if(!url.includes('?limit='))lookups++;return {ok:true,status:200,json:async()=>({data:{calls:[],nextCursor:null}})};}});
  await client.connect();const abort=new AbortController();abort.abort();
  await assert.rejects(client.startCall({peerIds:['bob'],kind:'video'},{signal:abort.signal}),error=>error.code==='CANCELED');
  await assert.rejects(client.accept(id,{signal:abort.signal}),error=>error.code==='CANCELED');
  assert.equal(captures,0);assert.equal(lookups,0);await client.dispose();
});
test('a normalized permission denial cannot silently trigger audio fallback',async()=>{
  let captures=0;
  class Socket extends EventEmitter{constructor(){super();this.io=new EventEmitter();}connect(){queueMicrotask(()=>super.emit('session',{epoch:1,userId:'alice',deviceId:a,expiresAt:new Date(Date.now()+300000).toISOString()}));}disconnect(){}timeout(){return this;}}
  const {CallingError}=require('..');
  const client=createCallingClient({directOnly:true,allowAudioFallback:true,mediaAdapter:{uuid:randomUUID,capabilities:{audio:true,video:true},capture:async()=>{captures++;throw new CallingError('PERMISSION_DENIED','Permission denied');}},getAccessToken:async()=>'test',createSocket:()=>new Socket(),
    fetch:async()=>({ok:true,status:200,json:async()=>({data:{calls:[],nextCursor:null}})})});
  await client.connect();await assert.rejects(client.startCall({peerIds:['bob'],kind:'video'}),error=>error.code==='PERMISSION_DENIED');assert.equal(captures,1);await client.dispose();
});
test('accept reserves capture while an uncached invitation snapshot is loading',async()=>{
  let resolveSnapshot,snapshotStarted;const loading=new Promise(resolve=>{snapshotStarted=resolve;});let lookups=0,captures=0;
  class Socket extends EventEmitter{constructor(){super();this.io=new EventEmitter();}connect(){queueMicrotask(()=>super.emit('session',{epoch:1,userId:'bob',deviceId:b,expiresAt:new Date(Date.now()+300000).toISOString()}));}disconnect(){}timeout(){return this;}}
  const client=createCallingClient({directOnly:true,mediaAdapter:{uuid:randomUUID,capabilities:{audio:true,video:true},capture:async()=>{captures++;return stream();},createPeer:()=>new FakePeer()},getAccessToken:async()=>'test',createSocket:()=>new Socket(),
    fetch:async(url,options)=>{
      if(url.includes('?limit='))return {ok:true,status:200,json:async()=>({data:{calls:[],nextCursor:null}})};
      if(options.method==='GET'){lookups++;snapshotStarted();return new Promise(resolve=>{resolveSnapshot=()=>resolve({ok:true,status:200,json:async()=>({data:{...snapshot(),state:'RINGING',revision:1,answeredAt:null,participants:[snapshot().participants[0],{...snapshot().participants[1],deviceId:null,state:'ringing'}]}})});});}
      const ended=JSON.parse(options.body).action==='end';return {ok:true,status:200,json:async()=>({data:{...snapshot(),...(ended?{state:'ENDED',revision:3,endedAt:new Date().toISOString()}:{})}})};
    }});
  await client.connect();const accepting=client.accept(id);await loading;
  await assert.rejects(client.accept(id),error=>error.code==='BUSY');assert.equal(lookups,1);
  resolveSnapshot();const call=await accepting;assert.equal(captures,1);
  await assert.rejects(client.accept(id),error=>error.code==='INVALID_STATE');assert.equal(call.closed,false);assert.equal(captures,1);
  await client.dispose();assert.equal(call.closed,true);
});
test('a late captured stream is released if its call already ended',()=>{
  const f=fixture();f.call.cleanup();const late=stream();assert.throws(()=>f.call.attach(late),error=>error.code==='CALL_CLOSED');assert.ok(late.getTracks().every(track=>track.stopped));
});
