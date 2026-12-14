const test = require("node:test");
const assert = require("node:assert/strict");
const { envelopeSchema, commandSchema } = require("..");

const envelope = {
  v: 1, eventId: "cc2d1afd-31fa-478b-b305-e7911ced591a",
  requestId: "2e3b3063-71ce-4237-ab9a-f9d04e991251",
  callId: "6bb13388-a1fd-4999-8c67-016ccefe2c52", deviceId: "device-1",
  epoch: 0, seq: 1, type: "call:accept", payload: {},
};

test("accepts a valid v1 envelope", () => assert.equal(envelopeSchema.safeParse(envelope).success, true));
test("rejects forged identity fields and malformed ordering", () => {
  assert.equal(envelopeSchema.safeParse({ ...envelope, tenantId: "other" }).success, false);
  assert.equal(envelopeSchema.safeParse({ ...envelope, seq: -1 }).success, false);
  assert.equal(envelopeSchema.safeParse({ ...envelope, type: "unknown" }).success, false);
});
test('commands validate payloads, reject server directions and limit SDP',()=> {
  assert.equal(commandSchema.safeParse({...envelope,payload:{tenantId:'forged'}}).success,false);
  assert.equal(commandSchema.safeParse({...envelope,type:'call:participant'}).success,false);
  assert.equal(commandSchema.safeParse({...envelope,type:'rtc:offer',payload:{targetDeviceId:envelope.callId,sdp:'x'.repeat(48001)}}).success,false);
  assert.equal(commandSchema.safeParse({...envelope,type:'call:state',payload:{state:'ENDED'}}).success,false);
});
