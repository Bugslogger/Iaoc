import React,{useEffect,useRef,useState} from 'react';
import {AppState,PermissionsAndroid,Platform,Pressable,SafeAreaView,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {RTCView} from 'react-native-webrtc';
import RNCallKeep from 'react-native-callkeep';
import {createCallingClient,createCallKeepAdapter,createNativeCallLifecycle} from '@calling-internal/sdk-react-native';
import {v4 as uuid} from 'uuid';

// Foreground development demo. There is no background/CallKit/Telecom claim.
export default function App(){
  const [apiUrl,setApiUrl]=useState('http://127.0.0.1:5100'),[hostUrl,setHostUrl]=useState('http://127.0.0.1:5102');
  const [user,setUser]=useState('bob'),[connected,setConnected]=useState(false),[relay,setRelay]=useState(false);
  const [call,setCall]=useState(null),[snapshot,setSnapshot]=useState(null),[incoming,setIncoming]=useState(false);
  const [streams,setStreams]=useState({}),[error,setError]=useState(''),[stats,setStats]=useState(null),[muted,setMuted]=useState(false),[camera,setCamera]=useState(true);
  const client=useRef(null),active=useRef(null),deviceId=useRef(uuid()),nativeLifecycle=useRef(null),nativeReady=useRef(false);
  function attach(){setStreams(active.current?.getTracks()||{});}
  async function run(operation){setError('');try{await operation();}catch(e){setError(e.message||'Calling failed');}}
  async function permissions(video){
    if(Platform.OS!=='android')return;
    const required=[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,...(video?[PermissionsAndroid.PERMISSIONS.CAMERA]:[])];
    const result=await PermissionsAndroid.requestMultiple(required);
    if(required.some(permission=>result[permission]!==PermissionsAndroid.RESULTS.GRANTED))throw new Error('Camera or microphone permission was denied');
  }
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{if(state==='active'&&client.current&&!client.current.connected)client.current.connect().catch(e=>setError(e.message));});
    return()=>{subscription.remove();nativeLifecycle.current?.dispose();client.current?.dispose();};
  },[]);
  async function connect(){
    if(!__DEV__)throw new Error('Synthetic identity provider is restricted to development builds');
    if(!nativeReady.current){await RNCallKeep.setup({ios:{appName:'Calling Lab'},android:{alertTitle:'Calling permissions',alertDescription:'Calling Lab uses Android Telecom to show and route your calls.',cancelButton:'Cancel',okButton:'Continue',additionalPermissions:[]}});nativeReady.current=true;}
    const sdk=createCallingClient({apiUrl,signalingUrl:apiUrl,directOnly:!relay,iceTransportPolicy:relay?'relay':'all',getAccessToken:async()=>{
      const response=await fetch(hostUrl+'/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId:user,deviceId:deviceId.current,platform:Platform.OS})});
      const body=await response.json();if(!response.ok)throw new Error(body.error?.message||'Demo token request failed');return body.data;
    }});
    client.current=sdk;
    nativeLifecycle.current=createNativeCallLifecycle({client:sdk,callUi:createCallKeepAdapter(RNCallKeep),displayName:'Calling Lab'});
    nativeLifecycle.current.on('error',value=>setError(value.error?.message||'Native call UI failed'));
    sdk.on('connectionChanged',value=>setConnected(value.connected));
    sdk.on('incomingCall',value=>{active.current=value.call;setCall(value.call);setSnapshot(value.call.getState());setIncoming(true);});
    sdk.on('stateChanged',value=>{const handle=sdk.getCalls().find(item=>item.id===value.callId);if(handle&&(!active.current||active.current.id===value.callId)){active.current=handle;setCall(handle);setSnapshot(value.state);if(value.state.state!=='RINGING')setIncoming(false);}});
    sdk.on('trackAdded',attach);sdk.on('trackRemoved',attach);
    sdk.on('ended',()=>{attach();setIncoming(false);});
    sdk.on('qualityChanged',value=>{if(value.origin==='local')setStats(value.stats);});
    sdk.on('error',value=>setError(value.error.message));
    try{await sdk.connect();}catch(e){await sdk.dispose();client.current=null;throw e;}
  }
  async function start(kind){await permissions(kind==='video');const handle=await client.current.startCall({peerIds:[user==='alice'?'bob':'alice'],kind,mode:'online'});active.current=handle;setCall(handle);setSnapshot(handle.getState());attach();}
  const live=snapshot&&!['ENDED','REJECTED','CANCELED','MISSED','FAILED'].includes(snapshot.state);
  const button=(label,action,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} style={[styles.button,disabled&&styles.disabled]} onPress={()=>run(action)}><Text style={styles.buttonText}>{label}</Text></Pressable>;
  return <SafeAreaView style={styles.root}><ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Calling Lab</Text><Text style={styles.secondary}>Foreground mobile demo · native/device acceptance pending</Text>
    {!connected&&<View><Text style={styles.label}>Calling API</Text><TextInput accessibilityLabel="Calling API URL" style={styles.input} value={apiUrl} onChangeText={setApiUrl} autoCapitalize="none"/><Text style={styles.label}>Demo identity backend</Text><TextInput accessibilityLabel="Demo backend URL" style={styles.input} value={hostUrl} onChangeText={setHostUrl} autoCapitalize="none"/>{button('Identity: '+user,()=>setUser(user==='alice'?'bob':'alice'))}{button(relay?'Route: TURN relay':'Route: direct lab',()=>setRelay(!relay))}{button('Connect',connect)}</View>}
    <Text style={styles.label}>{connected?'Connected as '+user:'Disconnected'} · {snapshot?.state||'READY'}</Text>
    {streams.remote&&<RTCView accessibilityLabel="Remote video" streamURL={streams.remote.toURL()} style={styles.remote} objectFit="contain"/>}
    {streams.local&&<RTCView accessibilityLabel="Local video" streamURL={streams.local.toURL()} style={styles.local} mirror objectFit="cover"/>}
    {incoming?<View>{button('Accept',async()=>{await permissions(snapshot.kind==='video');await call.accept();setIncoming(false);attach();})}{button('Reject',()=>call.reject())}</View>:!live?<View>{button('Video call',()=>start('video'),!connected)}{button('Audio call',()=>start('audio'),!connected)}</View>:<View>{button(snapshot.state==='RINGING'?'Cancel':'End',()=>snapshot.state==='RINGING'?call.cancel():call.end())}{button(muted?'Unmute':'Mute',async()=>{await call.setMicrophoneEnabled(muted);setMuted(!muted);})}{snapshot.kind==='video'&&<View>{button(camera?'Camera off':'Camera on',async()=>{await call.setCameraEnabled(!camera);setCamera(!camera);})}{button('Switch camera',()=>call.switchCamera())}</View>}</View>}
    {stats&&<Text style={styles.secondary}>{stats.connectionType} · RTT {Math.round(stats.rttMs)} ms · received {Math.round(stats.receiveBitrate/1000)} kbps</Text>}
    {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <Text style={styles.secondary}>Use trusted HTTPS/WSS endpoints for physical phones. Android USB tests can use adb reverse. Locking or backgrounding this demo ends its session; native background calling belongs to C3.</Text>
  </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:'#101619'},content:{padding:20,gap:12},title:{fontSize:30,fontWeight:'700',color:'#e0e7e4'},secondary:{color:'#a9b8b1',fontSize:13,lineHeight:20},label:{color:'#d0dfc8',fontSize:14,marginVertical:8},input:{backgroundColor:'#182125',borderColor:'#40534a',borderWidth:1,borderRadius:8,color:'#e0e7e4',padding:12},button:{backgroundColor:'#adc979',padding:14,borderRadius:8,marginVertical:5},buttonText:{color:'#1b291b',fontWeight:'700'},disabled:{opacity:.4},remote:{height:300,backgroundColor:'#0b1114'},local:{height:150,backgroundColor:'#0b1114'},error:{color:'#f29b9b'}});
