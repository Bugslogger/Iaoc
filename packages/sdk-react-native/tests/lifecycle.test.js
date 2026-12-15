const test=require('node:test');
const assert=require('node:assert/strict');
const {createCallKeepAdapter,createNativeCallLifecycle}=require('../index');

function fixture(){
  const sdkListeners=new Map(),nativeListeners=new Map(),shown=[],ended=[],routes=[];
  const call={id:'call-id',snapshot:{state:'RINGING'},closed:false,accept:async()=>{},reject:async()=>{call.snapshot.state='REJECTED';},end:async()=>{call.snapshot.state='ENDED';}};
  const client={getCalls:()=>[call],accept:async()=>{call.snapshot.state='CONNECTING';return call;},on:(name,fn)=>{sdkListeners.set(name,fn);return()=>sdkListeners.delete(name);}};
  const callUi={addEventListener:(name,fn)=>{nativeListeners.set(name,fn);},removeEventListener:name=>nativeListeners.delete(name),showIncomingCall:async input=>shown.push(input),endCall:async id=>ended.push(id),setCurrentCallActive:async id=>routes.push(['active',id]),getAudioRoutes:async()=>['Speaker','Bluetooth'],setAudioRoute:async(...args)=>routes.push(args)};
  return {sdkListeners,nativeListeners,shown,ended,routes,client,call,callUi};
}

test('incoming call is presented by native UI and its actions resolve through the SDK',async()=>{
  const f=fixture(),bridge=createNativeCallLifecycle({client:f.client,callUi:f.callUi,displayName:'Calling Lab'});
  f.sdkListeners.get('incomingCall')({call:f.call});
  assert.deepEqual(f.shown,[{callUUID:'call-id',handle:'caller',localizedCallerName:'Calling Lab',hasVideo:false}]);
  await f.nativeListeners.get('answerCall')({callUUID:'call-id'});
  assert.deepEqual(f.routes,[['active','call-id']]);
  assert.deepEqual(await bridge.getAudioRoutes(),['Speaker','Bluetooth']);
  await bridge.setAudioRoute('call-id','Bluetooth');
  assert.deepEqual(f.routes.at(-1),['call-id','Bluetooth']);
  await f.nativeListeners.get('endCall')({callUUID:'call-id'});
  assert.equal(f.call.snapshot.state,'ENDED');
  bridge.dispose();
  assert.equal(f.nativeListeners.size,0);
});

test('terminal call changes dismiss the system UI and adapter disposal unsubscribes',()=>{
  const f=fixture(),bridge=createNativeCallLifecycle({client:f.client,callUi:f.callUi});
  f.sdkListeners.get('stateChanged')({callId:'call-id',state:{state:'MISSED'}});
  assert.deepEqual(f.ended,['call-id']);
  bridge.dispose();bridge.dispose();
  assert.equal(f.sdkListeners.size,0);assert.equal(f.nativeListeners.size,0);
});

test('CallKeep adapter maps its API to the platform-neutral call UI contract',async()=>{
  const calls=[],callKeep={addEventListener:(...a)=>calls.push(['listen',...a]),removeEventListener:(...a)=>calls.push(['unlisten',...a]),displayIncomingCall:(...a)=>calls.push(['incoming',...a]),setCurrentCallActive:id=>calls.push(['active',id]),endCall:id=>calls.push(['end',id]),getAudioRoutes:()=>['Speaker'],setAudioRoute:(...a)=>calls.push(['route',...a])};
  const adapter=createCallKeepAdapter(callKeep);
  await adapter.showIncomingCall({callUUID:'u',handle:'alice',localizedCallerName:'Alice',hasVideo:true});
  assert.deepEqual(calls[0],['incoming','u','alice','Alice','generic',true]);
});
