# Independent calling system

This is a separate calling project governed by [CODEX_CALLING_SYSTEM.md](CODEX_CALLING_SYSTEM.md). C0 is a compatibility spike, not a working calling service or SDK. It has no runtime dependency on the messaging application or LiveKit.

Use a supported Node LTS version meeting mediasoup's Node 22 minimum. To run the isolated worker check after installing dependencies:

```text
npm ci
npm test
```

The tests create a mediasoup worker and an Opus-capable router locally, then close both; they also exercise initial protocol and client snapshot building blocks. They do not connect callers, verify codecs on devices, prove React Native compatibility, or establish security. See [implementation status](IMPLEMENTATION_STATUS.md), [compatibility](docs/compatibility.md), and [security](docs/security.md).

The initial C1 schema can be applied to a dedicated PostgreSQL database by setting `DATABASE_URL` and running `npm run migrate`. The database isolation test runs only when `CALLING_TEST_DATABASE_URL` points to a migrated, disposable test database; otherwise it is skipped. The migration is forward-only: before applying it to any non-disposable environment, take and verify a backup; rollback requires restoring that backup. Do not point it at the messaging application's database.

Application API keys are described in [API key setup](docs/api-keys.md). The key-protected application identity endpoint is an early integration foundation; calling APIs and user-token exchange are not implemented yet.

For a local React health and camera/microphone preview, follow [Calling Lab setup](examples/demo-web/README.md). It does not place calls.
