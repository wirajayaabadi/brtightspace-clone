-- M1 • Organization, membership, single PIC, PIC transfer, station reference, claim, mandate, onboarding.
-- Ownership data never grants authority. Authority comes from an accepted claim and an active mandate.

CREATE TABLE organization (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  name_key      text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('corporate_tenant', 'dealer', 'pertamina_nfr')),
  verification  text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  verified_at   timestamptz,
  verified_by   uuid REFERENCES account (id),
  created_by    uuid REFERENCES account (id),
  is_synthetic  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  row_version   integer NOT NULL DEFAULT 1
);
-- name_key is the normalised name used to find look-alike candidates. Not unique on purpose:
-- similar names are candidates for review, never an automatic match (BR-010).
CREATE INDEX organization_name_key_idx ON organization (name_key);

-- Business profile. Level 1 is mandatory at onboarding, Level 2 is optional personalisation.
-- Level 3 (financial simulation input) is deliberately NOT stored here (BR-011, business rule 15).
CREATE TABLE business_profile (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES organization (id) ON DELETE CASCADE,
  business_type   text NOT NULL,
  scale           text NOT NULL,
  level1          jsonb NOT NULL DEFAULT '{}'::jsonb,
  level2          jsonb NOT NULL DEFAULT '{}'::jsonb,
  version         integer NOT NULL DEFAULT 1,
  updated_by      uuid REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE membership (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization (id),
  account_id      uuid NOT NULL REFERENCES account (id),
  is_pic          boolean NOT NULL DEFAULT false,
  starts_at       timestamptz NOT NULL DEFAULT now(),
  ends_at         timestamptz,
  end_reason      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
-- One account represents at most one organisation at a time.
CREATE UNIQUE INDEX membership_one_active_per_account ON membership (account_id) WHERE ends_at IS NULL;
-- At most one active PIC per organisation (business rule 2). Enforced by the database.
CREATE UNIQUE INDEX membership_one_active_pic ON membership (organization_id) WHERE is_pic AND ends_at IS NULL;
CREATE INDEX membership_org_idx ON membership (organization_id);

-- Save-and-resume state of the registration wizard (BR-005).
CREATE TABLE onboarding (
  account_id    uuid PRIMARY KEY REFERENCES account (id) ON DELETE CASCADE,
  current_step  text NOT NULL DEFAULT 'organization',
  draft         jsonb NOT NULL DEFAULT '{}'::jsonb,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Minimal station reference for claims and mandates. Full network model arrives in M2.
-- latitude / longitude are plain numbers now; a PostGIS geography column is added in M3
-- (see db/README.md) once the extension is installed.
CREATE TABLE station (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_batch    text NOT NULL,
  source_key      text NOT NULL,
  number          text NOT NULL,
  name            text NOT NULL,
  city            text,
  latitude        double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude       double precision CHECK (longitude BETWEEN -180 AND 180),
  -- true when another station in the same batch carries the same number (G21): reconcile before accepting claims
  number_conflict boolean NOT NULL DEFAULT false,
  verification    text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  is_synthetic    boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_batch, source_key)
);
CREATE INDEX station_number_idx ON station (number);

CREATE TABLE claim (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text NOT NULL CHECK (kind IN ('organization_identity', 'organization_membership', 'station_mandate')),
  account_id      uuid NOT NULL REFERENCES account (id),
  organization_id uuid NOT NULL REFERENCES organization (id),
  station_id      uuid REFERENCES station (id),
  status          text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'rejected', 'withdrawn')),
  evidence_note   text NOT NULL CHECK (char_length(evidence_note) BETWEEN 10 AND 2000),
  decided_by      uuid REFERENCES account (id),
  decided_at      timestamptz,
  decision_reason text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     integer NOT NULL DEFAULT 1,
  CHECK ((kind = 'station_mandate') = (station_id IS NOT NULL)),
  -- A claim is never decided by the account that submitted it.
  CHECK (decided_by IS NULL OR decided_by <> account_id),
  CHECK ((status IN ('accepted', 'rejected')) = (decided_by IS NOT NULL))
);
-- One open claim per claimant, organisation, station and kind.
CREATE UNIQUE INDEX claim_one_open ON claim (account_id, organization_id, kind, COALESCE(station_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'submitted';
CREATE INDEX claim_status_idx ON claim (status, created_at);
CREATE INDEX claim_station_idx ON claim (station_id);

-- Commercial mandate (G02): who may act on which station, for which action, until when.
-- A mandate is valid only while: not revoked, inside its period, and its membership is still active.
CREATE TABLE mandate (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id   uuid NOT NULL REFERENCES membership (id),
  organization_id uuid NOT NULL REFERENCES organization (id),
  station_id      uuid NOT NULL REFERENCES station (id),
  action          text NOT NULL CHECK (action IN ('station.manage')),
  claim_id        uuid REFERENCES claim (id),
  starts_at       timestamptz NOT NULL DEFAULT now(),
  ends_at         timestamptz,
  revoked_at      timestamptz,
  revoked_by      uuid REFERENCES account (id),
  revoke_reason   text,
  granted_by      uuid NOT NULL REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
-- At most one non-revoked mandate per station and action. Expired mandates are closed
-- (revoked with reason 'expired') before a new one is granted.
CREATE UNIQUE INDEX mandate_one_open ON mandate (station_id, action) WHERE revoked_at IS NULL;
CREATE INDEX mandate_org_idx ON mandate (organization_id);

-- PIC transfer (G01): one-time invitation to the successor, proof of acceptance, then an
-- atomic switch on approval. The successor has no access until the switch commits.
CREATE TABLE pic_transfer (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organization (id),
  from_account      uuid NOT NULL REFERENCES account (id),
  successor_account uuid NOT NULL REFERENCES account (id),
  status            text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'approved', 'rejected', 'cancelled', 'expired')),
  evidence_note     text NOT NULL CHECK (char_length(evidence_note) BETWEEN 10 AND 2000),
  accepted_at       timestamptz,
  decided_by        uuid REFERENCES account (id),
  decided_at        timestamptz,
  decision_reason   text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       integer NOT NULL DEFAULT 1,
  CHECK (from_account <> successor_account)
);
CREATE UNIQUE INDEX pic_transfer_one_open ON pic_transfer (organization_id) WHERE status IN ('requested', 'accepted');
