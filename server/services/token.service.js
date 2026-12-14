const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const { transaction } = require('../models/database');
const { fail } = require('../utils/errors');
const { z } = require('zod');
const { scopes } = require('../validators/control');
const claimsSchema = z.object({ sub:z.string().min(1).max(256), tenantId:z.uuid(), applicationId:z.uuid(), deviceId:z.uuid(),
  jti:z.uuid(), ver:z.number().int().nonnegative(), scopes:z.array(z.enum(scopes)).min(1),
  iat:z.number().int(), exp:z.number().int(), iss:z.string(), aud:z.literal('calling-system') }).strict();
function createTokenService(pool, { signingKey, issuer = 'independent-calling-system' }) {
  if (!Buffer.isBuffer(signingKey) || signingKey.length < 32) throw new Error('Token signing key requires at least 32 bytes');
  async function issue(application, input) {
    input = require('../validators/control').parse(require('../validators/control').token, input);
    return transaction(pool, async db => {
      // A credential identifies the tenant; no tenant or user identity comes from a client token request.
      const app = await db.query("SELECT a.id FROM applications a JOIN tenants t ON t.id=a.tenant_id WHERE a.tenant_id=$1 AND a.id=$2 AND t.status='active'", [application.tenantId, application.applicationId]);
      if (!app.rowCount) fail(401,'UNAUTHORIZED','Invalid application');
      await db.query(`INSERT INTO devices (id,tenant_id,external_user_id,platform,last_seen)
        VALUES ($1,$2,$3,$4,now()) ON CONFLICT (tenant_id,id) DO NOTHING`, [input.deviceId,application.tenantId,input.userId,input.platform]);
      const device = await db.query('SELECT * FROM devices WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [application.tenantId,input.deviceId]);
      const row = device.rows[0];
      if (!row || row.external_user_id !== input.userId || row.revoked_at) fail(403,'DEVICE_FORBIDDEN','Device is unavailable or belongs to another user');
      const jti = randomUUID();
      const accessToken = jwt.sign({ tenantId:application.tenantId,applicationId:application.applicationId,deviceId:input.deviceId,
        ver:row.token_version,scopes:input.scopes }, signingKey, { algorithm:'HS256',issuer,audience:'calling-system',subject:input.userId,jwtid:jti,expiresIn:input.ttlSeconds });
      const claims = jwt.decode(accessToken);
      await db.query('INSERT INTO calling_sessions (jti,tenant_id,application_id,user_id,device_id,token_version,expires_at) VALUES ($1,$2,$3,$4,$5,$6,to_timestamp($7))',
        [jti,application.tenantId,application.applicationId,input.userId,input.deviceId,row.token_version,claims.exp]);
      return { accessToken,tokenType:'Bearer',expiresAt:new Date(claims.exp*1000).toISOString() };
    });
  }
  async function authenticate(token, scope) {
    let claims;
    try { claims = claimsSchema.parse(jwt.verify(token, signingKey, { algorithms:['HS256'],issuer,audience:'calling-system',maxAge:'15m' })); }
    catch { fail(401,'UNAUTHORIZED','Invalid or expired calling token'); }
    const result = await pool.query(`SELECT s.jti FROM calling_sessions s JOIN tenants t ON t.id=s.tenant_id
      JOIN devices d ON d.tenant_id=s.tenant_id AND d.id=s.device_id AND d.external_user_id=s.user_id
      WHERE s.jti=$1 AND s.tenant_id=$2 AND s.application_id=$3 AND s.user_id=$4 AND s.device_id=$5
      AND s.token_version=$6 AND d.token_version=$6 AND s.revoked_at IS NULL AND d.revoked_at IS NULL
      AND s.expires_at>now() AND t.status='active'`, [claims.jti,claims.tenantId,claims.applicationId,claims.sub,claims.deviceId,claims.ver]);
    if (!result.rowCount) fail(401,'UNAUTHORIZED','Calling session is revoked');
    if (scope && !claims.scopes.includes(scope)) fail(403,'SCOPE_REQUIRED','Required scope is missing');
    return Object.freeze(claims);
  }
  async function revoke(principal, deviceId, userId = principal.sub) {
    return transaction(pool, async db => {
      const result = await db.query('UPDATE devices SET revoked_at=now(), token_version=token_version+1 WHERE tenant_id=$1 AND id=$2 AND external_user_id=$3 AND revoked_at IS NULL RETURNING id', [principal.tenantId,deviceId,userId]);
      if (!result.rowCount) fail(404,'NOT_FOUND','Device not found');
      await db.query('UPDATE calling_sessions SET revoked_at=now() WHERE tenant_id=$1 AND device_id=$2', [principal.tenantId,deviceId]);
      return { revoked:true };
    });
  }
  return { issue, authenticate, revoke };
}
module.exports = { createTokenService };
