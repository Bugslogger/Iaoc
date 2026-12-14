# Calling system implementation status

Updated 14 December 2026. The calling system is an independent project; the messaging application is not modified by this work.

| Milestone | Status | Evidence and next step |
|---|---|---|
| C0 compatibility spike | In progress | Reference SHAs, initial dependency/license findings and threat model in `docs/`; mediasoup worker/Opus router smoke test passed on Windows with Node 22.22.2. Native builds, RN integration, Linux worker and devices remain unverified. |
| C1 standalone server/protocol | Started, incomplete | Added server-only tenant/application API key issue, authentication, revocation and a protected identity endpoint. Token exchange, operator provisioning API, endpoint scopes/rate limits, application-level tenant checks for calls, event-specific schemas, signaling and race tests remain. |
| C2 SDKs and P2P | Not started | Requires web and physical mobile calls and forced TURN tests. |
| C3 platform lifecycle | Not started | Native incoming calls, permissions, push, audio routing and multi-device tests. |
| C4 group SFU | Not started | Room/media lifecycle, 3/8-device tests and separately reviewed group encryption gate. |
| C5 local Wi-Fi | Not started | Authenticated offline signaling and WAN-disconnected physical-device tests. |
| C6 packaging/integration | Not started | Package and install SDKs in a clean external host. |
| C7 production readiness | Not started | Security, load, operations and deployment evidence. |
| C8 messaging migration | Not started | Separate integration approval, parity, feature flag and rollback required. |

No calling service, production authorization, or media encryption is implemented or claimed. OS floors, SDK namespace, host policy, group encryption, and other decisions remain open in the specification.

## Verification evidence

- Windows, Node 22.22.2: `npm ci --no-audit` passed; `npm test` passed (five tests including the worker/router smoke test).
- `npm audit --omit=dev`: zero reported vulnerabilities for the current spike dependency tree at time of check; this is not a full license or security review.
- Protocol and SDK-core workspaces: `npm test` passed 5 tests on Node 22.22.2, including the worker test, envelope checks, and snapshot ordering/terminal-state checks. Generic schema validation is not authorization or event-specific payload validation.
- C1 schema verification: on PostgreSQL 16.3, `npm run migrate` succeeded twice and `npm test` passed all 8 tests with `CALLING_TEST_DATABASE_URL` set, including a cross-tenant foreign-key rejection. The temporary cluster was stopped and retained in the OS temp directory. This does not prove application-level tenant isolation or race handling.
- API key migration and integration checks: isolated PostgreSQL 16.3; migrations applied; test suite passed 9 tests including authentication, tampering, cross-tenant revocation and revoked-key rejection. API keys do not yet issue calling tokens or enable calls. See `docs/api-keys.md`.
- React demo: `npm run demo:build` passed; dev server returned HTTP 200 and proxied `/health/live` returned `ok` against a local API process. Camera/microphone access and rendering have not been verified in a real browser; no calling functionality is claimed. Liveness does not check database readiness.
- Active system default Node is 20.20.2, below mediasoup 3.34.1's Node 22 requirement; use an installed supported Node version explicitly.
- React Native WebRTC and mediasoup-client integration, Android/iOS builds, media transport, device tests and Linux deployment remain outstanding. macOS/Xcode and physical devices are not available on this host.
- `adb devices -l` found no attached Android device. WSL lists only the Docker Desktop distribution; no general-purpose Linux build environment was verified.
