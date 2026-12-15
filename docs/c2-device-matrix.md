# C2 device and network acceptance

Updated 15 December 2026. **C2 acceptance remains open.** Do not infer device/network support from JavaScript, fake media or headless results.

| Pair / environment | Evidence | Remaining work |
|---|---|---|
| User's two-sided Chrome test, same network, direct route | User confirmed working microphones and cameras on both sides on 15 December 2026 | Device/OS/browser versions, native SDKs and separate-network forced relay remain unverified |
| Chromium 160.0.8195.19, independent contexts on this Windows host | Synthetic audio/video RTP, rendered video, accept/reject/cancel/end, capture controls, ICE restart, signaling recovery and token refresh exercised | Physical audio/camera/speaker check and longer-duration test |
| Chromium, same-host Coturn loopback relay | Relay-only selected candidate and RTP verified in the lab | Separate-network forced relay and public TURN/TLS/firewall tests |
| React Native 0.89.0 / react-native-webrtc 155.0.2 | Android arm64 debug APK built and signature verified; Android/iOS Metro bundles generated | iOS native build and physical runtime compatibility verification |
| Android physical ↔ web / Android / iOS | Not run; debug APK ready under `.verification/artifacts`, isolated JDK/SDK/NDK and adb installed | Attached physical phones and completed call/reconnect/resource checks |
| iOS physical ↔ web / iOS / Android | Not run; Windows host has no Xcode/iOS signing environment | macOS/Xcode, provisioning and physical phones |
| Two separate internet networks with forced relay | Not available on this host | Owner-provided reachable Coturn and physical/network endpoints |

## Reproducible device procedure

1. Configure trusted HTTPS/WSS calling/host endpoints and a reachable self-hosted Coturn. Permit only supported origins and authenticated tenant pair policy. Never put the application key, TURN shared secret or signing key in a mobile/browser bundle.
2. Build the mobile demo using its README. Use synthetic alice and bob only in the isolated development environment. For real host authentication, replace the demo token provider through the SDK's public integration contract.
3. Record device model, physical/emulator status, OS version, app commit, WebRTC/RN/browser version, deployment addresses, network types, codec and bitrate settings. Keep private candidate addresses/tokens out of reports.
4. From both directions test audio and video: invite, ring, accept, reject, cancel before/after acceptance, end from each participant, missed call and late acceptance. Confirm real microphone/speaker/video output and both callers' history.
5. Test permission denial without unexpected capture or hanging resources, microphone mute, camera off/on/switch, input selection and teardown. Record native audio-route limitations; background/lock/native incoming-call scenarios are C3, not silently assumed.
6. Switch networks or interrupt signaling within grace. Verify fresh epoch/snapshot reconciliation, bounded ICE restart, stable peer identity, continuing/returning media and eventual clean failure after grace. Refresh scoped tokens during a call and revoke/logout a selected device.
7. Put endpoints on separate networks. Set relay-only policy on both and assert selected candidate type relay with increasing audio/video RTP bytes. Test UDP, forced TURN TCP-client transport and TLS where deployed; report actual values and failures. A reachable STUN response or relay candidate alone is insufficient.
8. Run a 30-minute 1:1 call, log setup latency, aggregate RTT/loss/jitter/bitrate and process memory/CPU. End it and verify tracks, peer connections, sockets, timers, audio focus and camera indicators are released. No capacity/SLA guarantee follows from a single test.

Attach dated results and failures to IMPLEMENTATION_STATUS.md. Missing hardware, credentials or public networks remain blockers; do not mark those rows passed based on mocks, bundling or same-host relay.
