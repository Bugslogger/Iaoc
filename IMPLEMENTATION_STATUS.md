# Calling system implementation status

Updated 14 December 2026. The calling system is an independent project; the messaging application is not modified by this work.

| Milestone | Status | Evidence and next step |
|---|---|---|
| C0 compatibility spike | In progress | Reference SHAs, initial dependency/license findings and threat model in `docs/`; mediasoup worker/Opus router smoke test passed on Windows with Node 22.22.2. Native builds, RN integration, Linux worker and devices remain unverified. |
| C1 standalone server/protocol | Implemented; local acceptance passed | Scoped signed user/device sessions, operator provisioning, deny-by-default pair policy, device revocation, REST call/history/actions, Socket.IO command schemas and targeted signaling, transactional race/idempotency handling, metadata outbox, Redis limits/presence/replay/lease, timeouts and restart recovery. PostgreSQL/Redis integration acceptance: 18 passed, zero skipped. Contracts and CI workflow added; remote CI execution remains unverified. See `docs/c1.md`. |
| C2 SDKs and P2P | Not started | Requires web and physical mobile calls and forced TURN tests. |
| C3 platform lifecycle | Not started | Native incoming calls, permissions, push, audio routing and multi-device tests. |
| C4 group SFU | Not started | Room/media lifecycle, 3/8-device tests and separately reviewed group encryption gate. |
| C5 local Wi-Fi | Not started | Authenticated offline signaling and WAN-disconnected physical-device tests. |
| C6 packaging/integration | Not started | Package and install SDKs in a clean external host. |
| C7 production readiness | Not started | Security, load, operations and deployment evidence. |
| C8 messaging migration | Not started | Separate integration approval, parity, feature flag and rollback required. |

The C1 signaling/control plane is implemented locally; real media calling, production readiness and media encryption support are not claimed. C2–C8 remain outstanding. OS floors, SDK namespace, production host policy, group encryption and other decisions remain open in the specification.

## Verification evidence

- C1, Windows / Node 24.15.0 / PostgreSQL 18.1 / Redis 7.4 container: applied migrations 001–003 to the dedicated local `calling_system` database and separately to `calling_system_test`. The integration runner now requires both explicit test service URLs. `npm run test:integration`: 18 passed, zero failed/skipped, covering token audience/algorithm/expiry/revocation, default denial, REST/socket membership and tenant/application isolation, device ownership, acceptance/cancel/reciprocal-invite races, durable deduplication, terminal protection, targeted non-persistent SDP, answered-elsewhere, runtime policy changes, refresh/resume, restart/reconnect deadlines, outbox retries, limits and lease ownership.
- C1 local runtime: generated ignored development signing/operator secret files without exposing them, verified an isolated demo CLI token, and observed `GET /health/ready` return HTTP 200 at port 5100. Redis container `iaoc-c1-redis` binds only `127.0.0.1:6381`; initial image digest `sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe`. Current server uses a single-instance renewable lease; multi-instance fanout is not implemented.
- Final local C1 checks: `npm test` passed all 29 tests with zero failures/skips using the dedicated test database/Redis configuration. `npm run lint`, `npm run test:contract` (one contract check) and `npm run demo:build` passed. OpenAPI/AsyncAPI and local setup/protocol semantics are documented in `docs/c1.md`. A CI workflow was added; no remote CI run is claimed.
- C1 limitations and release blockers: real P2P/SFU/TURN relay, native/offline, group encryption, push and webhook delivery remain their later gates. Production key rotation with overlapping keys, retention/deletion automation, security review and multi-instance deployment remain C7. `npm audit --omit=dev` reports two moderate entries for Sequelize and its `uuid` dependency (GHSA-w5hq-g745-h8pq); no incompatible downgrade was applied. The ORM is not used by the current parameterized `pg` control-plane path, but remains in the dependency tree and must be reviewed before production.
- Clean install: `npm ci --no-audit --no-fund` passed in an ignored isolated project copy under `.verification/` (248 packages). A prior root attempt encountered Windows `EPERM` on the running Vite native module; `npm install --no-audit --no-fund` restored the working directory's dependencies, and its complete test/lint/build checks passed afterward. The web dev server remained reachable at port 5173. Stop active dev processes before a future root `npm ci` on Windows.

- Web demo appearance: replaced light surfaces with a dark palette, muted green accents, visible keyboard focus and dark native control styling. This appearance change adds no calling capability.

- User browser verification, 14 December 2026: supplied screenshot shows the web demo rendering a live local camera preview and a passed server liveness check for `127.0.0.1:5100`. Microphone audio, stop-preview device release, peer calling, signaling, TURN and network media remain unverified. This evidence does not complete C1 or C2.

- Local configuration fix: server startup, migrations and API-key CLI entry points load the project-root `.env` using Node's built-in loader; existing process environment variables take precedence. On Node 24.15.0, verified a read-only connection to the local `calling_system` database and server startup/liveness on a temporary port. `npm test`: 7 passed, 2 database integration tests skipped because `CALLING_TEST_DATABASE_URL` was unset. No migrations were applied by this verification.

- Windows, Node 22.22.2: `npm ci --no-audit` passed; `npm test` passed (five tests including the worker/router smoke test).
- `npm audit --omit=dev`: zero reported vulnerabilities for the current spike dependency tree at time of check; this is not a full license or security review.
- Protocol and SDK-core workspaces: `npm test` passed 5 tests on Node 22.22.2, including the worker test, envelope checks, and snapshot ordering/terminal-state checks. Generic schema validation is not authorization or event-specific payload validation.
- C1 schema verification: on PostgreSQL 16.3, `npm run migrate` succeeded twice and `npm test` passed all 8 tests with `CALLING_TEST_DATABASE_URL` set, including a cross-tenant foreign-key rejection. The temporary cluster was stopped and retained in the OS temp directory. This does not prove application-level tenant isolation or race handling.
- API key migration and integration checks: isolated PostgreSQL 16.3; migrations applied; test suite passed 9 tests including authentication, tampering, cross-tenant revocation and revoked-key rejection. API keys do not yet issue calling tokens or enable calls. See `docs/api-keys.md`.
- React demo: `npm run demo:build` passed; dev server returned HTTP 200 and proxied `/health/live` returned `ok` against a local API process. Camera/microphone access and rendering have not been verified in a real browser; no calling functionality is claimed. Liveness does not check database readiness.
- Historical C0 environment used default Node 20.20.2; the current verified runtime is Node 24.15.0. Current engine floor is Node 22.13 due to tooling; use a supported LTS within `package.json`'s range.
- React Native WebRTC and mediasoup-client integration, Android/iOS builds, media transport, device tests and Linux deployment remain outstanding. macOS/Xcode and physical devices are not available on this host.
- `adb devices -l` found no attached Android device. WSL lists only the Docker Desktop distribution; no general-purpose Linux build environment was verified.
