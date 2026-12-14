const next = Object.freeze({
  CREATED: ["RINGING", "CANCELED", "FAILED"],
  RINGING: ["CONNECTING", "REJECTED", "CANCELED", "MISSED", "FAILED"],
  CONNECTING: ["ACTIVE", "ENDED", "CANCELED", "FAILED"],
  ACTIVE: ["RECONNECTING", "ENDED", "FAILED"],
  RECONNECTING: ["ACTIVE", "ENDED", "FAILED"],
  ENDED: [], REJECTED: [], CANCELED: [], MISSED: [], FAILED: [],
});

/** Validate a single lifecycle step. Authorization and locking are caller responsibilities. */
function canTransition(from, to) {
  return Object.hasOwn(next, from) && next[from].includes(to);
}

module.exports = { canTransition };
