/* Native mediasoup worker and local SFU room/transport smoke test. */
const mediasoup = require("mediasoup");
const {createRoomKey,createRoomManager}=require("../rooms/room-manager");

async function main() {
  const worker = await mediasoup.createWorker();
  try {
    const router = await worker.createRouter({ mediaCodecs: [{ kind: "audio", mimeType: "audio/opus", clockRate: 48000, channels: 2 }] });
    if (!router.rtpCapabilities.codecs.some((codec) => codec.mimeType.toLowerCase() === "audio/opus")) {
      throw new Error("Opus capability missing from router");
    }
    router.close();
    const manager=createRoomManager({worker,listenIps:[{ip:'127.0.0.1'}]});
    const roomKey=createRoomKey({tenantId:'smoke-tenant',applicationId:'smoke-app',callId:require('node:crypto').randomUUID()});
    await manager.join(roomKey,'smoke-device');
    const transport=await manager.createTransport(roomKey,'smoke-device','send');
    if(!transport.id||!transport.iceParameters||!transport.dtlsParameters)throw new Error('WebRTC transport parameters missing');
    await manager.leave(roomKey,'smoke-device');
    await manager.close();
    console.log("mediasoup worker, Opus router, SFU room and WebRTC transport started and closed successfully");
  } finally {
    worker.close();
  }
}

main().catch((error) => {
  console.error(`Worker smoke test failed: ${error.message}`);
  process.exitCode = 1;
});
