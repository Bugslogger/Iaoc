/** Select a calling provider for a new session. The host persists that choice for the call lifetime. */
function chooseProvider({independentEnabled=false,independentReady=false,legacyAvailable=true}={}) {
  if(typeof independentEnabled!=='boolean'||typeof independentReady!=='boolean'||typeof legacyAvailable!=='boolean')throw new TypeError('Provider flags must be boolean');
  if(independentEnabled&&independentReady)return 'independent';
  if(legacyAvailable)return 'legacy';
  throw Object.assign(new Error('No calling provider is available'),{code:'CALLING_UNAVAILABLE'});
}
module.exports={chooseProvider};
