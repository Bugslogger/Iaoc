# C0 compatibility and reference inspection

Reference trees previously inspected from clean shallow clones and rechecked: backend `Bugslogger/nodejs-file-structure` main at `6ef18bee4da127def4a66335578fcb1bc3d2e92e`; frontend `Bugslogger/react-file-structure` branch `2026/react-tailwind` at `770ffc0da970b90a04e28547916baf10bf1cddc5`. Neither contains a LICENSE file; use architecture conventions independently, without copying source.

Candidate packages inspected on 14 December 2026: mediasoup 3.34.1 (ISC; Node >=22), mediasoup-client 3.27.1 (ISC; Node >=22 for package tooling), react-native-webrtc 155.0.2 (MIT), and Zod 4.6.7 (MIT). Only mediasoup is installed for this spike. These are not yet an approved compatible production set; React Native support, transitive licenses, build, and interoperability need testing.

The active Node 20.20.2 is below mediasoup's documented minimum; Node 22.22.2 is installed separately. mediasoup installation may download a worker or build native C++ components; Windows source builds require MSVC. The React Native integration requires `react-native-webrtc` and `mediasoup-client`'s `registerGlobals()` before `Device` initialization. See [mediasoup installation](https://mediasoup.org/documentation/v3/mediasoup/installation/) and [React Native integration](https://mediasoup.org/documentation/v3/mediasoup-client/react-native/).

Android/iOS native builds, media transport, React Native interoperability, and physical-device testing are not proven by this spike. iOS build requires macOS/Xcode.

On this Windows host, Node 22.22.2 successfully completed `npm ci --no-audit` and `npm test`; the smoke test started a mediasoup worker, created an Opus-capable router, and closed both. This confirms only that local worker operation, not actual audio, network, mobile, or Linux compatibility.
