const { test } = require("node:test");
const assert = require("node:assert/strict");
const { canTransition } = require("../services/lifecycle");

test("permits call setup and reconnection steps", () => {
  for (const [a, b] of [["CREATED", "RINGING"], ["RINGING", "CONNECTING"], ["CONNECTING", "ACTIVE"], ["ACTIVE", "RECONNECTING"], ["RECONNECTING", "ACTIVE"]]) {
    assert.equal(canTransition(a, b), true);
  }
});
test("terminal calls cannot resurrect and unknown states fail closed", () => {
  for (const terminal of ["ENDED", "REJECTED", "CANCELED", "MISSED", "FAILED"]) assert.equal(canTransition(terminal, "ACTIVE"), false);
  assert.equal(canTransition("__proto__", "ACTIVE"), false);
  assert.equal(canTransition("RINGING", "ACTIVE"), false);
});
