const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chooseProvider}=require('..');
test('migration routing remains on legacy until enabled and ready',()=>{
  assert.equal(chooseProvider(),'legacy');
  assert.equal(chooseProvider({independentEnabled:true}),'legacy');
  assert.equal(chooseProvider({independentEnabled:true,independentReady:true}),'independent');
  assert.throws(()=>chooseProvider({legacyAvailable:false}),error=>error.code==='CALLING_UNAVAILABLE');
  assert.throws(()=>chooseProvider({independentEnabled:'true'}),TypeError);
});
