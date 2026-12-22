-- M3-7, M3-8 • Portfolio Optimization (rubric, assessment) and expansion plans.

-- A rubric version for one level: criteria and pairwise matrices of both axes, the weights and
-- consistency ratios derived from them, thresholds. A version in use is never edited; a change
-- is a new version with its reason, so an old assessment keeps pointing at what it was scored with (BR-093).
CREATE TABLE rubric (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level text NOT NULL CHECK (level IN ('partner', 'opportunity', 'offer')),
  version_no integer NOT NULL CHECK (version_no > 0),
  -- [{key, label, mandatory}] per axis, in matrix order.
  criteria_x jsonb NOT NULL,
  criteria_y jsonb NOT NULL,
  matrix_x jsonb NOT NULL,
  matrix_y jsonb NOT NULL,
  weights_x jsonb NOT NULL,
  weights_y jsonb NOT NULL,
  -- NULL for fewer than three criteria: the ratio is not defined there.
  cr_x double precision,
  cr_y double precision,
  cr_limit double precision NOT NULL CHECK (cr_limit > 0),
  threshold double precision NOT NULL CHECK (threshold BETWEEN 0 AND 100),
  sensitivity_change double precision NOT NULL CHECK (sensitivity_change > 0 AND sensitivity_change < 1),
  -- 'held': a matrix is inconsistent and waits for review; it cannot score an assessment.
  status text NOT NULL CHECK (status IN ('held', 'active', 'retired')),
  label text NOT NULL DEFAULT 'demo' CHECK (label IN ('demo', 'approved')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 1000),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid REFERENCES account (id),
  reviewed_by uuid REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (level, version_no)
);
CREATE UNIQUE INDEX rubric_active_idx ON rubric (level) WHERE status = 'active';

-- One assessment has exactly one target, matching its level. Opportunity and offer targets arrive
-- with M4 and M5; the columns exist so the three levels share one model.
CREATE TABLE assessment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level text NOT NULL CHECK (level IN ('partner', 'opportunity', 'offer')),
  rubric_id uuid NOT NULL REFERENCES rubric (id),
  brand_id uuid REFERENCES brand (id),
  opportunity_ref uuid,
  offer_ref uuid,
  organization_id uuid REFERENCES organization (id),
  horizon_months integer NOT NULL CHECK (horizon_months > 0 AND horizon_months <= 240),
  stage text NOT NULL DEFAULT 'preliminary' CHECK (stage IN ('preliminary', 'validated')),
  x_score double precision,
  y_score double precision,
  x_low double precision NOT NULL,
  x_high double precision NOT NULL,
  y_low double precision NOT NULL,
  y_high double precision NOT NULL,
  quadrant text NOT NULL CHECK (quadrant IN ('prioritize', 'resolve_barriers', 'review_strategic_value', 'defer', 'withheld')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  sensitivity jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text,
  created_by uuid NOT NULL REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  validated_by uuid REFERENCES account (id),
  validated_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  CHECK ((level = 'partner') = (brand_id IS NOT NULL)),
  CHECK ((level = 'opportunity') = (opportunity_ref IS NOT NULL)),
  CHECK ((level = 'offer') = (offer_ref IS NOT NULL)),
  CHECK ((stage = 'validated') = (validated_by IS NOT NULL)),
  CHECK (validated_by IS NULL OR validated_by <> created_by)
);
CREATE INDEX assessment_brand_idx ON assessment (brand_id, created_at DESC);
CREATE INDEX assessment_rubric_idx ON assessment (rubric_id);

CREATE TABLE assessment_factor (
  assessment_id uuid NOT NULL REFERENCES assessment (id) ON DELETE CASCADE,
  axis text NOT NULL CHECK (axis IN ('x', 'y')),
  criterion text NOT NULL,
  position integer NOT NULL,
  -- NULL: no evidence. Unknown is not zero.
  value double precision CHECK (value BETWEEN 0 AND 100),
  value_kind text NOT NULL DEFAULT 'estimated' CHECK (value_kind IN ('reported', 'derived', 'estimated', 'simulated')),
  evidence_note text CHECK (char_length(evidence_note) <= 1000),
  evidence_reviewed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (assessment_id, axis, criterion)
);

-- A named what-if of the economic side. Always a simulation: its output is never a realised value.
CREATE TABLE assessment_scenario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES assessment (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  assumptions jsonb NOT NULL,
  output jsonb NOT NULL,
  value_kind text NOT NULL DEFAULT 'simulated' CHECK (value_kind = 'simulated'),
  created_by uuid REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assessment_scenario_idx ON assessment_scenario (assessment_id, created_at);

-- Expansion plan of one brand. Items of one plan never touch another plan (BR-061).
CREATE TABLE plan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization (id),
  brand_id uuid NOT NULL REFERENCES brand (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  region text NOT NULL CHECK (char_length(region) BETWEEN 1 AND 120),
  period_from date NOT NULL,
  period_to date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'archived')),
  selected_scenario_id uuid,
  created_by uuid NOT NULL REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  row_version integer NOT NULL DEFAULT 1,
  CHECK (period_to > period_from)
);
CREATE INDEX plan_org_idx ON plan (organization_id, created_at DESC);

CREATE TABLE plan_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES plan (id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES unit (id),
  format_id uuid NOT NULL REFERENCES business_format (id),
  -- The matching result the candidate came from, when it came from one.
  result_id uuid REFERENCES match_result (id) ON DELETE SET NULL,
  origin text NOT NULL CHECK (origin IN ('shortlist', 'matching', 'manual')),
  -- Chosen by the planner among alternatives that exclude each other.
  selected boolean NOT NULL DEFAULT false,
  selection_reason text CHECK (char_length(selection_reason) <= 500),
  status text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate', 'removed')),
  added_by uuid NOT NULL REFERENCES account (id),
  added_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CHECK ((status = 'removed') = (removed_at IS NOT NULL))
);
CREATE UNIQUE INDEX plan_item_once_idx ON plan_item (plan_id, unit_id, format_id) WHERE status = 'candidate';
CREATE INDEX plan_item_plan_idx ON plan_item (plan_id);

-- Snapshot of a plan under stated assumptions, kept so two scenarios can be compared later (BR-063).
CREATE TABLE plan_scenario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES plan (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  assumptions jsonb NOT NULL,
  -- Item ids that stay candidates under the assumptions, and the totals of the executable set.
  members jsonb NOT NULL,
  totals jsonb NOT NULL,
  created_by uuid NOT NULL REFERENCES account (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plan_scenario_plan_idx ON plan_scenario (plan_id, created_at);
ALTER TABLE plan ADD CONSTRAINT plan_selected_scenario_fk FOREIGN KEY (selected_scenario_id) REFERENCES plan_scenario (id) ON DELETE SET NULL;
