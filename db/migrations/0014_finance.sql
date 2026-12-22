-- 0014_finance.sql: private financial feasibility of a tenant (FIN-01 .. FIN-04; closes G04).
--
-- A simulation belongs to the tenant organisation that made it. Its inputs and its yearly table are
-- private: nothing here is readable by NFR, a dealer or an administrator unless the tenant's PIC
-- grants one metric to one NFR account for a limited time. A grant can be revoked at any moment
-- and every read by somebody outside the organisation is logged, granted or denied.
--
-- A simulation is never edited: a change is a new simulation that points at the one it came from,
-- so that what was shared cannot change underneath the reader, and a result can be recomputed from
-- its stored inputs and formula version (result_digest).

CREATE TABLE simulation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization (id),
  brief_id        uuid NOT NULL REFERENCES brief (id),
  opportunity_id  uuid REFERENCES opportunity (id),
  unit_id         uuid REFERENCES unit (id),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  scenario_kind   text NOT NULL DEFAULT 'base' CHECK (scenario_kind IN ('base', 'downside', 'upside', 'custom')),
  -- components: sales and cost items; flows: yearly cash flows typed by hand. Never both.
  mode            text NOT NULL CHECK (mode IN ('components', 'flows')),
  -- Private. Empty inputs are stored as absent, never as zero.
  inputs          jsonb NOT NULL,
  -- The tenant's own criteria for "viable". Empty: the default (NPV of at least zero) applies and is marked.
  criteria        jsonb NOT NULL DEFAULT '{}'::jsonb,
  formula_version text NOT NULL,
  -- Private. Yearly table, scenarios, sensitivity.
  result          jsonb NOT NULL,
  -- sha256 of formula version, mode, inputs and criteria in canonical form.
  result_digest   text NOT NULL CHECK (result_digest ~ '^[0-9a-f]{64}$'),
  based_on        uuid REFERENCES simulation (id),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  is_synthetic    boolean NOT NULL DEFAULT false,
  created_by      uuid NOT NULL REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  archived_at     timestamptz,
  CHECK ((status = 'archived') = (archived_at IS NOT NULL)),
  CHECK (unit_id IS NULL OR opportunity_id IS NOT NULL)
);
CREATE INDEX simulation_organization_idx ON simulation (organization_id, created_at DESC);
CREATE INDEX simulation_opportunity_idx ON simulation (opportunity_id) WHERE opportunity_id IS NOT NULL;

-- One row per figure that can be shared on its own. A figure that cannot be defined has a reason and no value.
CREATE TABLE simulation_metric (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  simulation_id uuid NOT NULL REFERENCES simulation (id) ON DELETE CASCADE,
  key           text NOT NULL CHECK (key IN ('viability_status', 'npv', 'irr', 'payback_years', 'break_even_sales', 'sales_year1', 'operating_cost_year1', 'cash_flow_year1', 'initial_investment')),
  unit          text NOT NULL CHECK (unit IN ('status', 'idr', 'percent', 'years')),
  value         numeric,
  text_value    text,
  reason        text,
  UNIQUE (simulation_id, key),
  CHECK (value IS NULL OR text_value IS NULL),
  CHECK (value IS NOT NULL OR text_value IS NOT NULL OR reason IS NOT NULL)
);

-- Consent: one metric, one recipient account, until a moment. Default is no row: private.
CREATE TABLE consent (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  simulation_id     uuid NOT NULL REFERENCES simulation (id),
  metric_id         uuid NOT NULL REFERENCES simulation_metric (id),
  organization_id   uuid NOT NULL REFERENCES organization (id),
  recipient_account uuid NOT NULL REFERENCES account (id),
  granted_by        uuid NOT NULL REFERENCES account (id),
  granted_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  revoked_at        timestamptz,
  revoked_by        uuid REFERENCES account (id),
  revoke_reason     text,
  CHECK (expires_at > granted_at),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
-- At most one grant that has not been revoked per metric and recipient. Expiry is checked at read time.
CREATE UNIQUE INDEX consent_open_idx ON consent (metric_id, recipient_account) WHERE revoked_at IS NULL;
CREATE INDEX consent_recipient_idx ON consent (recipient_account, simulation_id);

-- Who outside the organisation asked for the figures, and what they were given. Append-only.
CREATE TABLE financial_access_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  simulation_id uuid NOT NULL REFERENCES simulation (id),
  account_id    uuid NOT NULL REFERENCES account (id),
  account_role  text NOT NULL,
  channel       text NOT NULL CHECK (channel IN ('view', 'api', 'export', 'proposal')),
  outcome       text NOT NULL CHECK (outcome IN ('granted', 'denied')),
  -- Keys of the metrics that were returned. Never their values.
  metrics       text[] NOT NULL DEFAULT '{}',
  at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX financial_access_simulation_idx ON financial_access_log (simulation_id, at DESC);
