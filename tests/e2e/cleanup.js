require('../../server/config/load-env');
const fs=require('node:fs'),path=require('node:path');
const {Pool}=require('pg');const {createClient}=require('redis');
module.exports=async()=>{
  const folder=path.resolve('.verification'),stateFile=path.join(folder,'c2-fixture.json');
  if(!fs.existsSync(stateFile))return;
  const state=JSON.parse(fs.readFileSync(stateFile,'utf8'));
  if(!/^[0-9a-f-]{36}$/.test(state.tenantId)||state.namespace!=='calling-c2-e2e-'+state.tenantId)throw new Error('Invalid fixture cleanup identity');
  const db=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL});
  try{
    for(const table of ['calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','applications','tenants'])await db.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[state.tenantId]);
  }finally{await db.end();}
  const redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});
  try{await redis.connect();const keys=await redis.keys(state.namespace+':*');if(keys.length)await redis.del(keys);}finally{if(redis.isOpen)await redis.quit();}
  const host=path.resolve(state.host);if(host.startsWith(folder+path.sep)&&fs.existsSync(host))fs.unlinkSync(host);
  if(fs.existsSync(stateFile))fs.unlinkSync(stateFile);
};
