const {createCallingClient:core,CallingError}=require('@calling-internal/sdk-core');
function createReactNativeMediaAdapter({webrtc,nativeAudio,uuid}={}) {
  if(!webrtc){require('react-native-get-random-values');webrtc=require('react-native-webrtc');uuid=uuid||require('uuid').v4;}
  if(!uuid)throw new CallingError('INVALID_CONFIGURATION','A secure UUID provider is required');
  return {
    capabilities:Object.freeze({audio:!!webrtc.mediaDevices.getUserMedia,video:!!webrtc.mediaDevices.getUserMedia,cameraSwitch:typeof webrtc.MediaStreamTrack?.prototype?._switchCamera==='function',deviceSelection:!!webrtc.mediaDevices.enumerateDevices,
      screenShare:false,audioOutput:!!nativeAudio?.setAudioOutput,nativeIncomingCalls:false}),
    uuid,
    async capture({kind,audio=true,video=kind==='video',deviceId,audioDeviceId,videoDeviceId}={}){
      let stream;
      try{stream=await webrtc.mediaDevices.getUserMedia({
        audio:audio?{echoCancellation:true,noiseSuppression:true,...(audioDeviceId||(!video&&deviceId)?{deviceId:audioDeviceId||deviceId}:{})}:false,
        video:video?{facingMode:'user',width:1280,height:720,frameRate:24,...(videoDeviceId||deviceId?{deviceId:videoDeviceId||deviceId}:{})}:false});}
      catch(error){if(['NotAllowedError','SecurityError'].includes(error.name))throw new CallingError('PERMISSION_DENIED','Camera or microphone permission was denied',{cause:error});throw error;}
      // Native WebRTC can silently omit the track whose permission was denied.
      if(audio&&!stream.getAudioTracks().length||video&&!stream.getVideoTracks().length){
        stream.getTracks().forEach(track=>track.stop());stream.release();
        throw new CallingError('MEDIA_INCOMPLETE','Requested camera or microphone capture is unavailable');
      }
      return stream;
    },
    createPeer:configuration=>new webrtc.RTCPeerConnection(configuration),createStream:()=>new webrtc.MediaStream(),
    description:value=>new webrtc.RTCSessionDescription(value),iceCandidate:value=>new webrtc.RTCIceCandidate(value),
    enumerateDevices:()=>webrtc.mediaDevices.enumerateDevices(),
    releaseStream:stream=>stream.release(),releaseTrack:track=>track.release(),
    switchCamera(stream){const track=stream?.getVideoTracks()[0];if(!track?._switchCamera)throw new CallingError('UNSUPPORTED','Native camera switching is unavailable');track._switchCamera();},
    ...(nativeAudio?{setAudioOutput:deviceId=>nativeAudio.setAudioOutput(deviceId)}:{})
  };
}
function createCallingClient(options){return core({...options,mediaAdapter:options.mediaAdapter||createReactNativeMediaAdapter(options.nativeAdapters)});}
function createCallKeepAdapter(callKeep) {
  if(!callKeep)throw new CallingError('INVALID_CONFIGURATION','react-native-callkeep is required for system call UI');
  return {
    addEventListener:(name,handler)=>callKeep.addEventListener(name,handler),
    removeEventListener:(name,handler)=>callKeep.removeEventListener(name,handler),
    showIncomingCall:({callUUID,handle,localizedCallerName,hasVideo})=>callKeep.displayIncomingCall(callUUID,handle,localizedCallerName,'generic',hasVideo),
    setCurrentCallActive:callUUID=>callKeep.setCurrentCallActive(callUUID),
    endCall:callUUID=>callKeep.endCall(callUUID),
    getAudioRoutes:()=>callKeep.getAudioRoutes(),
    setAudioRoute:(callUUID,routeName)=>callKeep.setAudioRoute(callUUID,routeName)
  };
}

/** Connect the SDK lifecycle to CallKit/Android Telecom while keeping signaling and policy in the host SDK. */
function createNativeCallLifecycle({client,callUi,displayName='Calling',resolveCaller=call=>call.initiatorId}={}) {
  if(!client||!callUi)throw new CallingError('INVALID_CONFIGURATION','A calling client and native call UI adapter are required');
  const subscriptions=[],listeners=new Map();let disposed=false;
  const emit=(name,value)=>{for(const listener of listeners.get(name)||[])listener(value);};
  const on=(name,handler)=>{
    const subscription=callUi.addEventListener?.(name,handler);
    if(typeof subscription==='function')subscriptions.push(subscription);
    else if(subscription?.remove)subscriptions.push(()=>subscription.remove());
    else if(callUi.removeEventListener)subscriptions.push(()=>callUi.removeEventListener(name,handler));
  };
  const sdkUnsubscribe=client.on('incomingCall',async({call})=>{
    if(disposed||call.snapshot.state!=='RINGING')return;
    try{await callUi.showIncomingCall({callUUID:call.id,handle:String(resolveCaller(call)||'caller'),localizedCallerName:displayName,hasVideo:call.snapshot.kind==='video'});}
    catch(error){emit('error',{callId:call.id,error});}
  });
  const stateUnsubscribe=client.on('stateChanged',({callId,state})=>{
    if(state.state==='MISSED'||state.state==='CANCELED'||state.state==='REJECTED'||state.state==='ENDED'||state.state==='FAILED')callUi.endCall?.(callId);
  });
  on('answerCall',async({callUUID})=>{
    try{const call=await client.accept(callUUID);await callUi.setCurrentCallActive?.(callUUID);emit('answered',{call});}
    catch(error){emit('error',{callId:callUUID,error});await callUi.endCall?.(callUUID);}
  });
  on('endCall',async({callUUID})=>{
    try{const call=client.getCalls().find(item=>item.id===callUUID);if(call&&!call.closed)await (call.snapshot.state==='RINGING'?call.reject():call.end());emit('ended',{callId:callUUID});}
    catch(error){emit('error',{callId:callUUID,error});}
  });
  return Object.freeze({
    on(event,listener){if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(listener);return()=>listeners.get(event)?.delete(listener);},
    getAudioRoutes(){if(!callUi.getAudioRoutes)throw new CallingError('UNSUPPORTED','Native audio route discovery is unavailable');return callUi.getAudioRoutes();},
    setAudioRoute(callId,routeName){if(!callUi.setAudioRoute)throw new CallingError('UNSUPPORTED','Native audio routing is unavailable');return callUi.setAudioRoute(callId,routeName);},
    dispose(){if(disposed)return;disposed=true;sdkUnsubscribe();stateUnsubscribe();subscriptions.splice(0).forEach(remove=>remove());listeners.clear();}
  });
}
module.exports={createCallingClient,createReactNativeMediaAdapter,createCallKeepAdapter,createNativeCallLifecycle,CallingError};
