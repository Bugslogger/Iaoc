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
module.exports={createCallingClient,createReactNativeMediaAdapter,CallingError};
