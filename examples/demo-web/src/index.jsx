import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style/index.css';

function App() {
  const [status, setStatus] = useState('checking');
  const [preview, setPreview] = useState('off');
  const [error, setError] = useState('');
  const video = useRef(null);
  const stream = useRef(null);
  const pending = useRef(false);
  const alive = useRef(true);

  async function checkServer() {
    setStatus('checking');
    try {
      const response = await fetch('/health/live', { signal: AbortSignal.timeout(5000), cache: 'no-store' });
      const body = await response.json();
      setStatus(response.ok && body?.data?.status === 'ok' ? 'online' : 'offline');
    } catch { setStatus('offline'); }
  }

  function stopPreview() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    if (alive.current) setPreview('off');
  }

  async function startPreview() {
    if (pending.current || stream.current) return;
    pending.current = true;
    setPreview('starting');
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires localhost or HTTPS in a supported browser.');
      const result = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (!alive.current) { result.getTracks().forEach((track) => track.stop()); return; }
      stream.current = result;
      video.current.srcObject = result;
      setPreview('on');
    } catch (err) {
      if (alive.current) { setError(err.name === 'NotAllowedError' ? 'Camera or microphone permission was denied. Update your browser permissions and try again.' : `Could not start preview: ${err.message}`); setPreview('off'); }
    } finally { pending.current = false; }
  }

  useEffect(() => {
    alive.current = true;
    checkServer();
    return () => { alive.current = false; stopPreview(); };
  }, []);

  return <div className="shell">
    <header><div className="brand"><span className="brand-icon">◉</span><div><strong>calling lab</strong><small>DEVELOPER PREVIEW</small></div></div><span className="header-tag">Independent calling system <span>↗</span></span></header>
    <main>
      <div className="heading"><div><div className="eyebrow"><span /> LOCAL TEST ENVIRONMENT</div><h1>Let’s check your setup.</h1><p>Test your connection and devices before calling is available.</p></div><div className="phase">C0 / C1 <span>IN PROGRESS</span></div></div>
      <div className="layout">
        <section className="preview-card" aria-label="Camera and microphone preview">
          <div className="card-title"><div><span className="step">01</span><h2>Device preview</h2></div><span className="private">◈ &nbsp; LOCAL ONLY</span></div>
          <div className="video-frame"><video ref={video} autoPlay muted playsInline aria-label="Local camera preview" className={preview === 'on' ? 'visible' : ''} />{preview !== 'on' && <div className="video-placeholder"><div className="camera-icon">◎</div><strong>Your preview will appear here</strong><p>Camera and microphone stay on this device.</p></div>}<div className="video-label"><span className={preview === 'on' ? 'dot green' : 'dot'} /> {preview === 'on' ? 'LIVE PREVIEW' : 'PREVIEW OFF'}</div></div>
          <div className="preview-actions"><div><strong>Camera & microphone</strong><p>Permission is requested only when you start.</p></div><button className={preview === 'on' ? 'secondary' : 'primary'} disabled={preview === 'starting'} onClick={preview === 'on' ? stopPreview : startPreview}>{preview === 'starting' ? 'Starting…' : preview === 'on' ? 'Stop preview' : 'Start preview'} <span>↗</span></button></div>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
        <aside><section className="side-card"><div className="card-title"><div><span className="step">02</span><h2>Connection</h2></div></div><div className="status-row"><span className={`status-icon ${status}`}>{status === 'online' ? '✓' : status === 'checking' ? '…' : '!'}</span><div><strong>Calling server</strong><p>{status === 'online' ? 'Liveness check passed' : status === 'checking' ? 'Checking connection…' : 'Server is not reachable'}</p></div></div><div className="divider" /><div className="address"><span>LOCAL ENDPOINT</span><code>127.0.0.1:5100</code></div><button className="outline" onClick={checkServer} disabled={status === 'checking'}>↻ &nbsp; Check again</button></section>
        <section className="side-card next"><div className="card-title"><div><span className="step">03</span><h2>Make a call</h2></div></div><div className="next-icon">↗</div><strong>Calling is coming next</strong><p>Signaling and media connections are still being built. This demo does not place calls yet.</p><button className="disabled" disabled>Start a call <span>→</span></button></section></aside>
      </div>
      <div className="notice"><span>ⓘ</span><p><strong>About this test</strong><br />The connection check only confirms the server responds. A preview tests your local devices; it doesn’t test a call or send media to another person.</p></div>
    </main><footer><span>CALLING LAB <i> / </i> DEVELOPMENT ONLY</span><span>Built for your independent calling system</span></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
