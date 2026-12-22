-- M4-0 • Private file storage (G08).
--
-- A file is never served from a public path and never by a link that works on its own. Every
-- download goes through the application, which checks the reader's right to the object the file
-- belongs to at that moment. A link issued earlier therefore stops working as soon as the right
-- is withdrawn, whatever its expiry says.
CREATE TABLE file_object (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- What the file is for; decides who may read it together with object_type and object_id.
  purpose         text NOT NULL CHECK (purpose IN ('proposal_snapshot', 'message_attachment', 'survey_evidence', 'opportunity_evidence', 'simulation_export')),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  media_type      text NOT NULL CHECK (char_length(media_type) BETWEEN 3 AND 120),
  size_bytes      bigint NOT NULL CHECK (size_bytes > 0),
  -- Set when the content has arrived and matches the declared size.
  sha256          text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  state           text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'ready', 'removed')),
  -- The object the file is attached to. NULL until it is attached; an unattached file is readable by its owner only.
  object_type     text CHECK (object_type IN ('proposal', 'message', 'opportunity', 'activity', 'simulation')),
  object_id       uuid,
  owner_account   uuid NOT NULL REFERENCES account (id),
  organization_id uuid REFERENCES organization (id),
  upload_expires  timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  removed_at      timestamptz,
  CHECK ((state = 'pending') = (sha256 IS NULL AND completed_at IS NULL) OR state = 'removed'),
  CHECK ((object_type IS NULL) = (object_id IS NULL))
);
CREATE INDEX file_object_idx ON file_object (object_type, object_id) WHERE state = 'ready';
CREATE INDEX file_owner_idx ON file_object (owner_account, created_at DESC);

-- Who read which file, and who was refused. Kept apart from the general audit trail because
-- downloads are frequent and are looked up per file.
CREATE TABLE file_access (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_id     uuid NOT NULL REFERENCES file_object (id) ON DELETE CASCADE,
  account_id  uuid REFERENCES account (id),
  account_role text,
  outcome     text NOT NULL CHECK (outcome IN ('granted', 'denied')),
  reason      text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX file_access_idx ON file_access (file_id, at DESC);
