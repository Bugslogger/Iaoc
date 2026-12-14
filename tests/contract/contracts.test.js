const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
test('public request contracts are generated from runtime schemas without drift',()=> {
  const root=path.resolve(__dirname,'../..');
  const names=['openapi','asyncapi'];
  const before=names.map(name=>fs.readFileSync(path.join(root,'docs',name+'.yaml'),'utf8'));
  execFileSync(process.execPath,['server/script/build-contracts.js','--check'],{cwd:root});
  names.forEach((name,index)=>assert.equal(fs.readFileSync(path.join(root,'docs',name+'.yaml'),'utf8'),before[index]));
  const openapi=JSON.parse(before[0]),asyncapi=JSON.parse(before[1]);
  assert.equal(openapi.openapi,'3.1.0');assert.equal(asyncapi.asyncapi,'3.0.0');
  for(const endpoint of ['/api/v1/tokens','/api/v1/calls','/api/v1/calls/{id}/actions','/health/ready'])assert.ok(openapi.paths[endpoint]);
});
