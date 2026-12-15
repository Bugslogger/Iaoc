require('../../server/config/load-env');
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {Pool}=require('pg');
const {issueKey}=require('../../server/services/api-key.service');
const {createClient}=require('redis');
const {createApp}=require('../../server/app');
const {createRuntime,runtimeConfig}=require('../../server/config/runtime');
const {attachSignaling}=require('../../server/websocket');
const {startControlWorker}=require('../../server/workers/control.worker');
async function main(){
  if(!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL)throw new Error('Browser tests require dedicated PostgreSQL and Redis URLs');
  const db=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL});
  const tenantId=randomUUID(),applicationId=randomUUID();
  await db.query("INSERT INTO tenants(id,status,policy) VALUES($1,'active',$2)",[tenantId,{demo:true,allowedPairs:[['alice','bob']]}]);
  await db.query('INSERT INTO applications(id,tenant_id,credential_hash) VALUES($1,$2,$3)',[applicationId,tenantId,'e2e-only']);
  const credential=await issueKey(db,{tenantId,applicationId,expiresAt:new Date(Date.now()+3600000)});
  const folder=path.resolve('.verification');fs.mkdirSync(folder,{recursive:true});
  const host=path.join(folder,'e2e-host-'+tenantId+'.json');fs.writeFileSync(host,JSON.stringify({key:credential.key,apiUrl:'http://127.0.0.1:5110'}),{mode:0o600});
  const namespace='calling-c2-e2e-'+tenantId;
  fs.writeFileSync(path.join(folder,'c2-fixture.json'),JSON.stringify({tenantId,namespace,host}));
  Object.assign(process.env,{NODE_ENV:'development',CALLING_API_URL:'http://127.0.0.1:5110',DEMO_WEB_PORT:'5174',DEMO_BACKEND_URL:'http://127.0.0.1:5112',DEMO_HOST_CONFIG_PATH:host});
  const redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});await redis.connect();
  const config=runtimeConfig();
  if(process.env.CALLING_TEST_TURN_TRANSPORT)config.turnUrls=config.turnUrls.filter(url=>url.includes('transport='+process.env.CALLING_TEST_TURN_TRANSPORT));
  const runtime=createRuntime(db,redis,{...config,namespace,origins:['http://127.0.0.1:5174']});
  const api=http.createServer(createApp(db,runtime)),io=attachSignaling(api,runtime),worker=startControlWorker(db,runtime);
  await new Promise(resolve=>api.listen(5110,'127.0.0.1',resolve));
  const {createDemoApp}=require('../../examples/demo-backend');
  const demo=createDemoApp({apiUrl:'http://127.0.0.1:5110',key:credential.key,ttlSeconds:30});
  const demoServer=await new Promise(resolve=>{const server=demo.listen(5112,'127.0.0.1',()=>resolve(server));});
  const {createServer}=await import('vite');
  const web=await createServer({configFile:path.resolve('examples/demo-web/vite.config.js'),root:path.resolve('examples/demo-web')});await web.listen();
  let stopping=false;
  async function stop(code=0){
    if(stopping)return;stopping=true;await worker.stop();await web.close();await new Promise(resolve=>io.close(resolve));await new Promise(resolve=>demoServer.close(resolve));
    try{await redis.quit();}catch{/* Redis presence expires automatically. */}
    for(const table of ['calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','applications','tenants'])await db.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[tenantId]);
    fs.unlinkSync(host);await db.end();process.exit(code);
  }
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop());
  console.log('Isolated C2 browser fixture ready at http://127.0.0.1:5174');
}
main().catch(()=>{console.error('Browser fixture setup failed; check test DB/Redis and local signing-key configuration');process.exitCode=1;});
