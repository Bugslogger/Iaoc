const { z } = require("zod");

const CALL_STATES = Object.freeze([
  "CREATED", "RINGING", "CONNECTING", "ACTIVE", "RECONNECTING",
  "ENDED", "REJECTED", "CANCELED", "MISSED", "FAILED",
]);

const EVENTS = Object.freeze({
  INVITE: "call:invite", RINGING: "call:ringing", ACCEPT: "call:accept",
  REJECT: "call:reject", CANCEL: "call:cancel", END: "call:end", LEAVE: "call:leave",
  STATE: "call:state", RESUME: "call:resume", PARTICIPANT: "call:participant",
  OFFER: "rtc:offer", ANSWER: "rtc:answer", ICE: "rtc:ice", RESTART: "rtc:restart",
  QUALITY: "call:quality", ERROR: "call:error",
  SFU_CAPABILITIES: "sfu:capabilities", SFU_CREATE_TRANSPORT: "sfu:createTransport",
  SFU_CONNECT_TRANSPORT: "sfu:connectTransport", SFU_PRODUCE: "sfu:produce",
  SFU_CONSUME: "sfu:consume", SFU_RESUME_CONSUMER: "sfu:resumeConsumer",
  SFU_CLOSE_PRODUCER: "sfu:closeProducer", SFU_RESTART_ICE: "sfu:restartIce",
});

// Schema validates a generic envelope only. Event-specific payload and authorization
// are deliberately required at the eventual transport boundary.
const envelopeSchema = z.object({
  v: z.literal(1),
  eventId: z.uuid(),
  requestId: z.uuid(),
  callId: z.uuid(),
  deviceId: z.string().min(1).max(128),
  epoch: z.number().int().nonnegative().safe(),
  seq: z.number().int().nonnegative().safe(),
  type: z.enum(Object.values(EVENTS)),
  payload: z.record(z.string(), z.unknown()),
}).strict();

module.exports = { CALL_STATES, EVENTS, envelopeSchema };
