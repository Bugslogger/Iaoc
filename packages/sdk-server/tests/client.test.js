const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createCallingServerClient}=require('..');
test('server client exchanges identity using the server credential',async()=>{
  let captured;const client=createCallingServerClient({apiUrl:'https://calling.example',apiKey:'key',fetch:async(url,options)=>{captured={url,options};return {ok:true,json:async()=>({data:{accessToken:'issued'}})};}});
  assert.equal((await client.issueToken({userId:'user',deviceId:'device',platform:'web',scopes:['calls:read']})).accessToken,'issued');
  assert.equal(captured.url,'https://calling.example/api/v1/tokens');assert.equal(captured.options.headers.authorization,'Bearer key');
});
test('server client rejects insecure remote endpoints and propagates API errors',async()=>{
  assert.throws(()=>createCallingServerClient({apiUrl:'http://remote.example',apiKey:'key'}));
  const client=createCallingServerClient({apiUrl:'http://localhost:5100',apiKey:'key',fetch:async()=>({ok:false,status:403,json:async()=>({error:{code:'FORBIDDEN',message:'Denied'}})})});
  await assert.rejects(client.revokeDevice({userId:'u',deviceId:'d'}),error=>error.code==='FORBIDDEN'&&error.status===403);
});
