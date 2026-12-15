const fs=require('node:fs'),path=require('node:path');
try{process.loadEnvFile(path.resolve(__dirname,'../../.env'));}catch(error){if(error.code!=='ENOENT')throw error;}
const express=require('express');
const {z}=require('zod');
if(process.env.NODE_ENV==='production')throw new Error('The unauthenticated synthetic demo identity provider is disabled in production');
function createDemoApp({apiUrl:api,key,ttlSeconds=300}={}){
const app=express();app.disable('x-powered-by');
app.use((req,res,next)=>{
  res.set('cache-control','no-store');
  const origin=req.get('origin');
  if(origin&&!['http://127.0.0.1:5173','http://localhost:5173','http://127.0.0.1:5174'].includes(origin))return res.status(403).json({error:{code:'ORIGIN_FORBIDDEN',message:'Demo origin denied'}});
  if(origin){res.set('access-control-allow-origin',origin);res.vary('Origin');res.set('access-control-allow-headers','content-type');res.set('access-control-allow-methods','POST,OPTIONS');}
  if(req.method==='OPTIONS')return res.sendStatus(204);next();
});
app.use(express.json({limit:'2kb'}));
app.post('/session',async(req,res)=>{
  const parsed=z.object({userId:z.enum(['alice','bob']),deviceId:z.uuid(),platform:z.enum(['web','android','ios']).default('web')}).strict().safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:{code:'INVALID_REQUEST',message:'Choose an isolated demo user and device'}});
  try{
    const response=await fetch(api+'/api/v1/tokens',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
      body:JSON.stringify({...parsed.data,scopes:['calls:read','calls:write','devices:write','signaling:write','ice:read'],ttlSeconds}),signal:AbortSignal.timeout(5000)});
    const result=await response.json();res.status(response.status).json(result);
  }catch{res.status(503).json({error:{code:'UNAVAILABLE',message:'Calling API unavailable'}});}
});
app.use((error,req,res,next)=>{if(res.headersSent)return next(error);res.status(400).json({error:{code:'INVALID_REQUEST',message:'Invalid demo request'}});});
return app;
}
if(require.main===module){
  const host=JSON.parse(fs.readFileSync(process.env.DEMO_HOST_CONFIG_PATH||path.resolve(__dirname,'../../.local-secrets/demo-host.json'),'utf8'));
  const app=createDemoApp({apiUrl:process.env.CALLING_API_URL||host.apiUrl,key:host.key});
  const server=app.listen(Number(process.env.DEMO_BACKEND_PORT||5102),'127.0.0.1',()=>console.log('Synthetic demo identity provider listening on loopback port '+server.address().port));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close());
}
module.exports={createDemoApp};
