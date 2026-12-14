const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

test("a mediasoup worker creates an Opus router and shuts down", () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, "worker-smoke.js")], { encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.match(result.stdout, /started and closed successfully/);
});
