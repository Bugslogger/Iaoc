const { Pool } = require("pg");
const { createApp } = require("./app");

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const port = Number(process.env.PORT || 5100);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
// Bind to loopback; external TLS termination and access controls are not yet implemented.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
const server = createApp(pool).listen(port, "127.0.0.1", () => console.log(`Calling API listening on loopback port ${port}`));
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close(() => pool.end().then(() => process.exit(0))));
