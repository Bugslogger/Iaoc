import React,{useEffect,useRef,useState} from 'react';
import {createCallingClient} from '@calling-internal/sdk-web';

export default function CallingLab(){
  const [user,setUser]=useState(new URLSearchParams(location.search).get('user')==='bob'?'bob':'alice');
  const [connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [state,setState]=useState(null),[incoming,setIncoming]=useState(null),[call,setCall]=useState(null);
  const [microphone,setMicrophone]=useState(true),[camera,setCamera]=useState(true),[screen,setScreen]=useState(false);
  const [stats,setStats]=useState(null),[history,setHistory]=useState([]),[devices,setDevices]=useState([]);
  const [policy,setPolicy]=useState('direct'),[audioInput,setAudioInput]=useState(''),[videoInput,setVideoInput]=useState('');
  const client=useRef(null),local=useRef(null),remote=useRef(null),current=useRef(null);
  function attach(){const tracks=current.current?.getTracks();if(local.current)local.current.srcObject=tracks?.local||null;if(remote.current)remote.current.srcObject=tracks?.remote||null;}
  async function run(operation){setBusy(true);setError('');try{await operation();}catch(e){setError(e.message||'Operation failed');}finally{setBusy(false);}}
  useEffect(()=>()=>{client.current?.dispose();},[]);
  async function connect(){
    const deviceKey='calling-lab-device-'+user;
    let deviceId=sessionStorage.getItem(deviceKey);if(!deviceId){deviceId=crypto.randomUUID();sessionStorage.setItem(deviceKey,deviceId);}
    const sdk=createCallingClient({apiUrl:location.origin,signalingUrl:location.origin,directOnly:policy==='direct',iceTransportPolicy:policy==='relay'?'relay':'all',
      getAccessToken:async()=>{
        const response=await fetch('/demo-api/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId:user,deviceId})});
        const result=await response.json();if(!response.ok)throw new Error(result.error?.message||'Demo token request failed');return result.data;
      }});
    client.current=sdk;
    sdk.on('connectionChanged',value=>setConnected(value.connected));
    sdk.on('incomingCall',value=>{setIncoming(value.call);setCall(value.call);current.current=value.call;setState(value.call.getState());});
    sdk.on('stateChanged',value=>{
      const handle=sdk.getCalls().find(item=>item.id===value.callId);
      if(handle&&(!current.current||current.current.id===value.callId||handle.getState().state==='RINGING')){
        current.current=handle;setCall(handle);setState(value.state);
        if(value.state.state!=='RINGING')setIncoming(null);
        attach();
      }
    });
    sdk.on('trackAdded',attach);sdk.on('trackRemoved',attach);
    sdk.on('qualityChanged',value=>{if(value.origin==='local')setStats(value.stats);});
    sdk.on('mediaChanged',value=>{if(value.microphoneEnabled!==undefined)setMicrophone(value.microphoneEnabled);if(value.cameraEnabled!==undefined)setCamera(value.cameraEnabled);if(value.screenSharing!==undefined)setScreen(value.screenSharing);});
    sdk.on('error',value=>setError(value.error.message));
    sdk.on('ended',()=>{setIncoming(null);setStats(null);attach();sdk.getHistory().then(value=>setHistory(value.calls)).catch(()=>{});});
    try{await sdk.connect();setHistory((await sdk.getHistory()).calls);setDevices(await navigator.mediaDevices.enumerateDevices());}
    catch(e){await sdk.dispose();client.current=null;throw e;}
  }
  async function start(kind){
    const handle=await client.current.startCall({peerIds:[user==='alice'?'bob':'alice'],kind,mode:'online'},{audioDeviceId:audioInput||undefined,videoDeviceId:videoInput||undefined});
    current.current=handle;setCall(handle);setState(handle.getState());setMicrophone(true);setCamera(kind==='video');attach();
    setDevices(await navigator.mediaDevices.enumerateDevices());
  }
  async function accept(){const handle=await incoming.accept({audioDeviceId:audioInput||undefined,videoDeviceId:videoInput||undefined});current.current=handle;setCall(handle);setState(handle.getState());setIncoming(null);attach();}
  async function exportReport(){
    const report=await call.getDiagnostics();const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download='calling-report-'+call.id+'.json';link.click();URL.revokeObjectURL(url);
  }
  const active=state&&!['ENDED','REJECTED','CANCELED','MISSED','FAILED'].includes(state.state);
  const joined=active&&state.state!=='RINGING';
  return <div className="shell">
    <header><div className="brand"><span className="brand-icon">◉</span><div><strong>calling lab</strong><small>DEVELOPER DEMO</small></div></div><span className="header-tag">Independent 1:1 calling</span></header>
    <main>
      <div className="heading"><div><div className="eyebrow"><span/> LOCAL CALLING LAB</div><h1>A little closer.</h1><p>Open Alice and Bob in separate tabs, connect both, then call.</p></div><div className="phase">C2 <span>DEVICE ACCEPTANCE PENDING</span></div></div>
      <div className="call-layout">
        <section className="preview-card">
          <div className="card-title"><div><span className="step">01</span><h2>{state?.kind==='audio'?'Audio call':'Video call'}</h2></div><span data-testid="call-state" className="private">{state?.state||'READY'}</span></div>
          <div className="remote-frame"><video data-testid="remote-video" ref={remote} autoPlay playsInline aria-label="Remote participant"/>{!joined&&<div className="video-placeholder"><div className="camera-icon">◉</div><strong>{incoming?'Incoming '+incoming.getState().kind+' call':active?'Waiting for an answer':'Your next conversation starts here'}</strong><p>{incoming?'Choose whether to answer.':'Camera and microphone start only when you call or accept.'}</p></div>}<video data-testid="local-video" ref={local} autoPlay muted playsInline className="local-inset" aria-label="Your camera"/></div>
          {incoming&&<div className="call-buttons"><button data-testid="accept" className="primary" disabled={busy} onClick={()=>run(accept)}>Accept</button><button data-testid="reject" className="danger" disabled={busy} onClick={()=>run(()=>incoming.reject())}>Reject</button></div>}
          {!active&&<div className="call-buttons"><button data-testid="video-call" className="primary" disabled={!connected||busy} onClick={()=>run(()=>start('video'))}>Video call {user==='alice'?'Bob':'Alice'}</button><button data-testid="audio-call" className="secondary" disabled={!connected||busy} onClick={()=>run(()=>start('audio'))}>Audio call</button></div>}
          {active&&!incoming&&<div className="call-buttons"><button data-testid="end-call" className="danger" disabled={busy} onClick={()=>run(()=>state.state==='RINGING'?call.cancel():call.end())}>{state.state==='RINGING'?'Cancel':'End call'}</button></div>}
          {joined&&<div className="call-buttons controls">
            <button data-testid="microphone" className="secondary" onClick={()=>run(()=>call.setMicrophoneEnabled(!microphone))}>{microphone?'Mute microphone':'Unmute microphone'}</button>
            {state.kind==='video'&&<button data-testid="camera" className="secondary" onClick={()=>run(()=>call.setCameraEnabled(!camera))}>{camera?'Turn camera off':'Turn camera on'}</button>}
            {state.kind==='video'&&client.current?.getCapabilities().screenShare&&<button className="secondary" onClick={()=>run(()=>screen?call.stopScreenShare():call.startScreenShare())}>{screen?'Stop sharing':'Share screen'}</button>}
            <button className="secondary" onClick={()=>run(()=>remote.current.play())}>Play remote audio</button>
            <button data-testid="restart-ice" className="secondary" onClick={()=>run(()=>call.restartIce())}>Reconnect media</button>
          </div>}
          {error&&<p className="error" role="alert" data-testid="error">{error}</p>}
          {call&&<div className="call-buttons"><button data-testid="call-report" className="secondary" onClick={()=>run(exportReport)}>Export call report</button></div>}
        </section>
        <aside>
          <section className="side-card"><div className="card-title"><div><span className="step">02</span><h2>Your session</h2></div></div>
            <label className="field">Demo identity<select data-testid="identity" value={user} disabled={connected||busy} onChange={event=>setUser(event.target.value)}><option value="alice">Alice</option><option value="bob">Bob</option></select></label>
            <label className="field">Connection route<select data-testid="route" value={policy} disabled={connected||busy} onChange={event=>setPolicy(event.target.value)}><option value="direct">Local direct test (no TURN)</option><option value="all">Direct with TURN fallback</option><option value="relay">Force TURN relay</option></select></label>
            <div className="status-row"><span className={'status-icon '+(connected?'online':'checking')}>{connected?'✓':'○'}</span><div><strong data-testid="connection">{connected?'Connected as '+user:'Not connected'}</strong><p>Development users only</p></div></div>
            <button data-testid="connect" className="outline" disabled={connected||busy} onClick={()=>run(connect)}>{busy?'Working…':'Connect'}</button>
            <a className="peer-link" href={'/?user='+(user==='alice'?'bob':'alice')} target="_blank" rel="noopener noreferrer">Open {user==='alice'?'Bob':'Alice'} in another tab ↗</a>
          </section>
          <section className="side-card"><div className="card-title"><div><span className="step">03</span><h2>Devices</h2></div></div>
            <label className="field">Microphone<select value={audioInput} onChange={event=>{setAudioInput(event.target.value);if(joined)run(()=>call.setAudioInput(event.target.value));}}><option value="">System default</option>{devices.filter(device=>device.kind==='audioinput').map((device,index)=><option key={device.deviceId||index} value={device.deviceId}>{device.label||'Microphone '+(index+1)}</option>)}</select></label>
            <label className="field">Camera<select value={videoInput} onChange={event=>{setVideoInput(event.target.value);if(joined&&state.kind==='video')run(()=>call.switchCamera(event.target.value));}}><option value="">System default</option>{devices.filter(device=>device.kind==='videoinput').map((device,index)=><option key={device.deviceId||index} value={device.deviceId}>{device.label||'Camera '+(index+1)}</option>)}</select></label>
            {client.current?.getCapabilities().audioOutput&&<label className="field">Audio output<select defaultValue="" onChange={event=>{if(joined)run(()=>call.setAudioOutput(event.target.value,remote.current));}}><option value="">System default</option>{devices.filter(device=>device.kind==='audiooutput').map((device,index)=><option key={device.deviceId||index} value={device.deviceId}>{device.label||'Speaker '+(index+1)}</option>)}</select></label>}
          </section>
          <section className="side-card" data-testid="stats" data-bytes-received={stats?.bytesReceived||0} data-route={stats?.connectionType||'unknown'}><div className="card-title"><div><span className="step">04</span><h2>Network quality</h2></div></div><div className="quality-grid"><span>Path<strong>{stats?.connectionType||'Waiting'}</strong></span><span>Round trip<strong>{Math.round(stats?.rttMs||0)} ms</strong></span><span>Packet loss<strong>{((stats?.packetLoss||0)*100).toFixed(1)}%</strong></span><span>Received<strong>{Math.round((stats?.receiveBitrate||0)/1000)} kbps</strong></span></div></section>
        </aside>
      </div>
      <section className="side-card history"><div className="card-title"><div><h2>Recent calls</h2></div></div>{history.length?<ul>{history.slice(0,10).map(item=><li key={item.id}><span>{item.kind} · {item.initiatorId}</span><span>{item.state}</span></li>)}</ul>:<p className="muted">Your call history appears after you connect.</p>}</section>
      <div className="notice"><span>ⓘ</span><p><strong>Development scope</strong><br/>This demo supports online 1:1 calls. The local direct route tests this computer only. A relay result here does not establish separate-network or physical-phone compatibility.</p></div>
    </main><footer><span>CALLING LAB / DEVELOPMENT ONLY</span><span>Foreground calling · no recording</span></footer>
  </div>;
}
