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

const uuid = z.uuid();
const empty = z.object({}).strict();
const target = { targetDeviceId:uuid };
const negotiation = {negotiationId:uuid.optional()};
const commandPayloads = Object.freeze({
  'call:accept':empty,'call:reject':empty,'call:cancel':empty,'call:end':empty,'call:leave':empty,
  'call:invite':z.object({peerIds:z.array(z.string().min(1).max(256)).min(1).max(7)}).strict(),
  'call:resume':empty,
  'call:state':z.object({state:z.enum(['ACTIVE','RECONNECTING'])}).strict(),
  'rtc:offer':z.object({...target,...negotiation,sdp:z.string().min(1).max(48000)}).strict(),
  'rtc:answer':z.object({...target,...negotiation,sdp:z.string().min(1).max(48000)}).strict(),
  'rtc:ice':z.object({...target,...negotiation,candidate:z.object({candidate:z.string().max(4096),sdpMid:z.string().max(128).nullable(),sdpMLineIndex:z.number().int().min(0).max(65535).nullable(),usernameFragment:z.string().max(256).optional()}).strict().nullable()}).strict(),
  'rtc:restart':z.object(target).strict(),
  'call:quality':z.object({...target,rttMs:z.number().min(0).max(60000),jitterMs:z.number().min(0).max(60000),packetLoss:z.number().min(0).max(1)}).strict()
});
const commandSchema = envelopeSchema.superRefine((value,ctx)=> {
  const payload = commandPayloads[value.type];
  if (!payload || !payload.safeParse(value.payload).success) ctx.addIssue({code:'custom',message:'Invalid command direction or payload'});
});
const callSnapshotSchema=z.object({id:uuid,kind:z.enum(['audio','video']),mode:z.literal('online'),topology:z.literal('p2p'),state:z.enum(CALL_STATES),revision:z.number().int().nonnegative().safe(),
  initiatorId:z.string(),createdAt:z.iso.datetime(),answeredAt:z.iso.datetime().nullable(),endedAt:z.iso.datetime().nullable(),deadlineAt:z.iso.datetime().nullable(),endReason:z.string().nullable(),
  participants:z.array(z.object({userId:z.string(),deviceId:uuid.nullable(),role:z.enum(['initiator','member']),state:z.enum(['invited','ringing','joining','connected','left','declined'])}).strict()).length(2)}).strict();
module.exports = { CALL_STATES, EVENTS, envelopeSchema, commandSchema, commandPayloads,callSnapshotSchema };
