ALTER TABLE devices ADD COLUMN token_version integer NOT NULL DEFAULT 0;
ALTER TABLE devices ADD CONSTRAINT devices_owner_unique UNIQUE (tenant_id, external_user_id, id);
ALTER TABLE call_participants ADD CONSTRAINT participant_device_owner
  FOREIGN KEY (tenant_id, user_id, device_id) REFERENCES devices (tenant_id, external_user_id, id);
ALTER TABLE call_participants ADD CONSTRAINT participant_user_unique UNIQUE (tenant_id, call_id, user_id);
ALTER TABLE call_participants ADD CONSTRAINT participant_state_check
  CHECK (state IN ('invited','ringing','joining','connected','left','declined'));
ALTER TABLE call_participants ADD CONSTRAINT participant_role_check CHECK (role IN ('initiator','member'));
ALTER TABLE calls ADD COLUMN application_id uuid;
ALTER TABLE calls ADD CONSTRAINT calls_application FOREIGN KEY (tenant_id, application_id) REFERENCES applications (tenant_id, id);
ALTER TABLE calls ADD COLUMN deadline_at timestamptz;
ALTER TABLE calls ADD COLUMN pair_key text;
CREATE UNIQUE INDEX calls_live_pair ON calls (tenant_id, pair_key)
  WHERE state IN ('CREATED','RINGING','CONNECTING','ACTIVE','RECONNECTING');
CREATE INDEX calls_history ON calls (tenant_id, created_at DESC, id DESC);
ALTER TABLE idempotency_keys ADD COLUMN request_hash text;
CREATE TABLE calling_sessions (
  jti uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  application_id uuid NOT NULL,
  user_id text NOT NULL,
  device_id uuid NOT NULL,
  token_version integer NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  FOREIGN KEY (tenant_id, application_id) REFERENCES applications (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id, device_id) REFERENCES devices (tenant_id, external_user_id, id)
);
CREATE INDEX calling_sessions_device ON calling_sessions (tenant_id, device_id);
ALTER TABLE call_events ADD COLUMN payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE outbox ADD COLUMN last_error text;
