const { CALL_STATES } = require("@calling-internal/protocol");

const transitions = Object.freeze({
  CREATED: ["RINGING", "CANCELED", "FAILED"],
  RINGING: ["CONNECTING", "REJECTED", "CANCELED", "MISSED", "FAILED"],
  CONNECTING: ["ACTIVE", "ENDED", "CANCELED", "FAILED"],
  ACTIVE: ["RECONNECTING", "ENDED", "FAILED"],
  RECONNECTING: ["ACTIVE", "ENDED", "FAILED"],
  ENDED: [], REJECTED: [], CANCELED: [], MISSED: [], FAILED: [],
});
const stateSet = new Set(CALL_STATES);

/**
 * Apply an authoritative, strictly newer server snapshot to local UI state.
 * Authorization and transactional race resolution belong to the server.
 * @param {{state: string, revision: number}} current Current snapshot.
 * @param {{state: string, revision: number}} incoming Server snapshot.
 * @returns {{state: string, revision: number}} Immutable accepted snapshot.
 */
function applySnapshot(current, incoming) {
  for (const value of [current, incoming]) {
    if (!value || !stateSet.has(value.state) || !Number.isSafeInteger(value.revision) || value.revision < 0) {
      throw new TypeError("Invalid call snapshot");
    }
  }
  if (incoming.revision < current.revision) return Object.freeze({ ...current });
  if (incoming.revision === current.revision) {
    if (incoming.state !== current.state) throw new Error("Conflicting snapshot revision");
    return Object.freeze({ ...current });
  }
  if (transitions[current.state].length === 0 && incoming.state !== current.state) {
    throw new Error("Terminal calls cannot change state");
  }
  // Reconnect may skip intermediate server revisions; validate only consecutive transitions.
  if (incoming.revision === current.revision + 1 && incoming.state !== current.state &&
      !transitions[current.state].includes(incoming.state)) {
    throw new Error("Invalid call transition");
  }
  if (incoming.state !== current.state) {
    const seen = new Set([current.state]);
    const pending = [...transitions[current.state]];
    while (pending.length) {
      const state = pending.pop();
      if (seen.has(state)) continue;
      seen.add(state);
      pending.push(...transitions[state]);
    }
    if (!seen.has(incoming.state)) throw new Error('Unreachable call snapshot');
  }
  return Object.freeze({ state: incoming.state, revision: incoming.revision });
}

module.exports = { applySnapshot,createCallingClient:require('./client').createCallingClient,CallingError:require('./errors').CallingError,authorizeLocalPeer:require('./local-trust').authorizeLocalPeer };
