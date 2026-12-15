const fs=require('node:fs'),path=require('node:path');const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),output=path.join(root,'.verification/mobile');fs.mkdirSync(output,{recursive:true});
const requested=process.argv[2]||'all';
if(!['all','android','ios'].includes(requested))throw new Error('Choose android, ios or all');
for(const platform of requested==='all'?['android','ios']:[requested]){
  const result=spawnSync(process.execPath,[path.join(root,'node_modules/react-native/cli.js'),'bundle','--platform',platform,'--entry-file','index.js','--dev','false','--max-workers','2','--bundle-output',path.join(output,platform+'.jsbundle'),'--assets-dest',path.join(output,platform+'-assets')],{cwd:path.join(root,'examples/demo-mobile'),stdio:'inherit'});
  if(result.status!==0){process.exitCode=result.status??1;break;}
}
