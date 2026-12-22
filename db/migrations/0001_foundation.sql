-- M1 • Platform foundation: audit trail and transactional outbox.
-- Forward-only. Each migration file runs in a single transaction (see scripts/db/migrate.mjs).

CREATE EXTENSION IF NOT EXISTS citext;

-- Minimal audit trail (NFR-05). Stores who did what to which object and the outcome.
-- Never store passwords, tokens or private financial input in metadata.
CREATE TABLE audit_event (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  request_id      uuid,
  actor_account   uuid,
  actor_role      text,
  action          text NOT NULL,
  object_type     text NOT NULL,
  object_id       text,
  organization_id uuid,
  outcome         text NOT NULL CHECK (outcome IN ('success', 'denied', 'failed')),
  reason          text,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_event_recorded_idx ON audit_event (recorded_at DESC);
CREATE INDEX audit_event_object_idx ON audit_event (object_type, object_id);
CREATE INDEX audit_event_actor_idx ON audit_event (actor_account, recorded_at DESC);

-- Transactional outbox. Rows are written in the same transaction as the business change.
-- In local development the "mail.*" topics are shown in the sandbox mailbox and never sent.
CREATE TABLE outbox_event (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key   text NOT NULL UNIQUE,
  topic       text NOT NULL,
  object_ref  text,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sandboxed', 'delivered', 'failed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX outbox_event_topic_idx ON outbox_event (topic, created_at DESC);
