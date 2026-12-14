const { z } = require('zod');
const { fail } = require('../utils/errors');
const uuid = z.uuid();
const userId = z.string().min(1).max(256);
const scopes = ['calls:read', 'calls:write', 'devices:write', 'signaling:write', 'ice:read'];
const token = z.object({ userId, deviceId: uuid, platform: z.enum(['web','android','ios','other']),
  scopes: z.array(z.enum(scopes)).min(1).max(scopes.length).refine(v => new Set(v).size === v.length),
  ttlSeconds: z.number().int().min(30).max(900).default(300) }).strict();
const createCall = z.object({ peerIds: z.array(userId).length(1), kind: z.enum(['audio','video']),
  mode: z.literal('online').default('online') }).strict();
const action = z.object({ action: z.enum(['accept','reject','cancel','end','leave','invite']),
  peerIds: z.array(userId).min(1).max(7).optional() }).strict().refine(v => v.action === 'invite' ? !!v.peerIds : !v.peerIds);
const device = z.object({ platform: z.enum(['web','android','ios','other']) }).strict();
const revoke = z.object({ deviceId: uuid, userId }).strict();
const application = z.object({ tenantId: uuid.optional() }).strict();
function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) fail(400, 'INVALID_REQUEST', 'Request does not match the schema');
  return result.data;
}
function idempotency(req) { return parse(uuid, req.get('idempotency-key')); }
module.exports = { uuid, userId, scopes, token, createCall, action, device, revoke, application, parse, idempotency };
