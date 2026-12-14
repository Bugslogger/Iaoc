const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createTokenService}=require('../services/token.service');
const {spawnSync}=require('node:child_process');
test('missing or short signing keys cannot enable the token service',()=> {
  for(const signingKey of [undefined,Buffer.alloc(16),'plain-secret'])assert.throws(()=>createTokenService({}, {signingKey}));
});
test('development token issuer refuses production before database access',()=> {
  const child=spawnSync(process.execPath,['server/script/demo-token.js','alice'],{env:{...process.env,NODE_ENV:'production'},encoding:'utf8'});
  assert.equal(child.status,1);assert.match(child.stderr,/disabled in production/);
});
test('required integration runner fails instead of skipping without test services',()=> {
  const child=spawnSync(process.execPath,['server/tests/run-integration.js'],{env:{...process.env,CALLING_TEST_DATABASE_URL:'',CALLING_TEST_REDIS_URL:''},encoding:'utf8'});
  assert.equal(child.status,1);assert.match(child.stderr,/require CALLING_TEST_DATABASE_URL/);
});
