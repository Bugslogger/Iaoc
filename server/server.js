require('./config/load-env');
const http=require('node:http');
const { Pool }=require('pg');
const { createClient }=require('redis');
const { createApp }=require('./app');
const { createRuntime,runtimeConfig }=require('./config/runtime');
const { attachSignaling }=require('./websocket');
const { startControlWorker }=require('./workers/control.worker');

async function main() {
  if (!process.env.DATABASE_URL || !process.env.REDIS_URL) throw new Error('DATABASE_URL and REDIS_URL are required');
  const port=Number(process.env.PORT||5100);
  if (!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid PORT');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
  const redis=createClient({url:process.env.REDIS_URL,socket:{connectTimeout:5000,reconnectStrategy:retries=>retries<5?500:false}});
  redis.on('error',()=>{});
  let lease,io,server,worker,renew,closing=false;
  async function shutdown(code=0) {
    if (closing) return;
    closing=true;clearInterval(renew);
    await worker?.stop();
    if (io) await new Promise(resolve=>io.close(resolve));
    else if(server?.listening) await new Promise(resolve=>server.close(resolve));
    if (redis.isReady) await lease?.release().catch(()=>{});
    if (redis.isOpen) redis.destroy();
    await pool.end();process.exitCode=code;
  }
  try {
    const config=runtimeConfig();
    const runtime=createRuntime(pool,redis,config);
    await redis.connect();
    const schema=await pool.query("SELECT name FROM calling_schema_migrations WHERE name='003_control_plane.sql'");
    if (!schema.rowCount) throw new Error('Run npm run migrate before starting the C1 server');
    lease=await runtime.redis.acquireLease();
    await runtime.calls.recover();await runtime.calls.expire();
    server=http.createServer(createApp(pool,runtime));io=attachSignaling(server,runtime);
    worker=startControlWorker(pool,runtime);
    renew=setInterval(()=>lease.renew().catch(()=>shutdown(1)),5000);renew.unref();
    await new Promise((resolve,reject)=> {server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
    console.log(`Calling control plane listening on loopback port ${port}`);
    for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>shutdown());
  } catch(error) { console.error(error.code==='EADDRINUSE'?'Calling API port is already in use':'Control plane startup failed; check database migrations, Redis and secret-file configuration');await shutdown(1); }
}
main().catch(()=>{console.error('Calling control plane configuration is incomplete');process.exitCode=1;});
