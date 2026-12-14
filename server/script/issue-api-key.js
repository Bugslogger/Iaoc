require("../config/load-env");
const { Client } = require("pg");
const { issueKey } = require("../services/api-key.service");

async function main() {
  const { DATABASE_URL, CALLING_TENANT_ID, CALLING_APPLICATION_ID, CALLING_KEY_EXPIRES_AT } = process.env;
  if (!DATABASE_URL || !CALLING_TENANT_ID || !CALLING_APPLICATION_ID || !CALLING_KEY_EXPIRES_AT) throw new Error("Set DATABASE_URL, CALLING_TENANT_ID, CALLING_APPLICATION_ID and CALLING_KEY_EXPIRES_AT");
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    const result = await issueKey(db, { tenantId: CALLING_TENANT_ID, applicationId: CALLING_APPLICATION_ID, expiresAt: CALLING_KEY_EXPIRES_AT });
    // Deliberately displayed once to the operator; do not redirect this output to logs.
    console.log(JSON.stringify(result));
  } finally { await db.end(); }
}
main().catch(() => { console.error("API key issuance failed; check configuration and active application"); process.exitCode = 1; });
