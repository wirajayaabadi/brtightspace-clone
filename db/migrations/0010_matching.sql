-- M3-5, M3-6 • Category weights, background jobs, matching runs, results, feedback.

-- Weights of the five matching indicators for one business category. Published by NFR, versioned.
-- A tenant's brief never changes a weight set, and a weight set never changes a brief (BR-046).
CREATE TABLE weight_set (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  version_no integer NOT NULL CHECK (version_no > 0),
  -- {space, commercial, location, competition, preference}, in percent.
  weights jsonb NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  label text NOT NULL DEFAULT 'demo' CHECK (label IN ('demo', 'approved')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 1000),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  published_by uuid REFERENCES account (id),
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category, version_no),
  CHECK (
    (weights->>'space')::numeric >= 0 AND (weights->>'commercial')::numeric >= 0 AND (weights->>'location')::numeric >= 0
    AND (weights->>'competition')::numeric >= 0 AND (weights->>'preference')::numeric >= 0
    AND abs((weights->>'space')::numeric + (weights->>'commercial')::numeric + (weights->>'location')::numeric
            + (weights->>'competition')::numeric + (weights->>'preference')::numeric - 100) < 0.000001)
);
CREATE UNIQUE INDEX weight_set_active_idx ON weight_set (category) WHERE status = 'active';

-- Work that a request hands off. The contract answers 202 with a job id; the job says how it ended.
CREATE TABLE job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('matching', 'outlet_import', 'enrichment')),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'succeeded', 'failed')),
  progress real NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
  reason text,
  result_id uuid,
  requested_by uuid REFERENCES account (id),
  organization_id uuid REFERENCES organization (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX job_requester_idx ON job (requested_by, created_at DESC);

-- One evaluation of one confirmed brief version against candidate units.
CREATE TABLE match_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id uuid NOT NULL REFERENCES brief (id),
  brief_version integer NOT NULL,
  format_id uuid NOT NULL REFERENCES business_format (id),
  brand_id uuid NOT NULL REFERENCES brand (id),
  organization_id uuid NOT NULL REFERENCES organization (id),
  category text NOT NULL,
  weight_set_id uuid NOT NULL REFERENCES weight_set (id),
  -- Versions of everything the result depends on: analysis parameters, enrichment versions.
  inputs jsonb NOT NULL,
  mode text NOT NULL CHECK (mode IN ('official', 'what_if')),
  trigger text NOT NULL CHECK (trigger IN ('manual', 'material_change', 'scheduled')),
  -- What-if rules that replaced rules of the brief in this run only. NULL for an official run.
  overrides jsonb,
  unit_filter jsonb,
  -- Digest of every input, data included. Two official runs with one fingerprint are one evaluation.
  fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  -- Set when an input changed after the run: the brief was revoked or replaced, weights were republished, data changed.
  stale_reason text,
  stale_at timestamptz,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  job_id uuid REFERENCES job (id),
  requested_by uuid REFERENCES account (id),
  requested_role text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK ((mode = 'what_if') = (overrides IS NOT NULL)),
  CHECK ((stale_reason IS NULL) = (stale_at IS NULL))
);
CREATE UNIQUE INDEX match_run_fingerprint_idx ON match_run (fingerprint) WHERE mode = 'official' AND status <> 'failed';
CREATE INDEX match_run_brief_idx ON match_run (brief_id, created_at DESC);
CREATE INDEX match_run_org_idx ON match_run (organization_id, created_at DESC);

CREATE TABLE match_result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES match_run (id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES unit (id),
  station_id uuid NOT NULL REFERENCES station (id),
  eligibility text NOT NULL CHECK (eligibility IN ('eligible', 'conditionally_eligible', 'ineligible', 'insufficient_data')),
  -- NULL unless the candidate is eligible and every weighted indicator is available.
  score double precision CHECK (score BETWEEN 0 AND 100),
  rank integer CHECK (rank > 0),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  breakdown jsonb,
  -- The facts of the unit as they were evaluated, so the result can be explained later.
  facts jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (run_id, unit_id),
  CHECK (score IS NULL OR eligibility = 'eligible'),
  CHECK (rank IS NULL OR score IS NOT NULL)
);
CREATE INDEX match_result_order_idx ON match_result (run_id, eligibility, rank, unit_id);
CREATE INDEX match_result_unit_idx ON match_result (unit_id);

-- A reader's view of one result. Stored as given; it changes no weight and no preference (BR-051).
CREATE TABLE match_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  result_id uuid NOT NULL REFERENCES match_result (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES account (id),
  useful boolean NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX match_feedback_result_idx ON match_feedback (result_id, created_at DESC);

-- "New candidate" notices already sent: at most one per brief version and unit, whoever ran the evaluation (BR-044).
CREATE TABLE match_notice (
  brief_id uuid NOT NULL REFERENCES brief (id) ON DELETE CASCADE,
  brief_version integer NOT NULL,
  unit_id uuid NOT NULL REFERENCES unit (id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES match_run (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (brief_id, brief_version, unit_id)
);
