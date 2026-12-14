const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const { issueKey, authenticateKey, revokeKey } = require("../services/api-key.service");
const { createApp } = require("../app");

test("database rejects a participant referencing another tenant's call", { skip: !process.env.CALLING_TEST_DATABASE_URL }, async () => {
  const client = new Client({ connectionString: process.env.CALLING_TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const callId = randomUUID();
    await client.query("INSERT INTO tenants (id, status) VALUES ($1, 'active'), ($2, 'active')", [tenantA, tenantB]);
    await client.query("INSERT INTO calls (id, tenant_id, initiator_id, kind, mode, topology, state) VALUES ($1, $2, 'alice', 'audio', 'online', 'p2p', 'CREATED')", [callId, tenantA]);
    await assert.rejects(client.query("INSERT INTO call_participants (id, tenant_id, call_id, user_id, role, state) VALUES ($1, $2, $3, 'bob', 'member', 'invited')", [randomUUID(), tenantB, callId]), { code: "23503" });
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

test("application keys authenticate their tenant, reject tampering and revoke only within owner scope", { skip: !process.env.CALLING_TEST_DATABASE_URL }, async () => {
  const client = new Client({ connectionString: process.env.CALLING_TEST_DATABASE_URL });
  await client.connect();
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const appA = randomUUID();
  await client.query("BEGIN");
  let server;
  try {
    await client.query("INSERT INTO tenants (id, status) VALUES ($1, 'active'), ($2, 'active')", [tenantA, tenantB]);
    await client.query("INSERT INTO applications (id, tenant_id, credential_hash) VALUES ($1, $2, 'disabled')", [appA, tenantA]);
    const issued = await issueKey(client, { tenantId: tenantA, applicationId: appA, expiresAt: new Date(Date.now() + 60000) });
    const stored = await client.query("SELECT secret_hash FROM application_api_keys WHERE id = $1", [issued.id]);
    assert.equal(stored.rows[0].secret_hash.includes(Buffer.from(issued.key)), false);
    assert.equal((await authenticateKey(client, issued.key)).tenantId, tenantA);
    assert.equal(await authenticateKey(client, `${issued.key.slice(0, -1)}${issued.key.endsWith("A") ? "B" : "A"}`), null);
    assert.equal(await revokeKey(client, { tenantId: tenantB, applicationId: appA, keyId: issued.id }), false);
    server = createApp(client).listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/v1/application`;
    const good = await fetch(url, { headers: { authorization: `Bearer ${issued.key}` } });
    assert.equal(good.status, 200);
    assert.equal((await good.json()).data.applicationId, appA);
    assert.equal((await fetch(url)).status, 401);
    await client.query("UPDATE tenants SET status = 'suspended' WHERE id = $1", [tenantA]);
    assert.equal(await authenticateKey(client, issued.key), null);
    await client.query("UPDATE tenants SET status = 'active' WHERE id = $1", [tenantA]);
    await client.query("UPDATE application_api_keys SET expires_at = now() - interval '1 second' WHERE id = $1", [issued.id]);
    assert.equal(await authenticateKey(client, issued.key), null);
    await client.query("UPDATE application_api_keys SET expires_at = now() + interval '1 minute' WHERE id = $1", [issued.id]);
    assert.equal(await revokeKey(client, { tenantId: tenantA, applicationId: appA, keyId: issued.id }), true);
    assert.equal((await fetch(url, { headers: { authorization: `Bearer ${issued.key}` } })).status, 401);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await client.query("ROLLBACK");
    await client.end();
  }
});
