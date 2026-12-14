// Replace through server-side dependency injection for an external host policy.
// An empty tenant policy grants no access. A tenant operator must explicitly grant pairs.
async function authorizeFromPolicy(db, { principal, peerIds = [] }) {
  const result = await db.query("SELECT policy FROM tenants WHERE id = $1 AND status = 'active'", [principal.tenantId]);
  const pairs = result.rows[0]?.policy?.allowedPairs;
  return Array.isArray(pairs) && peerIds.length > 0 && peerIds.every(peer =>
    pairs.some(pair => Array.isArray(pair) && pair.length === 2 &&
      ((pair[0] === principal.sub && pair[1] === peer) || (pair[1] === principal.sub && pair[0] === peer))));
}
module.exports = { authorizeFromPolicy };
