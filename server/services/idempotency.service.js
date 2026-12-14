const { createHash } = require('node:crypto');
const { fail } = require('../utils/errors');
async function idempotent(db, principal, key, operation, input, run) {
  const actor = JSON.stringify([principal.applicationId, principal.sub]);
  const hash = createHash('sha256').update(JSON.stringify([operation, principal.deviceId, input])).digest('hex');
  // Serialize a user's operations, including duplicates across REST and Socket.IO.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify([principal.tenantId, actor])]);
  const previous = await db.query('SELECT result, request_hash FROM idempotency_keys WHERE tenant_id=$1 AND actor_id=$2 AND key=$3', [principal.tenantId, actor, key]);
  if (previous.rowCount) {
    if (previous.rows[0].request_hash !== hash) fail(409, 'IDEMPOTENCY_CONFLICT', 'Request ID was already used for another operation');
    return previous.rows[0].result;
  }
  const result = await run();
  await db.query("INSERT INTO idempotency_keys (tenant_id, actor_id, key, result, request_hash, expires_at) VALUES ($1,$2,$3,$4,$5,now()+interval '7 days')", [principal.tenantId, actor, key, result, hash]);
  return result;
}
module.exports = { idempotent };
