CREATE TABLE tenants (
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('active', 'suspended')),
  policy jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE applications (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  credential_hash text NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE devices (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  external_user_id text NOT NULL CHECK (length(external_user_id) BETWEEN 1 AND 256),
  platform text NOT NULL,
  push_token_encrypted bytea,
  last_seen timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX devices_tenant_user_idx ON devices (tenant_id, external_user_id, id);

CREATE TABLE calls (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  initiator_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('audio', 'video')),
  mode text NOT NULL CHECK (mode = 'online'),
  topology text NOT NULL CHECK (topology IN ('p2p', 'sfu')),
  state text NOT NULL CHECK (state IN ('CREATED', 'RINGING', 'CONNECTING', 'ACTIVE', 'RECONNECTING', 'ENDED', 'REJECTED', 'CANCELED', 'MISSED', 'FAILED')),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE call_participants (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  call_id uuid NOT NULL,
  user_id text NOT NULL,
  device_id uuid,
  role text NOT NULL,
  state text NOT NULL,
  joined_at timestamptz,
  left_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, call_id) REFERENCES calls (tenant_id, id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES devices (tenant_id, id)
);
CREATE INDEX call_participants_user_idx ON call_participants (tenant_id, user_id, call_id);

CREATE TABLE call_events (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  call_id uuid NOT NULL,
  revision bigint NOT NULL,
  type text NOT NULL,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, call_id, revision),
  FOREIGN KEY (tenant_id, call_id) REFERENCES calls (tenant_id, id)
);

CREATE TABLE idempotency_keys (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  actor_id text NOT NULL,
  key text NOT NULL,
  result jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, actor_id, key)
);
CREATE TABLE outbox (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  type text NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX outbox_pending_idx ON outbox (next_attempt_at) WHERE published_at IS NULL;
CREATE TABLE webhook_subscriptions (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  url text NOT NULL,
  secret_ref text NOT NULL,
  status text NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
