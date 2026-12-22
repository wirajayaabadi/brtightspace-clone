-- M1 • Identity: account, session, one-time links, login throttle.
-- One account holds exactly one role (business rule 1). Email is unique, case-insensitive.

CREATE TABLE account (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email              citext NOT NULL UNIQUE,
  name               text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  role               text NOT NULL CHECK (role IN ('manager', 'officer', 'dealer', 'tenant', 'admin')),
  -- pending_verification: self-registered, email not verified yet
  -- invited: created by invitation, password not set yet
  state              text NOT NULL CHECK (state IN ('pending_verification', 'invited', 'active', 'deactivated')),
  password_hash      text,
  locale             text NOT NULL DEFAULT 'id' CHECK (locale IN ('id', 'en')),
  email_verified_at  timestamptz,
  deactivated_at     timestamptz,
  deactivated_reason text,
  created_by         uuid REFERENCES account (id),
  is_synthetic       boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        integer NOT NULL DEFAULT 1,
  CHECK (state NOT IN ('active', 'deactivated') OR password_hash IS NOT NULL)
);
CREATE INDEX account_role_idx ON account (role, state);

CREATE TABLE session (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  token_digest  text NOT NULL UNIQUE,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  revoke_reason text
);
CREATE INDEX session_account_idx ON session (account_id) WHERE revoked_at IS NULL;

-- One-time links: only the SHA-256 digest of the token is stored.
CREATE TABLE auth_link (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('verify_email', 'invitation', 'password_reset', 'pic_transfer')),
  token_digest  text NOT NULL UNIQUE,
  subject_ref   uuid,
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz,
  created_by    uuid REFERENCES account (id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_link_account_idx ON auth_link (account_id, kind) WHERE consumed_at IS NULL;

-- Failed-attempt throttle, shared by all processes. Keyed by a digest, never by the raw email.
CREATE TABLE login_throttle (
  subject_digest text PRIMARY KEY,
  failures       integer NOT NULL DEFAULT 0,
  window_start   timestamptz NOT NULL DEFAULT now()
);
