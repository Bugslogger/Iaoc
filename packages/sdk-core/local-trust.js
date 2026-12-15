const {CallingError}=require('./errors');

/** Validate a host-provided, previously verified local trust record before LAN signaling. */
async function authorizeLocalPeer({peerId,trustStore,now=Date.now()}={}) {
  if(typeof peerId!=='string'||!peerId||!trustStore||typeof trustStore.getPeer!=='function')throw new CallingError('INVALID_CONFIGURATION','A peer and local trust store are required');
  const record=await trustStore.getPeer(peerId);
  if(!record||record.peerId!==peerId||record.verified!==true||record.blocked!==false||typeof record.fingerprint!=='string'||!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(record.fingerprint)||!Number.isFinite(Date.parse(record.expiresAt))||Date.parse(record.expiresAt)<=now)
    throw new CallingError('LOCAL_TRUST_REQUIRED','A current verified and unblocked peer identity is required');
  return Object.freeze({peerId,fingerprint:record.fingerprint.toUpperCase(),expiresAt:record.expiresAt});
}
module.exports={authorizeLocalPeer};
