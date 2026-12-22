-- M2 • Partner management: prospect organisations, brands, business formats, strategic review,
-- briefs and explicit requirements.
--
-- A requirement exists only because somebody stated it. Nothing in this file is filled from the
-- occupancy history of a brand: a historical profile never becomes a matching preference (business rule 22).

ALTER TABLE organization
  -- prospect: known to NFR, nobody has signed in for it yet. registered: created or claimed by its own account.
  ADD COLUMN lifecycle   text NOT NULL DEFAULT 'registered' CHECK (lifecycle IN ('prospect', 'registered', 'active', 'inactive', 'merged')),
  ADD COLUMN origin      text NOT NULL DEFAULT 'self' CHECK (origin IN ('self', 'nfr_manual', 'import', 'fixture')),
  ADD COLUMN merged_into uuid REFERENCES organization (id),
  ADD COLUMN note        text,
  ADD CHECK ((lifecycle = 'merged') = (merged_into IS NOT NULL));
UPDATE organization SET origin = 'fixture' WHERE is_synthetic;
CREATE INDEX organization_lifecycle_idx ON organization (kind, lifecycle);

-- One company, several brands (business rule 3).
CREATE TABLE brand (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization (id),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  name_key        text NOT NULL,
  -- One of the eleven Pertamina business categories. Drives the category weights in M3.
  category        text NOT NULL,
  description     text,
  -- Strategic classification is decided by a Manager through partner_review, never set directly.
  strategic       text NOT NULL DEFAULT 'none' CHECK (strategic IN ('none', 'proposed', 'strategic')),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  is_synthetic    boolean NOT NULL DEFAULT false,
  created_by      uuid REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX brand_name_per_org_idx ON brand (organization_id, name_key) WHERE status = 'active';
CREATE INDEX brand_name_key_idx ON brand (name_key);

-- One brand, several formats (business rule 4): booth, café, drive-thru. Each has its own needs.
CREATE TABLE business_format (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id     uuid NOT NULL REFERENCES brand (id),
  name         text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  name_key     text NOT NULL,
  description  text,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by   uuid REFERENCES account (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  row_version  integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX business_format_name_idx ON business_format (brand_id, name_key) WHERE status = 'active';

-- Strategic partner proposal: an Officer proposes with a reason, a Manager decides.
CREATE TABLE partner_review (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id        uuid NOT NULL REFERENCES brand (id),
  status          text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'rejected', 'withdrawn')),
  reason          text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 2000),
  proposed_by     uuid NOT NULL REFERENCES account (id),
  decided_by      uuid REFERENCES account (id),
  decided_at      timestamptz,
  decision_reason text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  row_version     integer NOT NULL DEFAULT 1,
  CHECK (decided_by IS NULL OR decided_by <> proposed_by),
  CHECK ((status IN ('approved', 'rejected')) = (decided_by IS NOT NULL))
);
CREATE UNIQUE INDEX partner_review_one_open_idx ON partner_review (brand_id) WHERE status = 'proposed';

-- Brief: the stated needs of one business format, versioned. An Officer may draft what the tenant
-- conveyed; only the tenant's PIC confirms it. Only a confirmed brief may feed matching (M3).
CREATE TABLE brief (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  format_id      uuid NOT NULL REFERENCES business_format (id),
  version_no     integer NOT NULL,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'revoked', 'superseded')),
  title          text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  -- Who stated the needs, when and for which scope. Required before confirmation.
  conveyed_by    text,
  conveyed_on    date,
  scope_note     text,
  authored_by    uuid NOT NULL REFERENCES account (id),
  authored_role  text NOT NULL,
  confirmed_by   uuid REFERENCES account (id),
  confirmed_at   timestamptz,
  revoked_by     uuid REFERENCES account (id),
  revoked_at     timestamptz,
  revoke_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    integer NOT NULL DEFAULT 1,
  UNIQUE (format_id, version_no),
  CHECK ((status IN ('confirmed', 'superseded', 'revoked')) = (confirmed_at IS NOT NULL) OR status = 'revoked'),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
-- One confirmed brief and one draft per format at a time.
CREATE UNIQUE INDEX brief_one_confirmed_idx ON brief (format_id) WHERE status = 'confirmed';
CREATE UNIQUE INDEX brief_one_draft_idx ON brief (format_id) WHERE status = 'draft';

-- Explicit requirement of a brief. `value` holds what was stated; an absent requirement means
-- "not stated", never zero and never "no preference inferred".
CREATE TABLE requirement (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id    uuid NOT NULL REFERENCES brief (id) ON DELETE CASCADE,
  criterion   text NOT NULL,
  operator    text NOT NULL CHECK (operator IN ('min', 'max', 'between', 'equals', 'one_of')),
  value       jsonb NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('mandatory', 'preference', 'alternative')),
  note        text,
  position    integer NOT NULL DEFAULT 0,
  UNIQUE (brief_id, criterion),
  -- Minimum electricity is never a mandatory screening criterion (business rule 12).
  CHECK (NOT (criterion = 'electricity_w' AND kind = 'mandatory'))
);
