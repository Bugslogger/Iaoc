require("../config/load-env");
const { Client } = require("pg");
const { revokeKey } = require("../services/api-key.service");

async function main() {
  const { DATABASE_URL, CALLING_TENANT_ID, CALLING_APPLICATION_ID, CALLING_KEY_ID } = process.env;
  if (!DATABASE_URL || !CALLING_TENANT_ID || !CALLING_APPLICATION_ID || !CALLING_KEY_ID) throw new Error("Missing required environment variables");
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    const revoked = await revokeKey(db, { tenantId: CALLING_TENANT_ID, applicationId: CALLING_APPLICATION_ID, keyId: CALLING_KEY_ID });
    if (!revoked) throw new Error("Key not found or already revoked");
    console.log("API key revoked");
  } finally { await db.end(); }
}
main().catch(() => { console.error("API key revocation failed; check configuration and key ownership"); process.exitCode = 1; });
