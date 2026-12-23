-- M5-1 • Direct negotiation (NEG-01, OPT-03).
--
-- An offer is one negotiation about the rent of the units of one opportunity. Every change of its
-- terms is a new version; a version is never edited. Approvals point at one version, so an approval
-- given to an earlier version says nothing about a later one (BR-076).
--
-- Who agrees: the tenant's PIC and, per station, the dealer that holds the mandate at that moment.
-- NFR may write a version down as facilitator; that is never an approval of either party.

-- Numbers of the transaction rules are parameters, labelled demo until NFR approves them (DEC-309, DEC-310 are proposals).
ALTER TABLE analysis_parameter DROP CONSTRAINT analysis_parameter_key_check;
ALTER TABLE analysis_parameter ADD CONSTRAINT analysis_parameter_key_check CHECK (key IN ('market', 'archetype', 'matching_rubric', 'format_bands', 'fee_scenarios', 'geo', 'transaction'));
INSERT INTO analysis_parameter (key, version_no, params, label, reason)
SELECT 'transaction', 1, '{"holdHours": 72, "offerValidityDays": 14, "offerValidityMaxDays": 90, "bidMinOpenHours": 24, "tieBreak": "additional_round"}'::jsonb, 'demo',
       'Nilai contoh dari dokumentasi (usulan DEC-309 dan DEC-310). Bukan kebijakan resmi; berlaku sampai NFR menerbitkan versi yang disetujui.'
WHERE NOT EXISTS (SELECT 1 FROM analysis_parameter WHERE key = 'transaction');

CREATE TABLE offer (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id     uuid NOT NULL REFERENCES opportunity (id),
  -- The tenant organisation the offer is negotiated with.
  organization_id    uuid NOT NULL REFERENCES organization (id),
  -- 'direct': negotiation between the parties. 'bid': a sealed bid inside a round (M5-2).
  kind               text NOT NULL CHECK (kind IN ('direct', 'bid')),
  round_id           uuid,
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'agreed', 'rejected', 'withdrawn', 'expired', 'void')),
  -- The version under consideration. NULL only for the instant between the two inserts of a new offer.
  current_version_id uuid,
  -- Set when a single valid bid was taken into direct negotiation: the bid version it started from.
  origin_version_id  uuid,
  opened_by          uuid NOT NULL REFERENCES account (id),
  opened_side        text NOT NULL CHECK (opened_side IN ('tenant', 'dealer', 'nfr')),
  closed_reason      text CHECK (char_length(closed_reason) <= 1000),
  closed_at          timestamptz,
  is_synthetic       boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        integer NOT NULL DEFAULT 1,
  CHECK ((kind = 'bid') = (round_id IS NOT NULL)),
  CHECK ((status IN ('open', 'agreed')) = (closed_at IS NULL))
);
-- One live direct negotiation per opportunity: a second one cannot be opened beside it.
CREATE UNIQUE INDEX offer_live_direct_idx ON offer (opportunity_id) WHERE kind = 'direct' AND status IN ('open', 'agreed');
CREATE INDEX offer_opportunity_idx ON offer (opportunity_id, created_at DESC);
CREATE INDEX offer_organization_idx ON offer (organization_id, status);

CREATE TABLE offer_version (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id         uuid NOT NULL REFERENCES offer (id) ON DELETE CASCADE,
  version_no       integer NOT NULL CHECK (version_no > 0),
  -- The version this one answers. NULL for the first version.
  parent_id        uuid REFERENCES offer_version (id),
  -- Start inclusive, end exclusive, like every period in the ledger.
  period_from      date NOT NULL,
  period_to        date NOT NULL,
  -- Total rent per year for all units of the version. The rent is the dealer's; no fee of the Group is stored here.
  annual_rent      bigint NOT NULL CHECK (annual_rent > 0),
  payment_schedule text NOT NULL CHECK (payment_schedule IN ('annual_upfront', 'semiannual', 'quarterly', 'monthly')),
  deposit          bigint CHECK (deposit >= 0),
  included_services text CHECK (char_length(included_services) <= 1000),
  conditions       text CHECK (char_length(conditions) <= 2000),
  -- After this moment (server time) the version can no longer be approved.
  valid_until      timestamptz NOT NULL,
  author_account   uuid NOT NULL REFERENCES account (id),
  author_side      text NOT NULL CHECK (author_side IN ('tenant', 'dealer', 'nfr')),
  note             text CHECK (char_length(note) <= 1000),
  state            text NOT NULL DEFAULT 'current' CHECK (state IN ('current', 'superseded', 'agreed', 'rejected', 'withdrawn', 'expired')),
  -- When the server received it. For a bid this is what is compared with the deadline.
  received_at      timestamptz NOT NULL DEFAULT now(),
  decided_at       timestamptz,
  decided_reason   text CHECK (char_length(decided_reason) <= 1000),
  UNIQUE (offer_id, version_no),
  CHECK (period_from < period_to),
  CHECK ((parent_id IS NULL) = (version_no = 1))
);
-- At most one version of an offer is in force.
CREATE UNIQUE INDEX offer_version_in_force_idx ON offer_version (offer_id) WHERE state IN ('current', 'agreed');
ALTER TABLE offer ADD CONSTRAINT offer_current_version_fk FOREIGN KEY (current_version_id) REFERENCES offer_version (id);
ALTER TABLE offer ADD CONSTRAINT offer_origin_version_fk FOREIGN KEY (origin_version_id) REFERENCES offer_version (id);

-- Rent per unit of a version. The lines add up to the total of the version.
CREATE TABLE offer_version_unit (
  version_id  uuid NOT NULL REFERENCES offer_version (id) ON DELETE CASCADE,
  unit_id     uuid NOT NULL REFERENCES unit (id),
  station_id  uuid NOT NULL REFERENCES station (id),
  annual_rent bigint NOT NULL CHECK (annual_rent > 0),
  PRIMARY KEY (version_id, unit_id)
);
CREATE INDEX offer_version_unit_unit_idx ON offer_version_unit (unit_id);

-- Who approved or refused which version. A dealer's row names the mandate it acted under.
CREATE TABLE offer_approval (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id    uuid NOT NULL REFERENCES offer_version (id) ON DELETE CASCADE,
  side          text NOT NULL CHECK (side IN ('tenant', 'dealer')),
  station_id    uuid REFERENCES station (id),
  actor_account uuid NOT NULL REFERENCES account (id),
  mandate_id    uuid REFERENCES mandate (id),
  decision      text NOT NULL CHECK (decision IN ('approve', 'reject')),
  -- 'author': the party wrote the version itself. 'explicit': it approved or refused a version of the other side.
  basis         text NOT NULL CHECK (basis IN ('author', 'explicit')),
  reason        text CHECK (char_length(reason) <= 1000),
  at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((side = 'dealer') = (station_id IS NOT NULL AND mandate_id IS NOT NULL))
);
CREATE UNIQUE INDEX offer_approval_once_idx ON offer_approval (version_id, side, COALESCE(station_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Last line of defence for "accepting an outdated offer": whatever the application does, an approval
-- cannot be stored on a version that was replaced, withdrawn, refused or is past its validity.
CREATE FUNCTION offer_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v offer_version%ROWTYPE;
BEGIN
  SELECT * INTO v FROM offer_version WHERE id = NEW.version_id FOR UPDATE;
  IF v.state <> 'current' THEN
    RAISE EXCEPTION 'offer version % is not in force (%)', NEW.version_id, v.state USING ERRCODE = '23514', CONSTRAINT = 'offer_approval_version_in_force';
  END IF;
  IF NEW.decision = 'approve' AND v.valid_until <= now() THEN
    RAISE EXCEPTION 'offer version % is past its validity', NEW.version_id USING ERRCODE = '23514', CONSTRAINT = 'offer_approval_version_valid';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER offer_approval_guard BEFORE INSERT ON offer_approval FOR EACH ROW EXECUTE FUNCTION offer_approval_guard();

-- The commercial version an opportunity was selected on (Negotiating → Selected). NULL before that.
ALTER TABLE opportunity ADD COLUMN agreed_version_id uuid REFERENCES offer_version (id);

-- Timeline entries of the transaction steps of M5.
ALTER TABLE opportunity_event DROP CONSTRAINT opportunity_event_kind_check;
ALTER TABLE opportunity_event ADD CONSTRAINT opportunity_event_kind_check CHECK (kind IN (
  'promoted', 'interest', 'transition', 'owner_changed', 'next_action', 'unit_confirmed', 'unit_declined', 'unit_rejected', 'unit_withdrawn',
  'activity_added', 'activity_done', 'activity_cancelled', 'survey_recorded', 'proposal_sent', 'proposal_response', 'assessment_recorded', 'thread_opened', 'note',
  'offer_made', 'offer_revised', 'offer_approved', 'offer_agreed', 'offer_rejected', 'offer_withdrawn', 'offer_expired', 'offer_void',
  'bid_invited', 'bid_submitted', 'award_recorded', 'award_accepted', 'award_withdrawn', 'round_closed',
  'reservation_made', 'reservation_released', 'reservation_expired',
  'contract_drafted', 'contract_revised', 'contract_approved', 'contract_signed', 'contract_activated', 'contract_ended', 'contract_renewed'));

-- An offer-level assessment (OPT-03) points at the version it was made for.
ALTER TABLE assessment ADD CONSTRAINT assessment_offer_fk FOREIGN KEY (offer_ref) REFERENCES offer_version (id);
CREATE INDEX assessment_offer_idx ON assessment (offer_ref, created_at DESC) WHERE offer_ref IS NOT NULL;
