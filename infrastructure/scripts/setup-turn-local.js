const fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {spawnSync}=require('node:child_process');
if(process.env.NODE_ENV==='production')throw new Error('Loopback TURN lab is disabled in production');
const root=path.resolve(__dirname,'../..'),folder=path.join(root,'.local-secrets');fs.mkdirSync(folder,{recursive:true});
const secretFile=path.join(folder,'turn.key');if(!fs.existsSync(secretFile))fs.writeFileSync(secretFile,randomBytes(48).toString('base64url'),{mode:0o600,flag:'wx'});
const secret=fs.readFileSync(secretFile,'utf8').trim();
const config=path.join(folder,'turn-lab.conf');
fs.writeFileSync(config,`# Loopback-only laboratory profile. Never expose publicly.\nlistening-port=3478\nlistening-ip=0.0.0.0\nrelay-ip=127.0.0.1\nexternal-ip=127.0.0.1\nmin-port=49160\nmax-port=49180\nrealm=calling-local\nfingerprint\nuse-auth-secret\nstatic-auth-secret=${secret}\nstale-nonce=600\ntotal-quota=24\nuser-quota=4\nmax-bps=512000\nno-multicast-peers\nno-tls\nno-dtls\nno-cli\ncli-password=${secret}\nallow-loopback-peers\nallowed-peer-ip=127.0.0.1\nlog-file=stdout\nsimple-log\n`,{mode:0o600});
const container='iaoc-c2-turn';
const exists=spawnSync('docker',['ps','-a','--filter','name=^/'+container+'$','--format','{{.Names}}'],{encoding:'utf8'});
if(exists.status!==0)throw new Error('Docker must be running for the optional local TURN lab');
const result=exists.stdout.trim()?spawnSync('docker',['restart',container],{stdio:'inherit'}):spawnSync('docker',['run','--detach','--name',container,'--publish','127.0.0.1:3478:3478/udp','--publish','127.0.0.1:3478:3478/tcp','--publish','127.0.0.1:49160-49180:49160-49180/udp','--mount',`type=bind,source=${config},target=/etc/coturn/turnserver.conf,readonly`,'coturn/coturn:4.7.0','-c','/etc/coturn/turnserver.conf'],{stdio:'inherit'});
if(result.status!==0)throw new Error('TURN lab container failed');
const envFile=path.join(root,'.env');let env=fs.existsSync(envFile)?fs.readFileSync(envFile,'utf8'):'';
for(const [key,value]of Object.entries({TURN_SHARED_SECRET_PATH:'.local-secrets/turn.key',TURN_URLS:'turn:127.0.0.1:3478?transport=udp,turn:127.0.0.1:3478?transport=tcp'})){
  const line=new RegExp('^'+key+'\\s*=([^\\r\\n]*)','m'),match=env.match(line);
  if(!match)env+=(env.endsWith('\n')?'':'\n')+key+'='+value+'\n';else if(!match[1].trim())env=env.replace(line,key+'='+value);
}
fs.writeFileSync(envFile,env);
console.log('Loopback-only Coturn lab configured. Restart the API to load TURN settings. No separate-network relay result is implied.');
