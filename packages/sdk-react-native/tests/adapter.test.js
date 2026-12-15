const {test}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const {createReactNativeMediaAdapter}=require('..');
test('native adapter delegates to injected WebRTC and reports unimplemented native features',async()=>{
  const stream={getAudioTracks:()=>[{}],getVideoTracks:()=>[],getTracks:()=>[{}]};
  let constraints;const adapter=createReactNativeMediaAdapter({uuid:randomUUID,webrtc:{mediaDevices:{getUserMedia:async value=>{constraints=value;return stream;},enumerateDevices:async()=>[]}}});
  assert.equal(await adapter.capture({kind:'audio',deviceId:'microphone-2'}),stream);assert.equal(constraints.video,false);assert.equal(constraints.audio.deviceId,'microphone-2');
  assert.equal(adapter.capabilities.audioOutput,false);assert.equal(adapter.capabilities.screenShare,false);assert.equal(adapter.capabilities.nativeIncomingCalls,false);
  assert.throws(()=>adapter.switchCamera(null),error=>error.code==='UNSUPPORTED');
  let streamReleased=false,trackReleased=false;adapter.releaseStream({release(){streamReleased=true;}});adapter.releaseTrack({release(){trackReleased=true;}});
  assert.ok(streamReleased);assert.ok(trackReleased);
});
test('native partial capture is released and rejected instead of silently dropping a requested medium',async()=>{
  let stopped=false,released=false;const stream={getAudioTracks:()=>[{}],getVideoTracks:()=>[],getTracks:()=>[{stop(){stopped=true;}}],release(){released=true;}};
  const adapter=createReactNativeMediaAdapter({uuid:randomUUID,webrtc:{mediaDevices:{getUserMedia:async()=>stream}}});
  await assert.rejects(adapter.capture({kind:'video'}),error=>error.code==='MEDIA_INCOMPLETE');assert.ok(stopped);assert.ok(released);
});
test('native SecurityError is normalized as a permission denial',async()=>{
  const adapter=createReactNativeMediaAdapter({uuid:randomUUID,webrtc:{mediaDevices:{getUserMedia:async()=>{const error=new Error('Permission denied');error.name='SecurityError';throw error;}}}});
  await assert.rejects(adapter.capture({kind:'audio'}),error=>error.code==='PERMISSION_DENIED');
});
