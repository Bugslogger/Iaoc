/* C0-only local compatibility check; this is not a network media service. */
const mediasoup = require("mediasoup");

async function main() {
  const worker = await mediasoup.createWorker();
  try {
    const router = await worker.createRouter({ mediaCodecs: [{ kind: "audio", mimeType: "audio/opus", clockRate: 48000, channels: 2 }] });
    if (!router.rtpCapabilities.codecs.some((codec) => codec.mimeType.toLowerCase() === "audio/opus")) {
      throw new Error("Opus capability missing from router");
    }
    router.close();
    console.log("mediasoup worker and Opus router started and closed successfully");
  } finally {
    worker.close();
  }
}

main().catch((error) => {
  console.error(`Worker smoke test failed: ${error.message}`);
  process.exitCode = 1;
});
