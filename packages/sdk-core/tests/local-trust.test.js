const {test}=require('node:test');
const assert=require('node:assert/strict');
const {authorizeLocalPeer}=require('..');
test('local trust requires an unexpired, verified, unblocked identity',async()=>{
  const record={peerId:'peer',verified:true,blocked:false,fingerprint:Array(32).fill('aa').join(':'),expiresAt:'2030-01-01T00:00:00Z'};
  const check=value=>authorizeLocalPeer({peerId:'peer',trustStore:{getPeer:async()=>value},now:Date.parse('2029-01-01')});
  assert.equal((await check(record)).fingerprint,record.fingerprint.toUpperCase());
  for(const invalid of [null,{...record,blocked:true},{...record,verified:false},{...record,expiresAt:'2020-01-01'}, {...record,fingerprint:'bad'}, {...record,peerId:'other'}])await assert.rejects(check(invalid),error=>error.code==='LOCAL_TRUST_REQUIRED');
});
