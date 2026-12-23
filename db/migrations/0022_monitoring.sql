-- M6-1 • Outlet performance monitoring (BI-01, BI-05).
--
-- What happens after a contract is signed is kept as facts of its own, each recorded by a person:
--   the outlet is being prepared (onboarding steps);
--   the outlet opened on a day (opening): one opening per outlet, never derived from Won or Active;
--   somebody looked at the outlet on a day (observation). The tenant's turnover is optional, is the
--   tenant's own figure, and an absent figure stays absent: it is never read as zero sales;
--   the contract approaches its end (reminder), and each side says whether it means to renew;
--   something is wrong between the parties (commercial issue).
-- An outlet belongs to the first contract of a chain; a renewal continues the same outlet.

-- Numbers of the monitoring rules are parameters, labelled demo until NFR approves them.
ALTER TABLE analysis_parameter DROP CONSTRAINT analysis_parameter_key_check;
ALTER TABLE analysis_parameter ADD CONSTRAINT analysis_parameter_key_check CHECK (key IN ('market', 'archetype', 'matching_rubric', 'format_bands', 'fee_scenarios', 'geo', 'transaction', 'monitoring'));
INSERT INTO analysis_parameter (key, version_no, params, label, reason)
SELECT 'monitoring', 1, '{"reminderDays": [180, 90, 30], "renewalWindowDays": 180, "observationStaleDays": 90, "conversionObservationDays": 180}'::jsonb, 'demo',
       'Nilai kerja M6 (belum ada usulan resmi): pengingat 180, 90 dan 30 hari sebelum kontrak berakhir, jendela renewal 180 hari, observasi dianggap usang setelah 90 hari, batas observasi konversi 180 hari. Bukan kebijakan resmi.'
WHERE NOT EXISTS (SELECT 1 FROM analysis_parameter WHERE key = 'monitoring');

CREATE TABLE outlet (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The first contract of the chain. A renewal names its predecessor and continues this outlet.
  contract_id     uuid NOT NULL UNIQUE REFERENCES contract (id),
  organization_id uuid NOT NULL REFERENCES organization (id),
  brand_id        uuid NOT NULL REFERENCES brand (id),
  station_id      uuid NOT NULL REFERENCES station (id),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 160),
  -- 'onboarding' until an opening is on record. 'paused' and 'closed' follow the latest observation or a recorded closure.
  status          text NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'operating', 'paused', 'closed')),
  planned_open_on date,
  -- Copy of the opening day, for reading. The fact itself is the row in `opening`.
  opened_on       date,
  closed_on       date,
  closed_reason   text CHECK (char_length(closed_reason) <= 1000),
  is_synthetic    boolean NOT NULL DEFAULT false,
  created_by      uuid NOT NULL REFERENCES account (id),
  created_role    text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     integer NOT NULL DEFAULT 1,
  -- An outlet operates or has closed only after it opened; one that never opened has no opening day.
  CHECK ((status = 'onboarding') = (opened_on IS NULL)),
  CHECK ((status = 'closed') = (closed_on IS NOT NULL)),
  CHECK (closed_on IS NULL OR closed_on >= opened_on)
);
CREATE INDEX outlet_organization_idx ON outlet (organization_id, status);
CREATE INDEX outlet_station_idx ON outlet (station_id, status);

-- Preparation steps of an outlet. A step is done on a day or not yet; nothing here opens the outlet.
CREATE TABLE outlet_step (
  outlet_id   uuid NOT NULL REFERENCES outlet (id) ON DELETE CASCADE,
  step        text NOT NULL CHECK (step IN ('handover', 'fit_out', 'permits', 'utilities', 'ready')),
  done_on     date NOT NULL,
  note        text CHECK (char_length(note) <= 500),
  recorded_by uuid NOT NULL REFERENCES account (id),
  recorded_role text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (outlet_id, step)
);

-- Outlet Operational: the day the outlet opened, as a person recorded it. One per outlet, never changed.
CREATE TABLE opening (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id   uuid NOT NULL REFERENCES contract (id),
  outlet_id     uuid NOT NULL UNIQUE REFERENCES outlet (id),
  opened_on     date NOT NULL,
  note          text CHECK (char_length(note) <= 1000),
  recorded_by   uuid NOT NULL REFERENCES account (id),
  recorded_role text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opening_contract_idx ON opening (contract_id);
CREATE INDEX opening_day_idx ON opening (opened_on);
CREATE RULE opening_no_update AS ON UPDATE TO opening DO INSTEAD NOTHING;
CREATE RULE opening_no_delete AS ON DELETE TO opening DO INSTEAD NOTHING;

-- What somebody saw at the outlet on a day. Turnover is the tenant's own figure and optional (BR-089):
-- NULL means "not given", and no report reads it as zero.
CREATE TABLE outlet_observation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id       uuid NOT NULL REFERENCES outlet (id),
  observed_on     date NOT NULL,
  status          text NOT NULL CHECK (status IN ('operating', 'paused', 'closed', 'not_open')),
  note            text CHECK (char_length(note) <= 1000),
  turnover        bigint CHECK (turnover >= 0),
  turnover_period text CHECK (turnover_period IN ('month', 'quarter', 'year')),
  -- The tenant decides whether NFR may read the figure. The dealer never reads it.
  turnover_shared boolean NOT NULL DEFAULT false,
  side            text NOT NULL CHECK (side IN ('nfr', 'tenant', 'dealer')),
  recorded_by     uuid NOT NULL REFERENCES account (id),
  recorded_role   text NOT NULL,
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((turnover IS NULL) = (turnover_period IS NULL)),
  -- Only the tenant states its own turnover.
  CHECK (turnover IS NULL OR side = 'tenant'),
  CHECK (turnover IS NOT NULL OR NOT turnover_shared)
);
CREATE INDEX outlet_observation_idx ON outlet_observation (outlet_id, observed_on DESC, recorded_at DESC);
CREATE RULE outlet_observation_no_update AS ON UPDATE TO outlet_observation DO INSTEAD NOTHING;
CREATE RULE outlet_observation_no_delete AS ON DELETE TO outlet_observation DO INSTEAD NOTHING;

-- A reminder is sent once per contract and threshold, however often the clock runs.
CREATE TABLE contract_reminder (
  contract_id    uuid NOT NULL REFERENCES contract (id) ON DELETE CASCADE,
  threshold_days integer NOT NULL CHECK (threshold_days > 0),
  days_left      integer NOT NULL,
  parameter_ref  text NOT NULL,
  sent_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contract_id, threshold_days)
);

-- What each side says about renewing a contract. Saying "renew" commits nothing: the renewal itself is a new contract (CTR-03).
CREATE TABLE renewal_intent (
  contract_id uuid NOT NULL REFERENCES contract (id) ON DELETE CASCADE,
  side        text NOT NULL CHECK (side IN ('tenant', 'dealer', 'nfr')),
  intent      text NOT NULL CHECK (intent IN ('renew', 'not_renew')),
  reason      text CHECK (char_length(reason) <= 1000),
  account_id  uuid NOT NULL REFERENCES account (id),
  decided_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contract_id, side),
  -- Not renewing always says why.
  CHECK (intent = 'renew' OR char_length(reason) >= 5)
);

-- A commercial problem between the parties of a contract. Kept apart from data issues (governance).
CREATE TABLE commercial_issue (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id  uuid NOT NULL REFERENCES contract (id),
  outlet_id    uuid REFERENCES outlet (id),
  kind         text NOT NULL CHECK (kind IN ('payment', 'operations', 'space_condition', 'compliance', 'dispute', 'reconciliation', 'other')),
  severity     text NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
  title        text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 160),
  description  text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 2000),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  side         text NOT NULL CHECK (side IN ('nfr', 'tenant', 'dealer', 'system')),
  raised_by    uuid REFERENCES account (id),
  raised_role  text NOT NULL,
  handled_by   uuid REFERENCES account (id),
  resolution   text CHECK (char_length(resolution) <= 2000),
  resolved_by  uuid REFERENCES account (id),
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  row_version  integer NOT NULL DEFAULT 1,
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL AND resolution IS NOT NULL))
);
CREATE INDEX commercial_issue_contract_idx ON commercial_issue (contract_id, status);
CREATE INDEX commercial_issue_open_idx ON commercial_issue (status, severity, created_at) WHERE status <> 'resolved';
