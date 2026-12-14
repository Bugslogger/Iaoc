const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");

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
