# Independent calling system

This is a separate calling project governed by [CODEX_CALLING_SYSTEM.md](CODEX_CALLING_SYSTEM.md). C1 implements a standalone online 1:1 control plane: tenant/application authentication, scoped calling tokens, transactional call state, REST and Socket.IO signaling. C2 adds headless web/RN SDK source, a real browser P2P demo and a mobile demo scaffold; physical-phone and separate-network acceptance remains incomplete. It has no runtime dependency on the messaging application or LiveKit. See [C2 setup and limits](docs/c2.md).

Use Node 22.13+ within the declared engine range. Follow [C1 local setup, authorization and protocol](docs/c1.md). With a dedicated PostgreSQL `DATABASE_URL` in your ignored `.env` and Redis running locally:

```text
npm ci
npm run setup:local
npm run migrate
npm start
```

Run `npm run lint`, `npm test`, `npm run test:contract` and `npm run demo:build`. Required database/Redis acceptance uses `npm run test:integration` and fails without explicit test connection URLs; see the C1 guide. The suite also creates a mediasoup worker and Opus router, then closes both. It does not connect media callers, verify codecs on devices or prove React Native compatibility. See [implementation status](IMPLEMENTATION_STATUS.md), [compatibility](docs/compatibility.md), and [security](docs/security.md).

The initial C1 schema can be applied to a dedicated PostgreSQL database by setting `DATABASE_URL` and running `npm run migrate`. The database isolation test runs only when `CALLING_TEST_DATABASE_URL` points to a migrated, disposable test database; otherwise it is skipped. The migration is forward-only: before applying it to any non-disposable environment, take and verify a backup; rollback requires restoring that backup. Do not point it at the messaging application's database.

Application API keys are described in [API key setup](docs/api-keys.md). Operators can provision applications through the protected API; host backends exchange their application credential for scoped user/device tokens. See the [OpenAPI](docs/openapi.yaml), [AsyncAPI](docs/asyncapi.yaml), and C1 guide before integration.

For the local Alice/Bob browser calling demo, run `npm run demo:setup`, then `npm start`, `npm run demo:backend` and `npm run demo:web` in separate terminals. Follow [Calling Lab setup](docs/c2.md) for direct/TURN routes, SDK APIs and the mobile demo. Same-host synthetic-media tests do not prove physical-device or separate-network behavior.
