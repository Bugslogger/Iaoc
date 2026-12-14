const { createHmac, randomBytes } = require('node:crypto');
const { fail } = require('../utils/errors');
function createIceService({ turnSecret,turnUrls=[] }) {
  return function iceServers(principal) {
    if (!turnSecret || !turnUrls.length) fail(503,'TURN_UNAVAILABLE','TURN is not configured',true);
    const expires=Math.floor(Date.now()/1000)+300;
    const username=`${expires}:${randomBytes(12).toString('hex')}`;
    return { iceServers:[{urls:turnUrls,username,credential:createHmac('sha1',turnSecret).update(username).digest('base64')}],
      expiresAt:new Date(expires*1000).toISOString() };
  };
}
module.exports = { createIceService };
