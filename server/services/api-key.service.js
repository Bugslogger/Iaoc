const { randomBytes, randomUUID, createHash, timingSafeEqual } = require("node:crypto");

const keyPattern = /^ck_([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})_([A-Za-z0-9_-]{43})$/;
const digest = (secret) => createHash("sha256").update(secret, "utf8").digest();

/** Issue a random server-only credential for an existing active tenant/application. */
async function issueKey(db, { tenantId, applicationId, expiresAt }) {
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime()) || expiry <= new Date()) throw new TypeError("A future expiry is required");
  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  const result = await db.query(
    `INSERT INTO application_api_keys (id, tenant_id, application_id, secret_hash, expires_at)
     SELECT $1, a.tenant_id, a.id, $4, $5 FROM applications a
     JOIN tenants t ON t.id = a.tenant_id
     WHERE a.tenant_id = $2 AND a.id = $3 AND t.status = 'active' RETURNING id`,
    [id, tenantId, applicationId, digest(secret), expiry],
  );
  if (!result.rowCount) throw new Error("Active application not found");
  return { id, key: `ck_${id}_${secret}`, expiresAt: expiry.toISOString() };
}

/** Authenticate a host backend key; the caller must enforce TLS and endpoint authorization. */
async function authenticateKey(db, key) {
  const match = typeof key === "string" && keyPattern.exec(key);
  if (!match) return null;
  const result = await db.query(
    `SELECT k.secret_hash, k.tenant_id, k.application_id FROM application_api_keys k
     JOIN tenants t ON t.id = k.tenant_id
     WHERE k.id = $1 AND k.revoked_at IS NULL AND k.expires_at > now() AND t.status = 'active'`,
    [match[1]],
  );
  if (!result.rowCount) return null;
  const row = result.rows[0];
  const provided = digest(match[2]);
  if (!Buffer.isBuffer(row.secret_hash) || row.secret_hash.length !== provided.length || !timingSafeEqual(row.secret_hash, provided)) return null;
  return Object.freeze({ tenantId: row.tenant_id, applicationId: row.application_id, keyId: match[1] });
}

async function revokeKey(db, { tenantId, applicationId, keyId }) {
  const result = await db.query(
    "UPDATE application_api_keys SET revoked_at = now() WHERE tenant_id = $1 AND application_id = $2 AND id = $3 AND revoked_at IS NULL",
    [tenantId, applicationId, keyId],
  );
  return result.rowCount === 1;
}

module.exports = { issueKey, authenticateKey, revokeKey };
