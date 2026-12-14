const test = require("node:test");
const assert = require("node:assert/strict");
const { applySnapshot } = require("..");

test("reconciles newer snapshots without mutating input", () => {
  const current = { state: "RINGING", revision: 2 };
  const next = applySnapshot(current, { state: "CONNECTING", revision: 3 });
  assert.deepEqual(next, { state: "CONNECTING", revision: 3 });
  assert.equal(Object.isFrozen(next), true);
  assert.equal(current.state, "RINGING");
  assert.equal(applySnapshot(current, { state: "ACTIVE", revision: 5 }).state, "ACTIVE");
});

test("ignores old snapshots, rejects conflicts and prevents resurrection", () => {
  assert.equal(applySnapshot({ state: "ACTIVE", revision: 4 }, { state: "RINGING", revision: 2 }).state, "ACTIVE");
  assert.throws(() => applySnapshot({ state: "ACTIVE", revision: 4 }, { state: "ENDED", revision: 4 }));
  assert.throws(() => applySnapshot({ state: "ENDED", revision: 4 }, { state: "ACTIVE", revision: 6 }));
  assert.throws(() => applySnapshot({ state: "CREATED", revision: 1 }, { state: "ACTIVE", revision: 2 }));
  assert.throws(() => applySnapshot({ state: "ACTIVE", revision: 4 }, { state: "CREATED", revision: 6 }));
});
