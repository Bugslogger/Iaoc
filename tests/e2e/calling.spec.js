const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');
async function connect(page,user,route='direct'){
  await page.goto('/?user='+user);await page.getByTestId('route').selectOption(route);
  await page.getByTestId('connect').click();await expect(page.getByTestId('connection')).toHaveText('Connected as '+user);
  await expect(page.getByTestId('connect')).toHaveText('Connect');
}
async function pair(browser,route='direct'){
  const a=await browser.newContext({permissions:['camera','microphone']}),b=await browser.newContext({permissions:['camera','microphone']});
  const alice=await a.newPage(),bob=await b.newPage();await connect(alice,'alice',route);await connect(bob,'bob',route);
  return {alice,bob,close:async()=>{await a.close();await b.close();},a,b};
}
test('two independent browser clients call, receive real RTP, mute, toggle camera, restart ICE and end',async({browser})=>{
  const p=await pair(browser);
  try{
    await p.alice.getByTestId('video-call').click();await expect(p.bob.getByTestId('accept')).toBeVisible();await p.bob.getByTestId('accept').click();
    await expect(p.alice.getByTestId('call-state')).toHaveText('ACTIVE');await expect(p.bob.getByTestId('call-state')).toHaveText('ACTIVE');
    for(const page of [p.alice,p.bob]){
      await expect.poll(()=>page.getByTestId('stats').getAttribute('data-bytes-received')).not.toBe('0');
      await expect.poll(()=>page.getByTestId('remote-video').evaluate(video=>video.videoWidth)).toBeGreaterThan(0);
    }
    await p.alice.getByTestId('microphone').click();await expect(p.alice.getByTestId('microphone')).toHaveText('Unmute microphone');
    await p.alice.getByTestId('camera').click();await expect(p.alice.getByTestId('camera')).toHaveText('Turn camera on');
    await p.alice.getByTestId('camera').click();await p.alice.getByTestId('microphone').click();
    await p.alice.getByTestId('restart-ice').click();await expect(p.alice.getByTestId('call-state')).toHaveText('ACTIVE');
    await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('ENDED');
    await expect.poll(()=>p.alice.getByTestId('local-video').evaluate(video=>video.srcObject===null)).toBe(true);
    const downloading=p.alice.waitForEvent('download');await p.alice.getByTestId('call-report').click();const download=await downloading;
    const report=JSON.parse(await fs.readFile(await download.path(),'utf8'));
    expect(report.call.state).toBe('ENDED');expect(report.statistics.bytesReceived).toBeGreaterThan(0);expect(report.capturePresent).toBe(false);
    expect(JSON.stringify(report)).not.toMatch(/"(?:address|accessToken|sdp|tenantId|userId|deviceId)"/);
  }finally{await p.close();}
});
test('audio call rejects and outgoing cancellation reaches the other client',async({browser})=>{
  const p=await pair(browser);
  try{
    await p.alice.getByTestId('audio-call').click();await p.bob.getByTestId('reject').click();await expect(p.alice.getByTestId('call-state')).toHaveText('REJECTED');
    await p.alice.getByTestId('audio-call').click();await expect(p.bob.getByTestId('accept')).toBeVisible();await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('CANCELED');
  }finally{await p.close();}
});
test('media survives signaling loss and resumes with a new socket epoch',async({browser})=>{
  const p=await pair(browser);
  try{
    await p.alice.getByTestId('audio-call').click();await p.bob.getByTestId('accept').click();await expect(p.alice.getByTestId('call-state')).toHaveText('ACTIVE');
    await p.a.setOffline(true);await expect(p.alice.getByTestId('connection')).toHaveText('Not connected');await p.a.setOffline(false);
    await expect(p.alice.getByTestId('connection')).toHaveText('Connected as alice');await expect(p.alice.getByTestId('call-state')).toHaveText('ACTIVE');
    await expect.poll(()=>p.bob.getByTestId('stats').getAttribute('data-bytes-received')).not.toBe('0');
    await p.bob.getByTestId('end-call').click();await expect(p.alice.getByTestId('call-state')).toHaveText('ENDED');
  }finally{await p.close();}
});
test('relay-only call selects TURN candidates and carries RTP',async({browser})=>{
  test.skip(!process.env.CALLING_TEST_TURN,'Run the Coturn lab setup and set CALLING_TEST_TURN=1; this is still a same-host test.');
  const p=await pair(browser,'relay');
  try{
    await p.alice.getByTestId('video-call').click();await p.bob.getByTestId('accept').click();
    for(const page of [p.alice,p.bob]){await expect(page.getByTestId('call-state')).toHaveText('ACTIVE');await expect(page.getByTestId('stats')).toHaveAttribute('data-route','relay');await expect.poll(()=>page.getByTestId('stats').getAttribute('data-bytes-received')).not.toBe('0');}
    await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('ENDED');
  }finally{await p.close();}
});
test('short-lived tokens refresh while an audio call keeps receiving RTP',async({browser})=>{
  const p=await pair(browser);let refreshed=0;
  p.alice.on('response',response=>{if(response.url().endsWith('/demo-api/session')&&response.status()===201)refreshed++;});
  try{
    await p.alice.getByTestId('audio-call').click();await p.bob.getByTestId('accept').click();await expect(p.alice.getByTestId('call-state')).toHaveText('ACTIVE');
    await expect.poll(()=>refreshed,{timeout:35000}).toBeGreaterThan(0);
    await expect(p.alice.getByTestId('call-state')).toHaveText('ACTIVE');await expect(p.bob.getByTestId('call-state')).toHaveText('ACTIVE');
    await expect.poll(()=>p.alice.getByTestId('stats').getAttribute('data-bytes-received')).not.toBe('0');
    await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('ENDED');
  }finally{await p.close();}
});
test('permission denial reports an error without creating an outgoing call',async({playwright})=>{
  const browser=await playwright.chromium.launch({args:['--use-fake-device-for-media-stream']});
  try{
    const context=await browser.newContext();
    const cdp=await browser.newBrowserCDPSession();const {browserContextIds}=await cdp.send('Target.getBrowserContexts');
    for(const name of ['camera','microphone'])await cdp.send('Browser.setPermission',{permission:{name},setting:'denied',origin:'http://127.0.0.1:5174',browserContextId:browserContextIds[0]});
    const page=await context.newPage();await connect(page,'alice');
    expect(await page.evaluate(async()=>(await navigator.permissions.query({name:'camera'})).state)).toBe('denied');
    let creates=0;
    page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/v1/calls')creates++;});
    await page.getByTestId('video-call').click();await expect(page.getByTestId('error')).toContainText('permission was denied');
    expect(creates).toBe(0);await expect(page.getByTestId('call-state')).not.toHaveText(/^(RINGING|CONNECTING|ACTIVE|RECONNECTING)$/);await context.close();
  }finally{await browser.close();}
});
