-- M1 • Workspace: in-app notifications (foundation only, no channels yet).

CREATE TABLE notification (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  -- message key in the translation dictionary plus its parameters, so the text follows the reader's language
  message_key text NOT NULL,
  params      jsonb NOT NULL DEFAULT '{}'::jsonb,
  link        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);
CREATE INDEX notification_account_idx ON notification (account_id, created_at DESC);
