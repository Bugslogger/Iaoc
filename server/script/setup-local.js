const fs=require('node:fs');
const path=require('node:path');
const { randomBytes }=require('node:crypto');
if(process.env.NODE_ENV==='production') throw new Error('Local setup is disabled in production');
const root=path.resolve(__dirname,'../..');
const folder=path.join(root,'.local-secrets');
fs.mkdirSync(folder,{recursive:true});
for(const filename of ['token-signing.key','operator.key']) {
  const target=path.join(folder,filename);
  if(!fs.existsSync(target))fs.writeFileSync(target,randomBytes(48).toString('base64url'),{flag:'wx',mode:0o600});
}
const target=path.join(root,'.env');
let env=fs.existsSync(target)?fs.readFileSync(target,'utf8'):'';
const defaults={REDIS_URL:'redis://127.0.0.1:6381',TOKEN_SIGNING_KEY_PATH:'.local-secrets/token-signing.key',OPERATOR_SECRET_PATH:'.local-secrets/operator.key',ALLOWED_ORIGINS:'http://127.0.0.1:5173,http://localhost:5173'};
for(const [key,value] of Object.entries(defaults)) {
  const line=new RegExp('^'+key+'\\s*=([^\\r\\n]*)','m');
  const previous=env.match(line);
  if(!previous)env+=(env.endsWith('\n')?'':'\n')+key+'='+value+'\n';
  else if(!previous[1].trim())env=env.replace(line,key+'='+value);
}
fs.writeFileSync(target,env,{mode:0o600});
console.log('Local secret files and missing .env defaults prepared; existing non-empty values preserved.');
