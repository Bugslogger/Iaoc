# Server-to-server application API keys

Each application belongs to a tenant. An API key identifies its application and tenant; callers cannot select either identity in an HTTP request. The key is a high-entropy secret, generated once and stored only as a SHA-256 digest. Use it only on an application backend, never in a browser, mobile app, logs, or source control.

## Current scope

Implemented key-protected endpoints are `GET /api/v1/application`, `POST /api/v1/tokens` and `POST /api/v1/devices/revoke`. Operator credentials separately protect application provisioning. Calling-token scopes, Redis rate limits, REST call metadata/actions and Socket.IO signaling are implemented in C1. C2 SDK/demo source and its remaining acceptance gates are documented in [C2 setup](c2.md). See [C1 setup and authorization](c1.md). The local server listens on loopback; production requires trusted TLS termination and later readiness gates.

## Local operator setup

1. Use Node 22+ and a dedicated PostgreSQL database. Set `DATABASE_URL` in the process environment and run `npm ci`, then `npm run migrate`.
2. An operator with database access must create a tenant and application using unique UUIDs. The `applications.credential_hash` field is legacy schema and is not used by API key authentication; use a non-secret marker such as `api-key-only`. Restrict database access to trusted operators. Operator-facing application creation and tenant administration are future work.
3. Set `CALLING_TENANT_ID`, `CALLING_APPLICATION_ID` and `CALLING_KEY_EXPIRES_AT` (an ISO 8601 UTC timestamp in the future), then run `npm run key:issue`. Transfer the `key` in the output securely to the host backend's secret store. The key is shown once; don't write command output to logs. Multiple keys can overlap during rotation.
4. Run `npm start`. From a local host backend, request `GET http://127.0.0.1:5100/api/v1/application` with `Authorization: Bearer <key>`; a valid key returns the tenant and application IDs. Missing, expired, invalid, or revoked credentials return 401. These keys do not authenticate end users.
5. To revoke, set `CALLING_KEY_ID` to the issued ID, together with `DATABASE_URL`, `CALLING_TENANT_ID`, and `CALLING_APPLICATION_ID`, then run `npm run key:revoke`. It only revokes a key belonging to that application and tenant.

For step 2, a trusted database operator can run the following in `psql` against the dedicated calling database, replacing the two UUID placeholders with newly generated UUIDs and keeping them for key issuance:

```sql
BEGIN;
INSERT INTO tenants (id, status) VALUES ('<tenant-uuid>', 'active');
INSERT INTO applications (id, tenant_id, credential_hash)
VALUES ('<application-uuid>', '<tenant-uuid>', 'api-key-only');
COMMIT;
```

For an additional application under an existing tenant, execute only the second `INSERT` with a new application UUID. The marker is not a credential and cannot authenticate a request.

For remote integration, use HTTPS and the protected token exchange; never place this key in an SDK running on a user's device. Restore verification, overlapping signing-key rotation, external adapter packaging and production security review remain later release gates. Existing API-key overlap/revocation remains available for application-credential rotation.
