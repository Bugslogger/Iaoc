class ApiError extends Error {
  constructor(status, code, message, retryable = false) {
    super(message);
    Object.assign(this, { status, code, retryable });
  }
}
const fail = (status, code, message, retryable) => { throw new ApiError(status, code, message, retryable); };
function errorBody(error, requestId) {
  if(typeof requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) requestId=require('node:crypto').randomUUID();
  return { code: error instanceof ApiError ? error.code : 'UNAVAILABLE',
    message: error instanceof ApiError ? error.message : 'Service unavailable',
    requestId, retryable: error instanceof ApiError ? error.retryable : true };
}
module.exports = { ApiError, fail, errorBody };
