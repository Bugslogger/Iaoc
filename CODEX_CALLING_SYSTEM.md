# Independent Calling System — Codex Specification
Version 3 integration addendum | Standalone calling package v1.0 | 14 December 2026

## 1. Mission and binding decisions
Build a reusable, self-hosted audio/video calling platform entirely under `calling-system/`. It must work on its own and integrate with unrelated applications through documented APIs, JavaScript SDKs and adapters. The messaging app is only one consumer. Replace LiveKit for that consumer when migration acceptance passes; do not modify the existing messaging specifications or remove working calling code prematurely. No LiveKit, managed media subscription or dependency on the messaging application's backend, database, Redis, authentication, UI or contact model. Use open-source WebRTC and supporting libraries rather than inventing codecs, cryptography or RTP. Own the signaling, authorization, call lifecycle, SDK and deployment. All authored application logic is JavaScript (.js/.jsx), no TypeScript; native Kotlin/Swift and upstream native media workers are allowed. npm workspaces, lockfile and supported Node LTS; pin compatible versions after proof of concept. Docker optional, not required for local development. Do not assume an arbitrary host can use React Native SDK directly: use REST/WebSocket protocol or a platform adapter.

## 2. Scope and release boundaries
Required: online one-to-one voice/video, group voice/video, invite/ring/accept/reject/cancel/end, missed calls, device selection, microphone mute, camera on/off/switch, audio routing including Bluetooth headsets, screen sharing where supported, network quality, reconnection, call history, native incoming-call integration, independent demo and external integration guide. Provide headless web and React Native SDKs plus optional UI components. Offline one-to-one audio/video over reachable LAN/hotspot, with Wi-Fi Direct conditional on native compatibility; use an injected authenticated local signaling adapter and no backend dependency for established local calls. Bluetooth-only media, PSTN/SIP, recording, transcription, emergency calling, offline group calling and mesh relaying are out of scope. No offline call silently switches to internet. Online group E2EE is a separate release gate; do not advertise it before verified implementation. Provisional initial group cap: 8 participants, configurable after load testing.

## 3. Architecture and ownership
Host app backend authenticates its user and requests a short-lived scoped calling token from the independent calling API. Host client uses SDK and token to connect to signaling. Node/Express/Socket.IO handles control plane; PostgreSQL/Sequelize persists call metadata; Redis handles leases, presence, fanout and rate limits; durable outbox dispatches push/webhooks. P2P WebRTC sends media device-to-device; Coturn relays if NAT/firewall blocks direct paths. Group media uses self-hosted mediasoup SFU (native worker) and mediasoup-client. No media frames traverse Express or Socket.IO. Separate media worker process/service with explicit RPC and room affinity; start on same machine if convenient. Core protocol is UI- and transport-independent. Browser uses standard WebRTC; React Native uses react-native-webrtc and native platform bridges. Optional LAN adapter supplies local authenticated signaling, direct host candidates and local call records. No cross-import from outside calling-system; examples consume public SDK exports only. External identity, notification, persistence and local discovery are adapter interfaces; provide standalone implementations. Tenant boundaries enforced in every service, query and room.

## 4. Required folder layout
```text
calling-system/
  AGENTS.md
  README.md
  CODEX_CALLING_SYSTEM.md
  IMPLEMENTATION_STATUS.md
  package.json / package-lock.json
  .env.example / .gitignore
  server/
    app.js / server.js
    config/ middleware/ controllers/ routes/
    models/ migrations/ seeders/
    services/ validators/ constants/
    websocket/index.js
    websocket/events/call/
    queues/ workers/ process.events/ utils/ tests/
  media-server/
    index.js config/ workers/ rooms/ transports/ tests/
  packages/
    protocol/          # schemas, event names, error codes
    sdk-core/          # call state machine, adapter contracts
    sdk-web/           # browser WebRTC adapter
    sdk-react-native/  # native WebRTC adapter, Android/iOS bridge
    sdk-server/        # host backend REST/token/webhook helper
    ui-react/          # optional web UI
    ui-react-native/   # optional mobile UI
  examples/
    demo-backend/ demo-web/ demo-mobile/
    external-host/     # independent sample identity provider
  infrastructure/
    coturn/ nginx/ docker/ monitoring/ scripts/
  docs/
    architecture.md openapi.yaml asyncapi.yaml integration.md
    security.md deployment.md offline.md compatibility.md
  tests/contract/ tests/e2e/ tests/load/
```
Backend conventions: https://github.com/Bugslogger/nodejs-file-structure (main). Web/demo UI conventions: https://github.com/Bugslogger/react-file-structure/tree/2026/react-tailwind. Preserve routes/controllers/models/services/websocket separation; frontend api/components/hooks/redux/routes/style/utils/view as appropriate. SDK core must not depend on Redux, React, DOM, React Native or host app state. Web demo may retain Redux Toolkit, Axios, TanStack Query and Tailwind; use NativeWind/StyleSheet for RN. No shared runtime dependency on the reference repos.

## 5. Public integration contract
Each host registers a tenant/application and server-only credentials. External user IDs are opaque strings scoped to tenant; never trust a client supplied tenant or actor identity. Host server exchanges authenticated user/device identity and allowed scopes for short-lived signed token (aud=calling-system, iss, sub, tenantId, deviceId, exp, jti, scopes). Use server-side tenant credential or verified host JWT federation; never expose service secrets in clients. SDK accepts token provider, API URL, signaling URL, capability configuration, optional native/local adapters. Refresh without dropping a call; revoke on logout. Host decides contact/permission policy via server-side authorization adapter; deny by default. Standalone demo has isolated development-only users and cannot enable insecure auth in production.

Illustrative public API (implement, document, test; package scope is a placeholder):
```js
import { createCallingClient } from '@calling/sdk-react-native';
const client = createCallingClient({
  apiUrl, signalingUrl, getAccessToken,
  localSignalingAdapter // optional, never assumed available
});
await client.connect();
const unsubscribe = client.on('incomingCall', showIncomingCall);
const call = await client.startCall({
  peerIds: ['external-user-42'], kind: 'video', mode: 'online'
});
await call.setMicrophoneEnabled(false);
await call.end();
unsubscribe();
await client.dispose();
```
Define accept(callId), reject(callId), cancel, end/leave, inviteParticipant, setCameraEnabled, switchCamera, setAudioOutput, start/stopScreenShare, getStats, subscribe and dispose. Return immutable state snapshots and typed-by-schema errors (JSDoc, runtime validation); never require host UI. Expose local/remote track handles through platform adapter. Capability flags report unsupported features before invocation. Separate session/token lifetime from call lifecycle. Public SDK emits incomingCall, stateChanged, participantChanged, trackAdded/Removed, qualityChanged, error, ended. Document event order, unsubscribe, async cancellation and idempotency. Publish package exports, peer dependencies and semantic versioning; no global singleton required. Demonstrate installation via npm pack in a separate sample app.

## 6. REST and real-time protocol
Versioned base `/api/v1`; JSON success data and errors `{code,message,requestId,retryable}`. Validate with Zod; HTTPS/WSS in production. Server-only endpoints: POST /tokens, POST /applications (operator only), POST /devices/revoke, POST /webhooks/subscriptions. Client endpoints: POST /devices, DELETE /devices/:id, POST /calls (idempotency key), GET /calls/:id, GET /calls?cursor=, POST /calls/:id/actions (accept/reject/cancel/end/leave/invite), GET /ice-servers (short-lived TURN credentials). GET /health/live and /health/ready expose no secrets. Enforce membership and transition checks for REST and socket requests alike. OpenAPI and AsyncAPI describe all payloads, authorization, examples, error codes and pagination.
Socket namespace `/calls`, event envelope `{v, eventId, requestId, callId, deviceId, epoch, seq, type, payload}`. Actor and tenant derived from token. Server assigns authoritative revision for state events; client seq scoped to connection/epoch, not global ordering. Mutating requests ack `{ok,eventId,revision,error?}`; dedupe by actor+request ID, bounded replay cache, durable terminal actions. REST creates calls; socket commands may perform same actions via same service/idempotency path. Events: call:invite, call:ringing, call:accept, call:reject, call:cancel, call:end, call:leave, call:state, call:resume, call:participant, rtc:offer, rtc:answer, rtc:ice, rtc:restart, call:quality, call:error. SFU commands: sfu:capabilities, sfu:createTransport, sfu:connectTransport, sfu:produce, sfu:consume, sfu:resumeConsumer, sfu:closeProducer, sfu:restartIce. Never broadcast SDP/ICE to unrelated participants. Validate size, rate, direction, room ownership, transport IDs and epoch. On reconnect fetch snapshot/revision and reconcile missed events; never rely on socket delivery as durable storage.

## 7. Call lifecycle and persistence
Authoritative online states: CREATED -> RINGING -> CONNECTING -> ACTIVE -> RECONNECTING -> ACTIVE; terminal ENDED, REJECTED, CANCELED, MISSED, FAILED. Group participants have separate invited/ringing/joining/connected/left/declined state. First accepted device wins atomically, others receive answered-elsewhere; simultaneous invites resolve deterministically; terminal states cannot resurrect. Suggested defaults: 30s ring timeout, 20s setup timeout, 30s reconnect grace; configurable. Handle late acceptance, cancel/accept race, duplicate hangup, server restart, expired pushes, logout, host app crash and permission denial. Online call state remains authoritative on server, local calls on mutually authenticated peers. Local and online records carry distinct mode and immutable UUID; sync local history only with explicit host consent, never replay as new invite.
Tables: tenants(id,status,policy), applications(id,tenant_id,credential_hash), devices(id,tenant_id,external_user_id,platform,push_token,last_seen,revoked_at), calls(id,tenant_id,initiator_id,kind,mode,topology,state,revision,created_at,answered_at,ended_at,end_reason), call_participants(id,tenant_id,call_id,user_id,device_id,role,state,joined_at,left_at), call_events(id,tenant_id,call_id,revision,type,actor_id,created_at), idempotency_keys(tenant_id,actor_id,key,result,expires_at), outbox(id,tenant_id,type,payload,attempts,next_attempt_at), webhook_subscriptions(id,tenant_id,url,secret_ref,status). Unique tenant+call+revision; tenant+user+device indexes; composite FK/ownership constraints; UTC timestamps; migration rollback plan. Redis stores short TTL presence, room routing, leases and rate limits, never sole durable history. Do not persist SDP, ICE IPs, media or raw tokens by default. Define retention/deletion policies.

## 8. Media implementation
P2P: capture permission and media only after user action/acceptance; exchange SDP offer/answer and trickle ICE; buffer candidates until remote description; handle glare via perfect negotiation pattern or deterministic offerer; ICE restart on network changes, bounded retries and TURN fallback. Use Opus audio and negotiated compatible video codecs; verify hardware and browser support. Adaptive bitrate, echo cancellation, noise suppression, camera/screen track replacement and audio-only fallback. Close tracks, PC, timers and listeners on terminal state. Use getStats for RTT, jitter, packet loss, bitrate and connection candidate type; no sensitive candidate addresses in logs.
SFU: one router per room initially, workers sized from measured CPU and room placement; separate send/receive transports, authenticated DTLS connect, producer/consumer lifecycle, capability checks, pause/resume and explicit room cleanup. Use simulcast only where supported. Limit room size, producers and bitrate; avoid mesh for large groups. Do not migrate an active P2P call to SFU silently: initially create group call explicitly, later design negotiated upgrade. Recover room/worker failure via rejoin, not pretend seamless failover. Verify mediasoup-client React Native setup including registerGlobals before Device initialization. TURN: self-host Coturn, ephemeral HMAC credentials, TLS option, public IP/NAT configuration, UDP/TCP fallback, quotas, no open relay, restrict prohibited peer ranges. Do not treat STUN as a relay.

## 9. Security and privacy gates
Use TLS, strict origins, schema limits, replay protection, tenant quotas, rate limits and abuse controls. Token rotation/revocation, device binding, authorization on every signaling and media control action. Encrypt credentials and push tokens at rest; redact tokens, SDP, candidate IPs and keys. Signed webhooks with timestamp, event ID and retry/idempotency; protect against SSRF (destination validation, private address blocking, revalidation on DNS/redirect), rotate secrets. Verify media peer identity using authenticated signaling and bound DTLS fingerprints; standard WebRTC DTLS-SRTP secures transport, not identity by itself. TURN relays encrypted media. SFU terminates transport encryption; group E2EE requires separately reviewed frame encryption, authenticated group key distribution/rotation, participant removal and native/browser support. Do not invent cryptography. No E2EE marketing or production release of a private group-call mode until verified; if unsupported expose clearly labeled transport-encrypted mode only with host approval. No recording by default. Threat model includes stolen tokens, malicious tenant, replay, impersonation, TURN abuse, SFU compromise and offline MITM. Dependency/license review, SBOM, secret scanning and security review required.

## 10. Mobile and local connectivity
Android: runtime microphone/camera and notification permissions, self-managed Core-Telecom or supported ConnectionService integration, foreground service rules and audio focus; account for OS versions, OEM power restrictions and permission denial. iOS: CallKit, PushKit VoIP notifications reported promptly to CallKit, APNs credentials, audio session interruptions and background policies; no guarantee of wake after force quit. Host-specific push credentials configured per app, server adapter dispatches minimal expiring invite ID; client fetches authorized state before connecting. Browser: secure context, user gesture/autoplay and device permission handling; no guaranteed background calls. Test locked, foreground, background and terminated cases with supported OS behavior documented. Bluetooth headset is audio routing, not Bluetooth peer media.
Offline: inject V2 transport or standalone LAN discovery/signaling adapter; LAN/hotspot peers must be routable and explicitly consent, verify cached device keys or QR/safety code out of band, authenticate invitation and bind identity to SDP fingerprint. Use host ICE candidates with no external STUN/TURN in local-only mode; no cloud push, DNS/API or online token refresh needed for local sessions. Offline authorization uses valid pre-established trust with bounded expiry; unknown peers need explicit verification; no bypass of block policies cached locally. Handle AP isolation, local network permissions, hotspot changes and incompatible Wi-Fi Direct; fail clearly, no automatic internet fallback. Local-only calls initially foreground, 1:1 only. Provide same-LAN physical-device test with WAN disconnected and backend stopped; verify no internet traffic from calling subsystem. Offline history stored via adapter (SQLite on mobile), optionally synchronize metadata after user/host approval.

## 11. Deployment, performance and observability
Local setup without Docker: install supported Node/npm, PostgreSQL, Redis and Coturn; run migrations, seed demo, run server and media worker separately, launch web/mobile demos. Provide cross-platform npm scripts and Linux instructions; native SFU build prerequisites documented, Linux production baseline. Optional Compose for all services, no hardcoded credentials. Example configurable ports: API 5100, media RPC private 5101, TURN 3478/5349, SFU UDP range 40000-49999; verify conflicts/firewall/public advertised addresses. Reverse proxy HTTPS/WSS, do not proxy UDP media through HTTP. Env: DATABASE_URL, REDIS_URL, TOKEN_SIGNING_KEY reference, TURN_SHARED_SECRET reference, TURN_URLS, MEDIA_RPC_URL/credential, MEDIA_LISTEN_IP, MEDIA_ANNOUNCED_ADDRESS, PORT, allowed origins, per-app push configuration. Provide health/readiness, graceful shutdown/drain, migration and backup/restore; run under non-root users. Multiple Socket.IO instances require Redis adapter and sticky routing if polling enabled; durable state in DB, worker room affinity and leases. Monitor call setup latency/success, disconnect reasons, ICE/TURN ratio, relay bandwidth, SFU CPU, event lag, push success, tenant quota; structured Winston logs and Prometheus metrics with low-cardinality labels.
Proposed test targets (not guarantees): controlled same-region lab p95 invite ack <500ms, p95 setup after accept <5s, 30-minute 1:1 and 8-person call without resource leaks, 100 concurrent signaling clients, zero cross-tenant data leakage. Benchmark direct and forced relay, publish hardware/network/codec/bitrate and actual values; capacity and production SLA remain owner decisions.

## 12. Implementation sequence and acceptance
C0 compatibility spike: inspect references, resolve exact dependency versions, verify RN WebRTC and SFU build on target platforms, license report, threat model, decision records. C1 standalone server/protocol: tenant authentication, migration, state machine, REST/socket contracts, demo token issuer; tests prove tenant isolation and race handling. C2 SDKs + P2P: two independent web clients and Android/iOS physical phones call, reject, end, reconnect; force TURN relay on separate networks and inspect stats. C3 platform lifecycle: incoming calls, permission denial, native UI, audio routes, push expiration and multi-device acceptance; document unsupported OS states. C4 group SFU: 3 then 8 participants, join/leave, mute, screen share where supported, bandwidth/load and worker failure; encryption gate as above. C5 local Wi-Fi: WAN and backend disabled, verified identity, calls over LAN/hotspot, loss/reconnect; Wi-Fi Direct only if supported, no external dependencies. C6 packaging/integration: npm pack SDKs, install in clean external host with unrelated identity system, demonstrate API-only integration, signed webhooks and optional UI. C7 production readiness: security tests, load report, observability, backup restore, release notes, deployment both with and without Docker. C8 messaging migration: adapter mapping existing user IDs/call history, feature flag and rollback; remove LiveKit only after parity, no impact to V1/V2 messaging. Record each milestone in IMPLEMENTATION_STATUS.md; do not claim device or network tests passed without evidence.

## 13. Definition of done and Codex operating rules
All code/config/tests/docs under calling-system/; no edits elsewhere except separately approved integration. npm ci, lint, unit, integration and contract tests pass in CI; real browser media E2E and physical device matrix documented; no placeholders in production paths. Unit: transition/race, dedup, token, adapter contracts, cleanup. Integration: Postgres/Redis, REST/socket membership, TURN auth, SFU ownership, webhooks replay/SSRF, restart. E2E: online direct/relay, 1:1 and group, offline Wi-Fi, blocked user, expired token, denied permissions, multi-device, loss, teardown, separate host. Include README quickstart, troubleshooting, OpenAPI/AsyncAPI, integration samples, package API docs, diagrams, license notices, migration notes and manual verification report. Use .env.example only; no credentials. Avoid unrelated refactors. Implement incrementally; inspect existing directory before creating, never overwrite user files, keep commits scoped. If credentials, hardware, dependency compatibility or security requirements block a gate, record exact blocker and reproducible steps; do not fake success. Ask owner approval before material technology substitutions or enabling non-E2EE group mode.

## 14. Verified technical references and unresolved decisions
WebRTC peer connection and TURN: https://webrtc.org/getting-started/peer-connections
Mediasoup React Native: https://mediasoup.org/documentation/v3/mediasoup-client/react-native/
Mediasoup API: https://mediasoup.org/documentation/v3/mediasoup-client/api/
Android Telecom: https://developer.android.com/develop/connectivity/telecom
Apple CallKit: https://developer.apple.com/documentation/callkit/making-and-receiving-voip-calls
Apple PushKit: https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit
Open decisions: SDK namespace, public domain, deployment sizing, target OS minimums, host identity policy, call retention, push credentials, group E2EE support, SFU build compatibility and Wi-Fi Direct interoperability. No implementation or physical device testing is represented by this specification.
