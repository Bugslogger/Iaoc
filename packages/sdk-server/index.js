class CallingApiError extends Error {
  constructor(message,{status,code,requestId,retryable}={}){super(message);this.name='CallingApiError';Object.assign(this,{status,code,requestId,retryable:!!retryable});}
}

/** Server-only client. The host authenticates its own users before issuing a token. */
function createCallingServerClient({apiUrl,apiKey,fetch:fetcher=globalThis.fetch}={}) {
  const url=new URL(apiUrl);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new TypeError('Invalid calling API URL');
  if(url.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new TypeError('HTTPS is required outside loopback');
  if(typeof apiKey!=='string'||!apiKey||typeof fetcher!=='function')throw new TypeError('API key and fetch are required');
  const base=url.toString().replace(/\/$/,'');
  async function post(path,body){
    const response=await fetcher(base+path,{method:'POST',headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},body:JSON.stringify(body)});
    let result;try{result=await response.json();}catch{throw new CallingApiError('Calling API returned invalid JSON',{status:response.status});}
    if(!response.ok)throw new CallingApiError(result.error?.message||'Calling API request failed',{status:response.status,...result.error});
    return result.data;
  }
  return Object.freeze({
    issueToken:({userId,deviceId,platform,scopes,ttlSeconds}={})=>post('/api/v1/tokens',{userId,deviceId,platform,scopes,...(ttlSeconds===undefined?{}:{ttlSeconds})}),
    revokeDevice:({userId,deviceId}={})=>post('/api/v1/devices/revoke',{userId,deviceId})
  });
}
module.exports={createCallingServerClient,CallingApiError,chooseProvider:require('./migration').chooseProvider};
