require("../config/load-env");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

async function run() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [193045186]);
    await client.query("CREATE TABLE IF NOT EXISTS calling_schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const names = fs.readdirSync(__dirname).filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
    for (const name of names) {
      if ((await client.query("SELECT 1 FROM calling_schema_migrations WHERE name = $1", [name])).rowCount) continue;
      await client.query("BEGIN");
      try {
        await client.query(fs.readFileSync(path.join(__dirname, name), "utf8"));
        await client.query("INSERT INTO calling_schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
        console.log(`Applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

run().catch((error) => { console.error(`Migration failed: ${error.message}`); process.exitCode = 1; });
