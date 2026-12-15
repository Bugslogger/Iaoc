const {createCallingClient:core,CallingError}=require('@calling-internal/sdk-core');
function createWebMediaAdapter(environment=globalThis) {
  const devices=environment.navigator?.mediaDevices;
  return {
    capabilities:Object.freeze({audio:!!devices?.getUserMedia,video:!!devices?.getUserMedia,screenShare:!!devices?.getDisplayMedia,
      deviceSelection:!!devices?.enumerateDevices,audioOutput:typeof environment.HTMLMediaElement?.prototype?.setSinkId==='function',cameraSwitch:!!devices?.getUserMedia,nativeIncomingCalls:false}),
    uuid:()=>environment.crypto.randomUUID(),
    async capture({kind,audio=true,video=kind==='video',deviceId,audioDeviceId,videoDeviceId}={}) {
      if(!devices?.getUserMedia)throw new CallingError('UNSUPPORTED','Media capture requires a supported browser in a secure context');
      for(const name of [...(audio?['microphone']:[]),...(video?['camera']:[])]){
        let permission;try{permission=await environment.navigator.permissions?.query({name});}catch{/* Some browsers do not expose media permission queries. */}
        if(permission?.state==='denied')throw new CallingError('PERMISSION_DENIED','Camera or microphone permission was denied');
      }
      return devices.getUserMedia({audio:audio?{echoCancellation:true,noiseSuppression:true,autoGainControl:true,...((audioDeviceId||deviceId)&&!video?{deviceId:{exact:audioDeviceId||deviceId}}:audioDeviceId?{deviceId:{exact:audioDeviceId}}:{})}:false,
        video:video?{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:24,max:30},...((videoDeviceId||deviceId)?{deviceId:{exact:videoDeviceId||deviceId}}:{})}:false});
    },
    createPeer:configuration=>new environment.RTCPeerConnection(configuration),
    createStream:()=>new environment.MediaStream(),description:value=>new environment.RTCSessionDescription(value),iceCandidate:value=>new environment.RTCIceCandidate(value),
    enumerateDevices:()=>devices.enumerateDevices(),
    captureScreen:()=>devices.getDisplayMedia({video:true,audio:false}),
    async setAudioOutput(deviceId,element){if(!element?.setSinkId)throw new CallingError('UNSUPPORTED','Audio output selection is unavailable');await element.setSinkId(deviceId);}
  };
}
function createCallingClient(options){return core({...options,mediaAdapter:options.mediaAdapter||createWebMediaAdapter()});}
module.exports={createCallingClient,createWebMediaAdapter,CallingError};
