-- M5-2 • Invitation-based bidding (NEG-02 .. NEG-05, G05).
--
-- A round puts the same commercial object (units of one station, one period, one set of terms) to
-- several invited tenants, who compete on the rental rate only. Bids are sealed: before the
-- deadline nobody but the bidder reads an amount, and a participant never reads a competitor's.
-- A bid is an offer of kind 'bid' with versions, so a selection points at one bid version.
-- The ranking binds nobody: the mandate holder selects, with a reason and the mandate it acts under.

CREATE TABLE bid_round (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id         uuid NOT NULL REFERENCES station (id),
  -- The account that runs the round: the mandate holder, or an NFR account organising it for the mandate holder.
  owner_account      uuid NOT NULL REFERENCES account (id),
  organizer_side     text NOT NULL CHECK (organizer_side IN ('dealer', 'nfr')),
  -- The mandate on record when the round was opened. Nothing is opened without one.
  mandate_id         uuid REFERENCES mandate (id),
  -- The round this one continues after a tie.
  parent_round_id    uuid REFERENCES bid_round (id),
  title              text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  period_from        date NOT NULL,
  period_to          date NOT NULL,
  -- Terms that are the same for every participant. Only the rent is bid on.
  payment_schedule   text NOT NULL CHECK (payment_schedule IN ('annual_upfront', 'semiannual', 'quarterly', 'monthly')),
  deposit            bigint CHECK (deposit >= 0),
  included_services  text CHECK (char_length(included_services) <= 1000),
  conditions         text CHECK (char_length(conditions) <= 2000),
  selection_criteria text NOT NULL CHECK (char_length(selection_criteria) BETWEEN 10 AND 2000),
  -- Lowest total rent per year that is accepted as a bid. Announced to every participant. NULL: none.
  min_annual_rent    bigint CHECK (min_annual_rent > 0),
  -- MVP: sealed bids only. Open bidding is not built.
  sealed             boolean NOT NULL DEFAULT true CHECK (sealed),
  tie_break          text NOT NULL CHECK (tie_break IN ('additional_round', 'earliest_bid')),
  -- A bid binds its author for this many days after the deadline. A selection needs a bid that still binds.
  bid_valid_days     integer NOT NULL CHECK (bid_valid_days BETWEEN 1 AND 365),
  opens_at           timestamptz,
  -- A bid received at this instant is late.
  deadline           timestamptz NOT NULL,
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed', 'evaluated', 'awarded', 'no_award', 'cancelled')),
  outcome            text CHECK (outcome IN ('winner', 'no_valid_bid', 'single_bid', 'tie', 'direct_negotiation', 'additional_round', 'not_awarded')),
  -- What the evaluation recommends. A recommendation, never a decision.
  recommended_version_id uuid REFERENCES offer_version (id),
  evaluation         jsonb,
  evaluated_by       uuid REFERENCES account (id),
  evaluated_at       timestamptz,
  closed_at          timestamptz,
  end_reason         text CHECK (char_length(end_reason) <= 1000),
  ended_by           uuid REFERENCES account (id),
  ended_at           timestamptz,
  is_synthetic       boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        integer NOT NULL DEFAULT 1,
  CHECK (period_from < period_to),
  CHECK (opens_at IS NULL OR opens_at < deadline),
  CHECK ((status IN ('open', 'closed', 'evaluated', 'awarded')) <= (opens_at IS NOT NULL AND mandate_id IS NOT NULL)),
  CHECK ((status IN ('no_award', 'cancelled')) = (ended_at IS NOT NULL))
);
CREATE INDEX bid_round_station_idx ON bid_round (station_id, status);
CREATE INDEX bid_round_deadline_idx ON bid_round (deadline) WHERE status = 'open';

CREATE TABLE round_unit (
  round_id uuid NOT NULL REFERENCES bid_round (id) ON DELETE CASCADE,
  unit_id  uuid NOT NULL REFERENCES unit (id),
  PRIMARY KEY (round_id, unit_id)
);
CREATE INDEX round_unit_unit_idx ON round_unit (unit_id);

-- An invited organisation, through the opportunity it follows for exactly these units and this period.
CREATE TABLE invitation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id        uuid NOT NULL REFERENCES bid_round (id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization (id),
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id),
  state           text NOT NULL DEFAULT 'invited' CHECK (state IN ('invited', 'declined')),
  invited_by      uuid NOT NULL REFERENCES account (id),
  invited_at      timestamptz NOT NULL DEFAULT now(),
  responded_at    timestamptz,
  response_reason text CHECK (char_length(response_reason) <= 1000),
  UNIQUE (round_id, organization_id),
  UNIQUE (round_id, opportunity_id)
);
CREATE INDEX invitation_organization_idx ON invitation (organization_id);

ALTER TABLE offer ADD CONSTRAINT offer_round_fk FOREIGN KEY (round_id) REFERENCES bid_round (id);
-- One bid per invited organisation per round; its revisions are versions.
CREATE UNIQUE INDEX offer_bid_once_idx ON offer (round_id, organization_id) WHERE kind = 'bid';

-- A bid version is taken at the time the database server receives it, and only while the round is
-- open and before the deadline. The application checks the same; this is the last line of defence
-- against a late bid, a bid without an invitation and a back-dated receipt.
CREATE FUNCTION bid_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o offer%ROWTYPE; r bid_round%ROWTYPE;
BEGIN
  SELECT * INTO o FROM offer WHERE id = NEW.offer_id;
  IF o.kind <> 'bid' THEN RETURN NEW; END IF;
  SELECT * INTO r FROM bid_round WHERE id = o.round_id FOR SHARE;
  NEW.received_at := clock_timestamp();
  IF r.status <> 'open' THEN
    RAISE EXCEPTION 'round % is not open (%)', r.id, r.status USING ERRCODE = '23514', CONSTRAINT = 'bid_round_open';
  END IF;
  IF NEW.received_at >= r.deadline THEN
    RAISE EXCEPTION 'bid received at or after the deadline of round %', r.id USING ERRCODE = '23514', CONSTRAINT = 'bid_before_deadline';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM invitation i WHERE i.round_id = r.id AND i.organization_id = o.organization_id AND i.state = 'invited') THEN
    RAISE EXCEPTION 'organisation % holds no invitation to round %', o.organization_id, r.id USING ERRCODE = '23514', CONSTRAINT = 'bid_invited';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bid_version_guard BEFORE INSERT ON offer_version FOR EACH ROW EXECUTE FUNCTION bid_version_guard();

-- The selection of a winner. It stores the bid version, the reason, the actor and the mandate the
-- actor held at that moment (BR-079). It becomes final when the selected tenant accepts it.
CREATE TABLE award (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id         uuid NOT NULL REFERENCES bid_round (id),
  version_id       uuid NOT NULL REFERENCES offer_version (id),
  offer_id         uuid NOT NULL REFERENCES offer (id),
  organization_id  uuid NOT NULL REFERENCES organization (id),
  opportunity_id   uuid NOT NULL REFERENCES opportunity (id),
  actor_account    uuid NOT NULL REFERENCES account (id),
  actor_role       text NOT NULL,
  mandate_id       uuid NOT NULL REFERENCES mandate (id),
  reason           text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 1000),
  -- Basis of the decision at that moment: number of valid bids, rank of the chosen bid, whether it was the recommended one, the tie rule.
  basis            jsonb NOT NULL,
  -- State of the winner's opportunity before the selection was accepted; it returns there when the award is withdrawn.
  prior_state      text,
  status           text NOT NULL DEFAULT 'selected' CHECK (status IN ('selected', 'accepted', 'withdrawn')),
  accepted_by      uuid REFERENCES account (id),
  accepted_at      timestamptz,
  withdrawn_by     uuid REFERENCES account (id),
  -- 'system': the winner's bid ended for another reason (its case was closed or lost a unit).
  withdrawn_side   text CHECK (withdrawn_side IN ('winner', 'organizer', 'system')),
  withdrawn_reason text CHECK (char_length(withdrawn_reason) <= 1000),
  withdrawn_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL AND withdrawn_side IS NOT NULL))
);
-- One selection in force per round. A replacement is a new row after the earlier one was withdrawn.
CREATE UNIQUE INDEX award_in_force_idx ON award (round_id) WHERE status IN ('selected', 'accepted');
CREATE INDEX award_opportunity_idx ON award (opportunity_id);

-- Bids that were refused, kept as a record (BR-078). Written outside the refused transaction.
CREATE TABLE bid_refusal (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  round_id        uuid NOT NULL REFERENCES bid_round (id) ON DELETE CASCADE,
  organization_id uuid REFERENCES organization (id),
  account_id      uuid REFERENCES account (id),
  reason          text NOT NULL CHECK (reason IN ('late', 'not_invited', 'round_not_open')),
  received_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  deadline        timestamptz
);
CREATE INDEX bid_refusal_round_idx ON bid_refusal (round_id, received_at);
