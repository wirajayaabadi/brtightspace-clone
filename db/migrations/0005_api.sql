-- M1 • API v1: replay protection for mutations (Idempotency-Key).
-- One row per (account, key). The stored response is returned on an identical replay;
-- the same key with a different request is a conflict. Rows are short-lived operational data.

CREATE TABLE idempotency_key (
  account_id    uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  key           text NOT NULL CHECK (length(key) BETWEEN 8 AND 128),
  request_hash  text NOT NULL,
  -- null while the first request is still running
  status        integer,
  response      jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, key)
);
CREATE INDEX idempotency_key_created_idx ON idempotency_key (created_at);
