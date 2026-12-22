-- M4-1 • Commercial opportunity (OPP-01 .. OPP-03, MAT-10).
--
-- An opportunity ties one confirmed brief (so: one organisation, brand and business format) to one
-- or more commercial units for one period. It exists only because an authorised person promoted a
-- candidate: a matching result, a shortlist entry and a plan item never become one on their own
-- (business rule 23, BR-053, BR-064). Its first state is 'qualified': the step Candidate → Qualified
-- of the lifecycle in Paket 2 section 06 is the promotion itself.
CREATE TABLE opportunity (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organization (id),
  brand_id          uuid NOT NULL REFERENCES brand (id),
  format_id         uuid NOT NULL REFERENCES business_format (id),
  brief_id          uuid NOT NULL REFERENCES brief (id),
  brief_version     integer NOT NULL,
  -- The person who answers for the next step. Always an NFR account or the tenant's PIC.
  owner_account     uuid NOT NULL REFERENCES account (id),
  -- Start inclusive, end exclusive.
  period_from       date NOT NULL,
  period_to         date NOT NULL,
  status            text NOT NULL DEFAULT 'qualified' CHECK (status IN ('qualified', 'proposed', 'negotiating', 'selected', 'reserved', 'won', 'lost', 'cancelled')),
  lead_source       text NOT NULL CHECK (lead_source IN ('nfr_outbound', 'tenant_interest', 'dealer_referral', 'matching', 'expansion_plan', 'renewal', 'other')),
  next_action       text NOT NULL CHECK (char_length(next_action) BETWEEN 3 AND 300),
  next_action_due   date,
  -- Format, period and the sorted set of units, hashed: the same combination in another order is the same case (BR-065).
  combination_key   text NOT NULL CHECK (combination_key ~ '^[0-9a-f]{64}$'),
  -- How many times interest in this combination was recorded, the promotion included.
  interest_count    integer NOT NULL DEFAULT 1 CHECK (interest_count > 0),
  closed_reason_code text,
  closed_reason     text CHECK (char_length(closed_reason) <= 1000),
  closed_by         uuid REFERENCES account (id),
  closed_at         timestamptz,
  is_synthetic      boolean NOT NULL DEFAULT false,
  created_by        uuid NOT NULL REFERENCES account (id),
  created_role      text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       integer NOT NULL DEFAULT 1,
  CHECK (period_from < period_to),
  -- A closed case always says why; an open one carries no closing reason.
  CHECK ((status IN ('lost', 'cancelled')) = (closed_reason_code IS NOT NULL AND closed_at IS NOT NULL))
);
-- One active case per combination. A closed or won case does not block a new one.
CREATE UNIQUE INDEX opportunity_active_combination_idx ON opportunity (combination_key) WHERE status NOT IN ('won', 'lost', 'cancelled');
CREATE INDEX opportunity_org_idx ON opportunity (organization_id, status);
CREATE INDEX opportunity_owner_idx ON opportunity (owner_account, status);
CREATE INDEX opportunity_brief_idx ON opportunity (brief_id);

-- The units of an opportunity, each with the facts it was promoted on. The version and tariff
-- kept here are what a later proposal and a later review are compared with (MAT-09).
CREATE TABLE opportunity_unit (
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id) ON DELETE CASCADE,
  unit_id         uuid NOT NULL REFERENCES unit (id),
  station_id      uuid NOT NULL REFERENCES station (id),
  position        integer NOT NULL DEFAULT 0,
  -- The matching result the unit was promoted from. NULL for a unit added by hand.
  result_id       uuid REFERENCES match_result (id) ON DELETE SET NULL,
  eligibility     text CHECK (eligibility IN ('eligible', 'conditionally_eligible', 'ineligible', 'insufficient_data')),
  score           double precision CHECK (score BETWEEN 0 AND 100),
  unit_version    integer NOT NULL,
  tariff_id       uuid REFERENCES tariff (id) ON DELETE SET NULL,
  tariff_mode     text,
  -- NULL when unknown or on request. Never read as zero.
  annual_rent     bigint CHECK (annual_rent >= 0),
  -- 'active': followed up. 'declined': the dealer refused it. 'rejected': the tenant refused it. 'withdrawn': taken out by the owner.
  state           text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'declined', 'rejected', 'withdrawn')),
  -- The dealer's word on its own space (flow F01 step 05). Nothing is offered on an unconfirmed unit.
  dealer_state    text NOT NULL DEFAULT 'pending' CHECK (dealer_state IN ('pending', 'confirmed', 'declined')),
  dealer_reason   text CHECK (char_length(dealer_reason) <= 1000),
  dealer_by       uuid REFERENCES account (id),
  dealer_at       timestamptz,
  closed_reason   text CHECK (char_length(closed_reason) <= 1000),
  closed_by       uuid REFERENCES account (id),
  closed_at       timestamptz,
  PRIMARY KEY (opportunity_id, unit_id),
  CHECK ((dealer_state = 'pending') = (dealer_at IS NULL)),
  CHECK (dealer_state <> 'declined' OR state = 'declined')
);
CREATE INDEX opportunity_unit_unit_idx ON opportunity_unit (unit_id);
CREATE INDEX opportunity_unit_station_idx ON opportunity_unit (station_id);

-- Timeline. Append-only: a state is changed by adding a row, never by editing one.
-- 'internal' rows are NFR's own notes and are never shown to a tenant or a dealer.
CREATE TABLE opportunity_event (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('promoted', 'interest', 'transition', 'owner_changed', 'next_action', 'unit_confirmed', 'unit_declined', 'unit_rejected', 'unit_withdrawn',
                                                 'activity_added', 'activity_done', 'activity_cancelled', 'survey_recorded', 'proposal_sent', 'proposal_response', 'assessment_recorded', 'thread_opened', 'note')),
  from_state      text,
  to_state        text,
  unit_id         uuid REFERENCES unit (id),
  actor_account   uuid REFERENCES account (id),
  actor_role      text,
  reason_code     text,
  reason          text CHECK (char_length(reason) <= 1000),
  audience        text NOT NULL DEFAULT 'parties' CHECK (audience IN ('parties', 'internal')),
  -- Small references only (ids, counts). Never financial input, never the text of a message.
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opportunity_event_idx ON opportunity_event (opportunity_id, at);

-- Follow-up work on an opportunity: calls, meetings, documents to collect, and site surveys.
-- A site survey is an activity with a unit, findings and a result.
CREATE TABLE opportunity_activity (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('call', 'meeting', 'message', 'document', 'site_survey', 'other')),
  title           text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  detail          text CHECK (char_length(detail) <= 2000),
  due_on          date,
  assigned_to     uuid REFERENCES account (id),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  outcome         text CHECK (char_length(outcome) <= 2000),
  done_by         uuid REFERENCES account (id),
  done_at         timestamptz,
  -- Site survey only.
  unit_id         uuid REFERENCES unit (id),
  survey_result   text CHECK (survey_result IN ('suitable', 'conditional', 'unsuitable')),
  -- Observations as stated on site: {access, visibility, utilities, condition, measuredSizeM2, note}. Absent key = not observed.
  survey_findings jsonb,
  audience        text NOT NULL DEFAULT 'internal' CHECK (audience IN ('parties', 'internal')),
  created_by      uuid NOT NULL REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  row_version     integer NOT NULL DEFAULT 1,
  CHECK ((status = 'done') = (done_at IS NOT NULL)),
  CHECK (kind = 'site_survey' OR (unit_id IS NULL AND survey_result IS NULL AND survey_findings IS NULL)),
  CHECK (kind <> 'site_survey' OR unit_id IS NOT NULL),
  -- A survey is closed with a result; nothing else carries one.
  CHECK (survey_result IS NULL OR status = 'done')
);
CREATE INDEX opportunity_activity_idx ON opportunity_activity (opportunity_id, status, due_on);
CREATE INDEX opportunity_activity_assignee_idx ON opportunity_activity (assigned_to) WHERE status = 'open';

-- The opportunity target of an assessment now has a table to point at (M4-2, OPT-02).
ALTER TABLE assessment ADD CONSTRAINT assessment_opportunity_fk FOREIGN KEY (opportunity_ref) REFERENCES opportunity (id);
CREATE INDEX assessment_opportunity_idx ON assessment (opportunity_ref, created_at DESC) WHERE opportunity_ref IS NOT NULL;
