-- M2 • Data governance: source batches, raw staging, identity crosswalk, issues, evidence, change history, merges.
-- Raw rows are never rewritten. Corrections are recorded next to them, with who, why and when.

-- Needed by the allocation ledger (0007): exclusion constraint on (cell, period).
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- One row per imported source version. The manifest lists files, hashes, row counts, lineage and usage note.
CREATE TABLE source_batch (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source          text NOT NULL CHECK (char_length(source) BETWEEN 2 AND 80),
  version_label   text NOT NULL CHECK (char_length(version_label) BETWEEN 1 AND 40),
  -- primary: becomes canonical data. reference: identifiers only, used to reconcile. partner: prospect list.
  role            text NOT NULL CHECK (role IN ('primary', 'reference', 'partner')),
  content_hash    text NOT NULL,
  manifest        jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'processed', 'rolled_back')),
  report          jsonb,
  imported_by     uuid REFERENCES account (id),
  is_synthetic    boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  processed_at    timestamptz,
  rolled_back_at  timestamptz,
  rolled_back_by  uuid REFERENCES account (id),
  rollback_reason text,
  -- The same source version is imported once. A corrected file is a new version label.
  UNIQUE (source, version_label)
);

-- Raw staging. Unique per batch, object type and row number, because a source may repeat its own key.
CREATE TABLE source_row (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id       uuid NOT NULL REFERENCES source_batch (id) ON DELETE CASCADE,
  object_type    text NOT NULL CHECK (object_type IN ('station', 'unit', 'surrounding', 'city', 'brand_logo', 'partner')),
  row_no         integer NOT NULL,
  external_key   text,
  parent_key     text,
  raw            jsonb NOT NULL,
  raw_hash       text NOT NULL,
  -- Every row ends in exactly one outcome. "pending" exists only while a batch is being processed.
  outcome        text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'linked', 'duplicate', 'quarantined', 'matched', 'unmatched')),
  outcome_reason text,
  duplicate_of   uuid REFERENCES source_row (id),
  -- Standardisations applied to this row, e.g. ["size_zero_as_unknown"]. The raw value stays in `raw`.
  notes          jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (batch_id, object_type, row_no)
);
CREATE INDEX source_row_key_idx ON source_row (batch_id, object_type, external_key);
CREATE INDEX source_row_outcome_idx ON source_row (batch_id, outcome);

-- Identity crosswalk: which canonical object a source key stands for. Stable across batches of one
-- source, so a re-import updates instead of duplicating. A business code is never used as this key.
CREATE TABLE identity_crosswalk (
  source        text NOT NULL,
  object_type   text NOT NULL,
  external_key  text NOT NULL,
  object_id     uuid NOT NULL,
  first_batch   uuid REFERENCES source_batch (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, object_type, external_key)
);
CREATE INDEX identity_crosswalk_object_idx ON identity_crosswalk (object_type, object_id);

-- Row lineage: the canonical object each source row was linked to.
CREATE TABLE entity_link (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_row_id  uuid NOT NULL REFERENCES source_row (id) ON DELETE CASCADE,
  object_type    text NOT NULL,
  object_id      uuid NOT NULL,
  -- created: this row created the object. updated: it changed an existing one. unchanged: same content as before.
  effect         text NOT NULL CHECK (effect IN ('created', 'updated', 'unchanged', 'duplicate', 'matched')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_row_id)
);
CREATE INDEX entity_link_object_idx ON entity_link (object_type, object_id);

-- Data quality issue (reconciliation task). `group_key` makes creation idempotent across re-imports.
CREATE TABLE data_issue (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind              text NOT NULL CHECK (kind IN (
    'duplicate_code', 'duplicate_station_number', 'shared_coordinates', 'coordinate_missing', 'coordinate_suspect',
    'extreme_value', 'source_only', 'value_conflict', 'material_change_review', 'occupancy_after_expiry',
    'possible_duplicate_partner', 'merge_review', 'manual')),
  risk              text NOT NULL CHECK (risk IN ('high', 'medium', 'low')),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  object_type       text NOT NULL,
  object_id         uuid,
  station_id        uuid REFERENCES station (id),
  group_key         text,
  source_batch_id   uuid REFERENCES source_batch (id) ON DELETE SET NULL,
  -- Small facts for the reviewer. Never private or financial tenant input.
  summary           jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- What this issue holds back while open: 'aggregation', 'availability', 'allocation', 'claim'.
  blocks            text[] NOT NULL DEFAULT '{}',
  resolution        text,
  resolution_reason text,
  resolved_by       uuid REFERENCES account (id),
  resolved_at       timestamptz,
  opened_by         uuid REFERENCES account (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       integer NOT NULL DEFAULT 1,
  CHECK ((status = 'open') = (resolved_at IS NULL)),
  CHECK (status = 'open' OR (resolution IS NOT NULL AND resolution_reason IS NOT NULL))
);
CREATE UNIQUE INDEX data_issue_group_idx ON data_issue (kind, group_key) WHERE group_key IS NOT NULL;
CREATE INDEX data_issue_status_idx ON data_issue (status, risk, created_at);
CREATE INDEX data_issue_station_idx ON data_issue (station_id) WHERE status = 'open';
CREATE INDEX data_issue_object_idx ON data_issue (object_type, object_id);

-- Objects an issue is about (a duplicated code concerns several units).
CREATE TABLE data_issue_subject (
  issue_id      uuid NOT NULL REFERENCES data_issue (id) ON DELETE CASCADE,
  object_type   text NOT NULL,
  object_id     uuid NOT NULL,
  source_row_id uuid REFERENCES source_row (id) ON DELETE SET NULL,
  PRIMARY KEY (issue_id, object_type, object_id)
);
CREATE INDEX data_issue_subject_object_idx ON data_issue_subject (object_type, object_id);

-- A value asserted for one attribute by one source. Several assertions may coexist; at most one is the
-- reference (source of truth) for the attribute, chosen with a reason. Raw rows are not touched.
CREATE TABLE attribute_evidence (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_type      text NOT NULL,
  object_id        uuid NOT NULL,
  field            text NOT NULL,
  -- JSON null means "explicitly unknown". It is never read as zero.
  value            jsonb,
  value_kind       text NOT NULL CHECK (value_kind IN ('reported', 'derived', 'estimated', 'simulated')),
  verification     text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  source_kind      text NOT NULL CHECK (source_kind IN ('import', 'dealer', 'nfr', 'tenant', 'system')),
  source_label     text NOT NULL,
  source_row_id    uuid REFERENCES source_row (id) ON DELETE SET NULL,
  note             text,
  -- When the value holds in the real world, and when it was written down. The two may differ.
  effective_date   date NOT NULL,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  recorded_by      uuid REFERENCES account (id),
  is_reference     boolean NOT NULL DEFAULT false,
  reference_reason text,
  decided_by       uuid REFERENCES account (id),
  decided_at       timestamptz,
  issue_id         uuid REFERENCES data_issue (id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX attribute_evidence_reference_idx ON attribute_evidence (object_type, object_id, field) WHERE is_reference;
CREATE INDEX attribute_evidence_object_idx ON attribute_evidence (object_type, object_id, field, recorded_at DESC);

-- Change history of canonical data (version history). Old and new value, effective and recorded date.
CREATE TABLE change_history (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_type    text NOT NULL,
  object_id      uuid NOT NULL,
  field          text NOT NULL,
  old_value      jsonb,
  new_value      jsonb,
  change_kind    text NOT NULL CHECK (change_kind IN ('create', 'update', 'correction', 'import', 'merge', 'revert')),
  effective_date date NOT NULL,
  recorded_at    timestamptz NOT NULL DEFAULT now(),
  actor_account  uuid REFERENCES account (id),
  actor_role     text,
  reason         text,
  request_id     uuid
);
CREATE INDEX change_history_object_idx ON change_history (object_type, object_id, recorded_at DESC);

-- Merge of two identities, kept so that a wrong merge can be undone (BR-033).
CREATE TABLE entity_merge (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_type   text NOT NULL CHECK (object_type IN ('organization')),
  survivor_id   uuid NOT NULL,
  merged_id     uuid NOT NULL,
  -- Relations moved to the survivor, so that a revert restores exactly these.
  moved         jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text NOT NULL DEFAULT 'merged' CHECK (status IN ('merged', 'reverted')),
  reason        text NOT NULL,
  merged_by     uuid NOT NULL REFERENCES account (id),
  merged_at     timestamptz NOT NULL DEFAULT now(),
  reverted_by   uuid REFERENCES account (id),
  reverted_at   timestamptz,
  revert_reason text,
  CHECK (survivor_id <> merged_id)
);
CREATE UNIQUE INDEX entity_merge_active_idx ON entity_merge (object_type, merged_id) WHERE status = 'merged';
