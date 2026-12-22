-- 0016_messaging.sql: conversations about an opportunity (MSG-01, MSG-02).
--
-- A thread belongs to one opportunity and is visible to its participants only. A participant must
-- be a party of the opportunity at every read and every post: an NFR account, a member of the
-- tenant organisation, or a dealer that holds a valid mandate for one of its stations.
-- A message is text. It changes no status, creates no hold and approves nothing: formal steps are
-- recorded on the opportunity and the proposal, never in a conversation.

CREATE TABLE thread (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id),
  subject         text NOT NULL CHECK (char_length(subject) BETWEEN 2 AND 160),
  created_by      uuid NOT NULL REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  closed_at       timestamptz,
  closed_by       uuid REFERENCES account (id)
);
CREATE INDEX thread_opportunity_idx ON thread (opportunity_id, created_at DESC);

CREATE TABLE thread_participant (
  thread_id    uuid NOT NULL REFERENCES thread (id) ON DELETE CASCADE,
  account_id   uuid NOT NULL REFERENCES account (id),
  party        text NOT NULL CHECK (party IN ('nfr', 'tenant', 'dealer')),
  added_by     uuid NOT NULL REFERENCES account (id),
  added_at     timestamptz NOT NULL DEFAULT now(),
  -- Set when the participant left or was removed. History before that moment is no longer readable by them.
  removed_at   timestamptz,
  removed_by   uuid REFERENCES account (id),
  last_read_at timestamptz,
  PRIMARY KEY (thread_id, account_id),
  CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);
CREATE INDEX thread_participant_account_idx ON thread_participant (account_id) WHERE removed_at IS NULL;

CREATE TABLE message (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id      uuid NOT NULL REFERENCES thread (id) ON DELETE CASCADE,
  author_account uuid NOT NULL REFERENCES account (id),
  body           text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  file_id        uuid REFERENCES file_object (id),
  sent_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_thread_idx ON message (thread_id, sent_at, id);
