# Messaging Platform — Codex implementation specification

Version 1.1 | 14 December 2026 | Project requirements and engineering handoff

## 1. Mission and binding decisions
Build an independently branded WhatsApp-like messaging platform for Android and iOS, with a Node.js backend. Do not integrate with or impersonate WhatsApp. Deliver an offline-first, secure, reliable product through incremental working releases. Web and admin applications follow later; do not let them block mobile delivery.

Mandatory: JavaScript application source only (.js/.jsx); no TypeScript source or tsconfig. Native Swift/Kotlin/C++ and SQL/configuration files are permitted where technically required. Use npm and committed lockfiles. Follow the supplied repositories' architecture rather than substituting unrelated frameworks. Do not introduce NestJS, Prisma, Zustand or a microservice architecture without approval.

Reference repositories (inspect before scaffolding; record exact commit SHA in docs):
- Backend: https://github.com/Bugslogger/nodejs-file-structure — main
- Frontend: https://github.com/Bugslogger/react-file-structure/tree/2026/react-tailwind — 2026/react-tailwind

Use the references for conventions, not as blindly trusted production code. Check licenses before copying source; if unclear, reproduce the architecture independently. Preserve existing work in the target repository. Never force-push, delete unrelated code, commit credentials, or modify the reference repositories.

Nearby Bluetooth and offline Wi-Fi messaging are mandatory; section 14 defines transport selection, security, native feasibility and acceptance requirements.

## 2. Technology baseline
| Area | Selection |
|---|---|
| Mobile | React Native CLI, JavaScript, Metro, NativeWind/StyleSheet, React Navigation |
| Frontend state | Redux Toolkit, React Redux, TanStack Query, Axios, Formik, Yup |
| Local storage | SQLite with reviewed encryption-at-rest integration; Keychain/Keystore |
| Backend | Node.js supported LTS, Express, Sequelize, PostgreSQL, Socket.IO |
| Infrastructure | Redis, BullMQ, S3-compatible storage (MinIO locally), Docker, Nginx |
| Calls | WebRTC via LiveKit; TURN where required; native incoming-call integrations |
| Security | Reviewed Signal Protocol implementation, JWT access tokens, rotating refresh tokens, TLS |
| Notifications | FCM and APNs; platform-appropriate VoIP notifications |
| Web/admin | React, Webpack, Tailwind CSS, Redux Toolkit; future phase |
| Quality | ESLint, Prettier, JSDoc, Jest, Supertest, native E2E framework, OpenAPI |
| Observability | Winston, Morgan with redaction, metrics, Prometheus/Grafana |

Pin mutually compatible versions after checking official documentation, native build requirements and licenses. Verify React Native New Architecture compatibility, iOS and Android SDK requirements, NativeWind/Tailwind pairing, encryption and call SDKs in a proof of concept. Do not assume npm library availability or replace reviewed cryptography with a custom algorithm. Record an ADR for deviations. Existing web template has mixed Tailwind generation dependencies; select one compatible version family.

## 3. Repository and ownership
```text
messaging-platform/
  mobile/                 # React Native CLI project
  backend/                # Express application and workers
  web/                    # Later: linked-device client
  admin/                  # Later: restricted operations console
  shared/                 # JS schemas, event names, utilities
  infrastructure/         # docker, nginx, livekit, monitoring
  docs/                   # architecture, API, ADRs, security, runbooks
  .github/workflows/
  docker-compose.yml
  AGENTS.md
  README.md
```
Backend structure: retain app.js (configure Express) and server.js (start HTTP, Socket.IO and lifecycle). Use existing layered naming, adding directories only where needed.
```text
backend/
  config/                 # db.config.js, server.config.js, redis, storage
  controllers/            # auth.controller.js, message.controller.js, etc.
  middleware/             # auth, verify, error, permission, validate, rate-limit
  models/                 # db.connect.js, index.js, *.model.js
  routes/                 # index.js, auth.routes.js, message.routes.js, etc.
  services/               # *.service.js: shared business logic
  validators/             # *.validator.js
  websocket/
    index.js
    middleware/
    events/               # connection.js, message.js, receipt.js, call.js
  queues/                 # *.queue.js
  workers/                # *.worker.js
  process.events/         # uncaughtException.js, unhandledRejection.js, signals
  utils/helpers/
  utils/load.events/
  utils/logger/
  view/email-templates/
  view/html/
  constants/
  migrations/
  seeders/
  script/
  tests/{unit,integration,e2e}/
  app.js
  server.js
  dockerfile
  .env.example
  package.json
```
Mobile structure follows the frontend reference; preserve view, redux, routes, api, utils and style conventions. No browser-only libraries in mobile.
```text
mobile/
  android/
  ios/
  src/
    api/                  # api.functions.js, axios.config.js, endpoints.js
    assets/               # images, icons, fonts, sounds
    components/           # Button, input, avatar, chat, calls, modal, wrappers
    hooks/                # useReactQuery.js, useValidateUser.js, useMessages.js
    redux/                # reducer.js, store.js, slices/
    routes/               # app-router.jsx, routes.js, auth/stack/tab routes
    services/             # encryption, sync, storage, media, call, notification
    database/             # db.connect.js, migrations, repositories, schemas
    websocket/            # index.js, events/
    style/                # colors.js, theme.js, global.css if supported
    utils/                # app.config.js, api.config.js, constant.js, helpers
    view/                 # onboarding, login, otp, chats, conversation, groups,
                          # calls, status, profile, privacy, settings, devices
    test/
    app.js
  index.js
  app.json
  babel.config.js
  metro.config.js
  package.json
```
REST routes and socket handlers authenticate, validate and delegate to shared services. Services own business rules and transactions; models own persistence. Use a single socket lifecycle owner. SQLite is local message source of truth; Redux stores session/UI state, TanStack Query handles appropriate server data. Do not duplicate full message history in Redux or Query cache.

## 4. Functional requirements and release scope
| ID / phase | Required behavior |
|---|---|
| F01 / P1 | Phone E.164 signup/login, OTP resend/expiry/rate limits, profile, device identity, refresh/revoke sessions, account deletion |
| F02 / P1 | Client identity keys, public prekey registration, encrypted direct chat, contact lookup with consent, block/unblock |
| F03 / P1 | Chat list, unread count, text, emoji, reply, delivery/read receipts, typing, reconnect, pagination, offline outbox |
| F04 / P2 | Groups, roles, invite/remove/leave, name/photo, membership and key rotation, reactions, edit/delete, forward |
| F05 / P2 | Encrypted images, video, documents, audio notes, thumbnails, download controls, optional location sharing |
| F06 / P2 | Notifications, privacy settings, online/last seen, mute, archive, pin, disappearing messages, local search |
| F07 / P3 | One-to-one voice/video, group calls, incoming call UI, ringing, accept/decline, mute, camera/speaker, call history |
| F08 / P4 | Status/stories with 24-hour expiry, viewer privacy, communities, channels with clearly documented privacy model |
| F10 / P1N | Bluetooth-only nearby encrypted direct messaging without internet or backend; see section 14 |
| F11 / P1N | Offline Wi-Fi nearby encrypted direct messaging; see section 14 |
| F12 / P2 | Nearby encrypted media and resumable attachments; see section 14 |
| F09 / P4 | Linked devices, secure provisioning/revocation, encrypted backup/restore, web client, restricted admin |

Screens: onboarding/permissions, phone input, OTP, profile setup, chat list, conversation, contact picker, group details, media viewer, call log, incoming/active call, status, settings, privacy, security, linked devices, backup, report/block. Provide loading, empty, error, offline and permission-denied states; accessibility labels, large text, dark/light themes, localization-ready strings. Use virtualized message lists, cursor pagination, keyboard-safe layouts and retry UI. Do not copy WhatsApp brand assets.

## 5. Data model and persistence
Use PostgreSQL migrations (not auto-sync in production), UUID identifiers, UTC timestamps and explicit foreign keys. Store ciphertext, not private message bodies. Suggested schema; refine via ADR and reviewed protocol requirements.
| Table | Core fields / constraints |
|---|---|
| users | id, phone_e164 unique, display_name, avatar_ref, privacy_settings, created_at, deleted_at |
| devices | id, user_id FK, public_identity_key, status, last_seen_at; device revocation |
| sessions | id, device_id FK, refresh_hash, expires_at, revoked_at, token_family |
| otp_challenges | id, phone reference, protected verifier, attempts, expiry, consumed_at; TTL cleanup |
| prekeys | device_id, key_id, kind, public_key, signature; unique(device_id, key_id, kind) |
| contacts / blocks | owner_id, target_id; unique pair; block enforcement on server |
| conversations | id, type, creator_id, next_sequence, created_at |
| conversation_members | conversation_id, user_id, role, joined_seq, left_seq; membership authorization |
| messages | id, conversation_id, sender_device_id, client_message_id, seq, kind, created_at, expires_at; unique(sender_device_id, client_message_id), unique(conversation_id, seq) |
| message_envelopes | message_id, recipient_device_id, ciphertext, protocol_header; unique pair |
| message_receipts | message_id, device_id, delivered_at, read_at; unique pair; monotonic state |
| media | id, owner_id, object_key, encrypted_size, upload_state, expiry; no plaintext key |
| calls / call_participants | call_id, conversation_id, state, participant/device, joined/left timestamps |
| statuses / status_views | owner, encrypted payload/ref, audience, expiry; unique viewer pair |
| outbox_events | id, type, aggregate_id, payload, attempts, published_at; transactionally inserted |
| reports / audit_events | reporter, target, reason, consented evidence reference, action; access restricted |

Indexes: membership by user; messages by (conversation_id, seq DESC); pending envelopes by recipient device and message; expiry and outbox pending indexes. Define retention per category; delete expired data and orphaned objects. Use transaction boundaries for membership changes, sequence allocation and message/outbox insertion. Redis is ephemeral cache/presence, not authoritative message storage. SQLite stores conversation/message projections, outbox, sync cursors and local receipt state; secrets stay in protected native key storage, not plain Redux or AsyncStorage.

## 6. API contract (v1)
Base /api/v1. JSON responses: { data, meta } or { error: { code, message, requestId } }. Use bearer access token, validated device session, request IDs, bounded bodies, cursor pagination and explicit authorization. HTTP 400/401/403/404/409/413/429/503 as appropriate. Do not expose stack traces or OTP/account enumeration. Publish OpenAPI with request/response schemas.
| Method and path | Purpose |
|---|---|
| POST /auth/otp/request, /auth/otp/verify | Challenge and consume OTP; return device session on verification |
| POST /auth/refresh, /auth/logout | Rotate refresh token / revoke current session |
| GET/PATCH /users/me | Read/update profile and privacy |
| DELETE /users/me | Account deletion workflow |
| GET /devices; DELETE /devices/:id | List/revoke owned devices |
| POST /contacts/discover | Consent-based bounded discovery |
| POST/DELETE /blocks/:userId | Block/unblock |
| PUT /keys/bundle; GET /keys/bundle/:userId | Publish public keys / authorized atomic prekey claim |
| GET/POST /conversations | Paginated chats / create direct or group chat |
| GET /conversations/:id/messages | Authorized ciphertext history by cursor |
| POST /conversations/:id/messages | Durable send, same semantics as socket |
| POST/DELETE /conversations/:id/members/:userId | Group admin membership actions |
| POST /media/uploads; POST /media/:id/complete | Authorized encrypted upload grant and finalize |
| GET /media/:id/download | Short-lived authorized download grant |
| GET /sync?cursor=... | Device-scoped incremental events, cursor and hasMore |
| POST /calls; POST /calls/:id/token | Start call / scoped LiveKit token |
| POST /statuses; GET /statuses | Publish and fetch authorized status updates |
| POST /reports | User-initiated report with explicit evidence consent |

Use idempotency identifiers for retriable mutations, per-device authorization and strict schemas. REST and Socket.IO share validation and services. Contract examples in docs/api and shared JS schemas must match implementation; generate integration tests from key flows.

## 7. Socket.IO and reliable synchronization
Use authenticated handshake and session revocation checks. Join rooms only after server-side membership/device validation. Authoritative user identity comes from session, never client payload. All durable events have eventId, version, serverTime, and relevant sequence/cursor. Client requests include requestId. ACK schema: { ok, data } or { ok: false, error: { code, retryable } }.
| Direction / event | Contract |
|---|---|
| C→S message:send | conversationId, clientMessageId, kind, recipient envelopes, optional encrypted media refs |
| S→C message:new | messageId, conversationId, seq, authorized device envelope, createdAt |
| C→S message:delivered / message:read | messageId or authorized monotonic read cursor |
| S→C message:receipt | messageId, receipt state, authorized timestamp |
| Both typing:start / typing:stop | conversationId, short TTL; no persistence |
| S→C presence:update | userId, permitted status, optional lastSeen |
| Both call:invite / accept / decline / end | callId, authorized participant, state; idempotent transitions |
| S→C conversation:updated / device:revoked | Membership or device changes; enforce immediately |
| S→C sync:required | Trigger cursor-based recovery |

Send flow: encrypt on device, persist local pending entry, transmit with stable clientMessageId. Server validates session, membership, device envelopes and limits; transaction inserts message, per-device envelopes and outbox; ACK only after commit. Duplicate retries return the original result. Worker publishes; online recipients persist and decrypt locally before delivery ACK; offline recipients resume from cursor. Read receipt only when viewed and privacy allows. Merge events by ID/sequence; handle gaps, duplicates and out-of-order events. Use exponential backoff with jitter, capped retry and dead-letter monitoring. Socket.IO alone is not durable delivery. Redis adapter enables multi-instance fanout; if long polling enabled, configure sticky sessions. Recover missed events using DB-backed sync, not Redis pub/sub. Never promise exactly-once network delivery.

## 8. Security, encryption and privacy gates
Threat model: stolen access/refresh tokens, malicious group member, compromised server, unauthorized device, replay, contact enumeration, abusive uploads, spam, push leakage and lost devices. Require TLS, secure defaults, least privilege, CORS allowlist for web, rate limits per IP/device/account, validation, parameterized queries, bounded payloads, secret rotation, dependency scanning and redacted logs.

Use reviewed protocol/library bindings for identity keys, signed and one-time prekeys, session establishment, ratcheting and authenticated encryption. Verify licenses, platform support and interoperability with test vectors before messaging ships. Backend stores public bundles and encrypted envelopes only; never private keys, plaintext, media keys or decrypted backups. Provide identity verification/safety numbers, change warnings, replay protections, device revocation and secure key migration. Group encryption must use a reviewed design; membership changes rotate relevant keys and prevent access to future messages. History already received cannot be remotely erased. Do not invent cryptography or silently downgrade encryption. If integration cannot be validated, block release and document the dependency.

Encrypt attachments and thumbnails on sender before upload using reviewed AEAD design; keys conveyed inside encrypted message, with integrity and size validation on client. Server cannot scan encrypted plaintext; use quotas, metadata checks, user-initiated reporting and safe local file handling. Signed URLs require authorized membership and short expiry. E2EE calls through SFU require separate reviewed media E2EE/key management; transport encryption alone is insufficient. Status and channels require explicit audience/key and privacy decisions. Backup uses client-side encryption and recovery secret; server cannot recover forgotten secrets. Push contains opaque IDs or generic notice, not private message body. Notification previews generated locally according to OS/privacy settings.

OTP: use pluggable SMS provider, short expiry, capped attempts/resend, non-enumerating responses and protected verifier; test provider only in development. Use short-lived JWT access and hashed rotating refresh tokens, reuse detection, durable per-device sessions and revocation; Redis may accelerate checks but cannot be sole truth. Existing template's in-memory Map and Windows-only scripts are unsuitable for production. Logout current device by default; explicit logout all devices option. No real secrets in git, fixtures or logs. Admin cannot read encrypted conversations. Support data export/deletion, retention policy, consent, report/block and accessibility. Obtain jurisdiction-specific compliance review before launch.

## 9. Calls, media and notifications
Use LiveKit for media plane, Node.js for authorization and signaling; scope tokens to room, participant and expiry, validate signed webhooks, and reconcile call state. Define ringing → accepted → connected → ended; terminal declined/missed/failed; atomic first-answer wins across devices. Handle cancellation, network change, TURN fallback, permissions, audio focus, reconnect and resource cleanup. Integrate iOS CallKit and allowed VoIP push behavior plus Android native Telecom/foreground-service requirements; test locked/background/terminated scenarios subject to OS restrictions. No fake background calling claims.

Use direct encrypted object upload with size quotas, resumable transfers where feasible, timeout and orphan cleanup. Media processing of private payloads runs on client; server workers handle ciphertext bookkeeping only. FCM/APNs registration tied to device, revoke stale tokens, retry transient failures, avoid duplicate notifications and never treat push as reliable message transport.

## 10. Nonfunctional targets and verification
Proposed initial benchmark, not a WhatsApp-scale guarantee: 1,000 concurrent authenticated sockets, 100 committed sends/sec, 15-minute steady test on documented hardware; p95 durable send ACK <= 300 ms and online delivery <= 1 s on controlled regional network, excluding intentional offline users. Report error rate, p50/p95/p99, CPU, RAM, DB/Redis utilization; no lost committed messages in reconciliation. Baselines require owner approval and actual measurements.

Test unit services, auth and authorization, Zod/Yup schema edge cases, migrations, transactions and crypto known-answer tests; integration against real PostgreSQL/Redis/MinIO; socket reconnect/duplicates/gaps/multi-instance delivery; native E2E two accounts on two devices, offline restart, attachments, group membership changes, permission denial, token replay/revocation, lost key/reinstall, call timeout and background scenarios. Add malicious-client tests for cross-chat access, unauthorized room joins, IDOR, forged receipts and oversized uploads. Prove server logs/DB/object storage contain no private plaintext or keys. Run accessibility checks and release builds for both platforms. Security review and independent cryptographic audit required before public production launch.

## 11. Local development, CI and deployment
Provide README with prerequisites, exact setup commands, environment matrix, native build commands and troubleshooting. Root compose provides PostgreSQL, Redis, MinIO and optional LiveKit/TURN development profile; health checks, named volumes, local-only exposed ports, non-default credentials via environment. Example env names: PORT, DATABASE_URL, REDIS_URL, JWT_PRIVATE_KEY_PATH, JWT_PUBLIC_KEY_PATH, OTP_PROVIDER, SMS_API_KEY, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, FCM_CREDENTIALS_PATH, APNS_KEY_PATH. Validate configuration at boot. Never include live values. Use npm ci, npm run lint, npm test, npm run migrate, npm run dev, npm start; define scripts explicitly and make them cross-platform. Provide seed fixtures for synthetic users only.

CI: lint, unit/integration, migration smoke, dependency/secret scan, build Android and iOS on suitable runners, publish test reports. Production: TLS reverse proxy, non-root containers, graceful SIGTERM/drain, readiness/liveness, separate workers, managed backup/restore drills, deployment rollback, controlled migrations, log redaction. Alert on message outbox age, failures, disconnect spikes, queue backlog, DB health and OTP abuse. Horizontal scale only after measured bottlenecks; use sticky sessions if needed and Redis adapter. Define RPO/RTO with owner before production. No deployment to paid infrastructure or stores without authorization.

## 12. Implementation backlog and acceptance gates
| Milestone | Deliverable and acceptance |
|---|---|
| P0 foundations | Inspect templates and current repo; record SHA and licenses; JS scaffolds, CI, compose, migrations, OpenAPI skeleton; prove native builds and encryption/call library compatibility. |
| P1 private direct chat | Two registered devices exchange encrypted text; server only sees ciphertext; offline send/reconnect/restart works; duplicate send produces one logical message; receipts and block/privacy enforced. |
| P1N nearby messaging | After P1, implement Bluetooth and offline Wi-Fi direct messaging with real-device acceptance gates in section 14. |
| P2 groups/media | Membership changes enforce access/key rotation; encrypted attachments and voice notes round-trip; receipts/reactions/edits/deletes, notification privacy, failure recovery tested. |
| P3 calls | Two devices call on different networks; accept/decline/missed, audio/video controls, TURN and OS background behavior verified on real devices; media encryption reviewed. |
| P4 expansion | Status audience/expiry, linked device key handling, backup/restore, communities/channels, web/admin; access controls and privacy documented/tested. |
| Release hardening | Load benchmark, dependency review, threat model, independent crypto review, restore test, monitoring, Android/iOS release readiness, owner sign-off. |

Each milestone is a working vertical slice. Do not build all folders as empty placeholders; add files as features are implemented. Track requirement IDs in docs/IMPLEMENTATION_STATUS.md with status, evidence/test commands, known issues and next steps. Missing external credentials or platform tooling must be reported, not simulated as completed production functionality.

## 13. Instructions to Codex / definition of done
At the start: inspect the target repo and both reference trees, read package manifests and existing instructions, identify conflicts and produce a concise implementation plan. Create root AGENTS.md summarizing mandatory constraints and link this spec. Make small coherent changes; preserve user code. Implement P0 (including nearby feasibility in section 14), then P1 and P1N; run relevant tests after each change and report actual results. Do not perform unrelated refactors. Prefer ES modules where compatible; if existing backend uses CommonJS, preserve it consistently or document a migration. Keep shared contracts in plain JS; dependency internals may contain TypeScript but authored application source must not.

A task is done only if working implementation, migration/configuration, error handling, authorization, relevant tests, docs and verification evidence are present. Never claim tests passed if not run. Never ship TODO stubs as complete, insecure crypto fallback, test OTP bypass, hardcoded secrets or unreviewed production dependency upgrades. Explain blockers, assumptions and changed files in each handoff. For destructive operations, paid services, production deployment, new major frameworks or scope changes, obtain owner approval. 

Open decisions: app name/brand, SMS provider, cloud/region, retention, max group/media sizes, native crypto binding and licensing, OS support floor, scale/SLOs, channels privacy semantics, account recovery and store/legal review. Proposed defaults are architectural guidance, not confirmed vendor contracts. Implement provider abstractions and development-only fixtures while awaiting decisions. Do not delay safe foundation work.

Initial Codex prompt: “Read CODEX_SPEC.md and the two architecture references. Inspect the current repository, then implement milestone P0 and begin P1 only when its prerequisite checks pass. Use JavaScript only, React Native CLI, Node.js/Express, Sequelize/PostgreSQL and the supplied file conventions. Produce working code, tests, documentation and a factual implementation status. Do not alter the reference repositories or claim unverified security or platform support.”


## 14. Nearby messaging — Bluetooth and offline Wi-Fi (mandatory)

### 14.1 Scope and user experience
- F10 / P1N: Bluetooth-only direct text delivery between previously registered, trusted devices with no internet, backend or Wi-Fi connectivity. F11 / P1N: Wi-Fi-only direct text delivery on a shared LAN or hotspot without internet; Android Wi-Fi Direct additionally supports routerless connections. Cross-platform routerless Wi-Fi is a target subject to native capability verification, not a guaranteed feature.
- F12 / P2: resumable encrypted nearby attachments, voice notes and media; Bluetooth limits must be configurable, with larger transfers recommended over Wi-Fi. Nearby voice/video calls, multi-hop mesh, anonymous offline registration and offline group membership changes are outside this initial scope.
- Provide Nearby Devices view, opt-in discoverability with timeout, permission education, connection invitation/accept/reject, identity verification (QR or safety number), transport selector (Auto, Internet, Bluetooth only, Local Wi-Fi only), connection status, transfer progress, cancel/retry and blocked-peer controls. Both parties need the app and compatible devices. Default discovery off. Do not advertise phone numbers, persistent IDs, names or contact lists publicly.
- Auto uses an available authenticated route: internet first by default, then nearby Wi-Fi, then Bluetooth; explicit local-only modes must never fall back to internet or another radio without consent. If the platform cannot enforce a mode, show unsupported rather than mislabeling it. Retain unsent messages in the outbox. Never claim an internet connection merely because Wi-Fi is associated. Do not silently join networks or enable radios.
- Users initially register online and provision device keys. Already registered devices may communicate while offline using cached trusted identities and valid local sessions. First contact offline requires a reviewed authenticated key exchange with out-of-band QR/safety-number verification; otherwise refuse until online. No OTP bypass. Foreground nearby operation is the baseline; do not promise background discovery, lock-screen delivery or push notifications without platform tests.

### 14.2 Native transport architecture and P0 feasibility gate
- JavaScript owns UI, state, persistence orchestration and transport routing. Kotlin/Swift native modules own discovery, connections, permissions, radio-specific framing and lifecycle. Keep Node.js/Express, Sequelize and existing reference folder conventions unchanged. No TypeScript application source.
- Evaluate Google Nearby Connections (Android/iOS) for Auto nearby mode; it abstracts the underlying medium and may switch radios, so do not use it to claim Bluetooth-only or Wi-Fi-only unless the SDK demonstrably enforces that mode. Assess Google Play services availability, telemetry/privacy, licenses and SDK support. For explicit BLE implement or select reviewed compatible native central/peripheral APIs (Android BLE, Apple Core Bluetooth); prove both roles and bidirectional exchange across OS pairs. For explicit LAN use mDNS/Bonjour discovery plus authenticated TCP stream on the local interface. Android Wi-Fi Direct is an additional native adapter. Evaluate iOS peer-to-peer APIs separately; Apple Multipeer Connectivity alone does not establish Android interoperability. Never silently replace a failed adapter with a simulated transport.
- P0: build and test real Android↔Android, iOS↔iOS and Android↔iOS prototypes, BLE-only with Wi-Fi off and Wi-Fi-only with Bluetooth off where supported. Test Wi-Fi LAN/hotspot with WAN disconnected; Android routerless Wi-Fi Direct separately. Record OS/device versions, SDK licenses, permissions, background limits, measured throughput/range, capability matrix and blockers. No hardcoded range or bandwidth guarantees. Obtain owner approval for any unsupported mandatory pairing or scope reduction.
- Android: request version-specific Bluetooth scan/connect/advertise and nearby Wi-Fi permissions, legacy location where required, local network access where required, and socket permissions. iOS: Bluetooth and local network usage descriptions, Bonjour service declarations, relevant entitlements; request only necessary permissions at point of use. Handle revocation, airplane mode, radio changes, app suspension and process death. Use platform-compliant foreground services only when justified. No persistent unrestricted background scans.
- Add mobile/src/services/nearby.service.js, transport.service.js and mobile/src/services/transports/{internet,bluetooth,wifi-lan,wifi-direct,nearby-auto}.js as needed; mobile/src/hooks/useNearby.js; mobile/src/view/nearby/; mobile/src/components/nearby/; shared/nearby.protocol.js. Native module code lives in the existing android/ and ios/ trees. Maintain one transport owner; avoid duplicate sockets or state stores. Add native device integration tests and docs/architecture/nearby.md.
- Transport contract: capabilities(), discover(), stopDiscovery(), advertise(), stopAdvertising(), connect(peer), accept(), reject(), send(frame), disconnect(), subscribe(listener). Events: peer:found/lost, connection:requested/verified/closed, frame:received, transfer:progress/error. Return normalized errors (permission_denied, radio_off, unsupported, peer_unreachable, verification_failed, timeout, quota_exceeded). Explicit capability and active medium reporting; unknown medium must be shown as Nearby, not falsely labeled Bluetooth or Wi-Fi.

### 14.3 Protocol, persistence, security and synchronization
- Use a single canonical logical message and stable clientMessageId across all routes. Store sender device, recipient device, conversation ID, protocol version, message kind, authenticated encrypted envelope, logical ID and expiry metadata. Authenticate peer identity against trusted keys; connection pairing alone is not E2EE. Reuse the reviewed Signal-compatible session implementation; no homemade encryption or plaintext fallback. Persist ratchet state and ciphertext atomically as supported by the crypto library; reuse stored ciphertext for retries, never reuse nonces or independently reset ratchets. Encrypt attachments separately with reviewed authenticated encryption; send keys inside authorized envelopes.
- Frame protocol: version, frame type, transfer ID, bounded length, chunk index/count and authenticated payload; validate lengths before allocation. HELLO/capabilities, authenticated session establishment, envelope, durable ACK, read receipt, chunk/ACK, cancel and error. Negotiate limits; chunk for BLE MTU, use flow control, backpressure, timeouts, bounded reassembly, quotas and retry with jitter. Reject replay, tampering, malformed frames and unsupported versions. Encrypt metadata where feasible; no sensitive logging. No arbitrary file paths or executable payload processing.
- SQLite tables/migrations: nearby_peers (verified identity fingerprint, trust state, last seen), nearby_transfers (transfer ID, message ID, progress, expiry, encrypted temp reference), transport_attempts (message ID, route, state, retry), existing messages/outbox extended with peer-delivered/server-synced status. Use encrypted storage and transactional uniqueness on sender device + clientMessageId. Persist before displaying delivered; authenticate receipts and honor read-receipt privacy. Distinguish queued, peer delivered, server accepted, read and failed; server accepted is not proof of recipient delivery.
- On internet return, sender uploads the original authorized ciphertext/envelopes through existing message:send/API idempotency contract; server assigns authoritative sequence without creating a second logical message. Receiver reconciles by sender device + clientMessageId, merges authorized receipts and does not decrypt the same ratchet envelope twice. Server must verify membership, sender authorization and device status; never accept arbitrary peer history as authoritative. Add signed/authenticated peer receipt reconciliation only with reviewed protocol and server validation. Device-specific envelopes for other linked devices require appropriate keys. If upload rejected due to expiry, revocation or membership, retain local delivery record and show sync rejection; do not resurrect deleted messages. Offline revocations cannot be learned immediately: document residual risk, enforce cached block/revocation state, refresh on reconnect, define owner-approved trust validity window and fail closed when stale. Group membership/key changes remain online-authorized.
- Apply opt-in discovery, invitation rate limits, connection caps, local block checks, replay protection, identifier rotation, bounded transfer storage and cleanup on timeout/logout. No unsolicited auto-accept, public permanent device identifiers or automatic peer relaying. On logout stop discovery, close sessions and clear sensitive local keys/data per existing policy.

### 14.4 Milestones and acceptance criteria
- P0 extension: real-device transport feasibility and cryptographic session proof; record supported mode/pair matrix. P1N follows P1 private direct chat and precedes P2 media/group work. F10/F11 are mandatory; report unsupported OS combinations rather than pretending parity. P2 extends nearby media; preserve all original phases.
- Test two trusted devices with cellular data and WAN disabled, backend stopped: exchange text both directions in Bluetooth-only and Wi-Fi-only modes; verify no internet traffic and active route through instrumentation. Test same-LAN/hotspot, Android Wi-Fi Direct, cross-OS combinations and unsupported-state UX. Verify nearby discovery requires consent, wrong safety number fails, blocked peers cannot connect, denied permissions do not crash.
- Test dropped radio, app restart, partial frame, duplicate frame, reordered delivery, replay, corrupted ciphertext, storage full, revoked/expired cached trust, peer departure, transport switch and restored internet. One logical message and no duplicate notification after reconnect and server sync. No plaintext in logs, server or captured transport; no fabricated ACK. Read receipt only after display and permitted privacy. Existing internet delivery remains unchanged.
- P2 tests: encrypted file hash/size verified after decryption, pause/retry/resume/cancel, incomplete file cleanup, oversized payload rejected, BLE limits communicated. Test battery/thermal impact and resource bounds on real devices. Track F10–F12 in docs/IMPLEMENTATION_STATUS.md with device matrix, test evidence and known limitations. No completion claim based on emulator-only results.

Official technical references (verify SDK versions and availability during P0):
- Google Nearby Connections overview: https://developers.google.com/nearby/connections/overview
- Google iOS setup: https://developers.google.com/nearby/connections/swift/get-started
- Android Wi-Fi Direct: https://developer.android.com/develop/connectivity/wifi/wifi-direct
- Android local network permission: https://developer.android.com/privacy-and-security/local-network-permission
- Apple Multipeer Connectivity: https://developer.apple.com/documentation/MultipeerConnectivity

Open decisions: strict mode interoperability on target OS versions, Google dependency/telemetry acceptance, offline trust validity duration, attachment size and transfer quotas, foreground/background support. Validate these before production release; no mesh or offline calls are implied.
