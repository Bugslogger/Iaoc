class CallingError extends Error {
  constructor(code,message,{requestId=null,retryable=false,cause}={}) {
    super(message,{cause});this.name='CallingError';Object.assign(this,{code,requestId,retryable});
  }
}
function asError(error) {
  if(error instanceof CallingError)return error;
  const code=['NotAllowedError','SecurityError'].includes(error?.name)?'PERMISSION_DENIED':error?.name==='AbortError'?'CANCELED':error?.name==='NotSupportedError'?'UNSUPPORTED':'MEDIA_ERROR';
  return new CallingError(code,code==='PERMISSION_DENIED'?'Camera or microphone permission was denied':code==='CANCELED'?'Operation canceled':'Media operation failed',{cause:error});
}
function immutable(value) {
  if(value&&typeof value==='object') {Object.values(value).forEach(immutable);Object.freeze(value);}
  return value;
}
module.exports={CallingError,asError,immutable};
