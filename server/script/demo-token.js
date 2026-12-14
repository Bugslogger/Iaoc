require('../config/load-env');
const fs=require('node:fs');
const path=require('node:path');
const { randomUUID }=require('node:crypto');
const { Pool }=require('pg');
const { transaction }=require('../models/database');
const { createTokenService }=require('../services/token.service');
const { runtimeConfig }=require('../config/runtime');
const { scopes }=require('../validators/control');
async function main() {
  if(process.env.NODE_ENV==='production')throw new Error('Demo token issuer is disabled in production');
  const userId=process.argv[2]||'alice';
  if(!['alice','bob'].includes(userId))throw new Error('Demo users are alice and bob');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  const location=path.resolve(__dirname,'../../.local-secrets/demo-identity.json');
  try {
    let identity;
    if(fs.existsSync(location))identity=JSON.parse(fs.readFileSync(location,'utf8'));
    else {
      identity={tenantId:randomUUID(),applicationId:randomUUID()};
      await transaction(pool,async db=> {
        await db.query("INSERT INTO tenants (id,status,policy) VALUES ($1,'active',$2)",[identity.tenantId,{demo:true,allowedPairs:[['alice','bob']]}]);
        await db.query('INSERT INTO applications (id,tenant_id,credential_hash) VALUES ($1,$2,$3)',[identity.applicationId,identity.tenantId,'demo-cli-only']);
      });
      fs.mkdirSync(path.dirname(location),{recursive:true});fs.writeFileSync(location,JSON.stringify(identity),{flag:'wx',mode:0o600});
    }
    const row=await pool.query("SELECT policy FROM tenants WHERE id=$1 AND status='active'",[identity.tenantId]);
    if(row.rows[0]?.policy?.demo!==true)throw new Error('Demo identity is not an isolated development tenant');
    const deviceId=randomUUID();
    const data=await createTokenService(pool,runtimeConfig()).issue(identity,{userId,deviceId,platform:'web',scopes,ttlSeconds:300});
    // Explicit operator invocation displays a short-lived development token once.
    console.log(JSON.stringify({userId,deviceId,...data},null,2));
  } finally { await pool.end(); }
}
main().catch(error=> {console.error(error.message);process.exitCode=1;});
