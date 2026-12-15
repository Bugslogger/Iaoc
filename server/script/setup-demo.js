require('../config/load-env');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Pool}=require('pg');
const {transaction}=require('../models/database');
const {issueKey}=require('../services/api-key.service');
async function main(){
  if(process.env.NODE_ENV==='production')throw new Error('Demo setup is disabled in production');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  const folder=path.resolve(__dirname,'../../.local-secrets');fs.mkdirSync(folder,{recursive:true});
  const identityFile=path.join(folder,'demo-identity.json');
  try{
    const identity=fs.existsSync(identityFile)?JSON.parse(fs.readFileSync(identityFile,'utf8')):{tenantId:randomUUID(),applicationId:randomUUID()};
    await transaction(pool,async db=>{
      if(!fs.existsSync(identityFile)){
        await db.query("INSERT INTO tenants(id,status,policy) VALUES($1,'active',$2)",[identity.tenantId,{demo:true,allowedPairs:[['alice','bob']]}]);
        await db.query('INSERT INTO applications(id,tenant_id,credential_hash) VALUES($1,$2,$3)',[identity.applicationId,identity.tenantId,'demo-host-only']);
      }else{
        const tenant=await db.query('SELECT policy FROM tenants WHERE id=$1',[identity.tenantId]);
        if(!tenant.rows[0]?.policy?.demo)throw new Error('Identity is not an isolated demo tenant');
      }
    });
    if(!fs.existsSync(identityFile))fs.writeFileSync(identityFile,JSON.stringify(identity),{flag:'wx',mode:0o600});
    const hostFile=path.join(folder,'demo-host.json');
    if(!fs.existsSync(hostFile)){
      const credential=await issueKey(pool,{...identity,expiresAt:new Date(Date.now()+90*86400000)});
      fs.writeFileSync(hostFile,JSON.stringify({apiUrl:'http://127.0.0.1:5100',key:credential.key}),{flag:'wx',mode:0o600});
    }
    console.log('Isolated alice/bob demo host prepared; server credentials remain in ignored local storage.');
  }finally{await pool.end();}
}
main().catch(()=>{console.error('Demo setup failed; check database and existing demo tenant');process.exitCode=1;});
