-- M5-3 • Reservation (AST-05, AST-06).
--
-- A reservation is the hold an opportunity takes on its space once both parties have agreed on one
-- offer version. It is the first exclusive step: Selected holds nothing, Reserved does.
-- The space itself is held in the allocation ledger (0007), cell by cell, by the exclusion
-- constraint there. This table says whose hold it is, on which agreed version, and until when.
-- The reservation, its ledger rows and the status of the opportunity are written in one transaction.

CREATE TABLE reservation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id),
  organization_id uuid NOT NULL REFERENCES organization (id),
  -- The agreed offer version the hold was made on. Units, period and rent are read from it.
  version_id      uuid NOT NULL REFERENCES offer_version (id),
  period_from     date NOT NULL,
  period_to       date NOT NULL,
  -- 'held': the space is blocked. 'converted': the hold became the allocation of a signed contract.
  -- 'released': given up with a reason. 'expired': the hold time ran out.
  status          text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'converted', 'released', 'expired')),
  hold_expires_at timestamptz NOT NULL,
  -- The duration that applied, and the parameter version it came from: the number is configuration, not code.
  hold_hours      integer NOT NULL CHECK (hold_hours > 0),
  parameter_ref   text NOT NULL,
  created_by      uuid NOT NULL REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  ended_by        uuid REFERENCES account (id),
  end_reason      text CHECK (char_length(end_reason) <= 1000),
  -- The contract the hold was converted into. The foreign key arrives with the contract table.
  contract_id     uuid,
  is_synthetic    boolean NOT NULL DEFAULT false,
  row_version     integer NOT NULL DEFAULT 1,
  CHECK (period_from < period_to),
  CHECK ((status = 'held') = (ended_at IS NULL)),
  CHECK ((status = 'converted') = (contract_id IS NOT NULL))
);
-- One live hold per opportunity: the same request sent twice finds the first one.
CREATE UNIQUE INDEX reservation_live_idx ON reservation (opportunity_id) WHERE status = 'held';
CREATE INDEX reservation_opportunity_idx ON reservation (opportunity_id, created_at DESC);
CREATE INDEX reservation_expiry_idx ON reservation (hold_expires_at) WHERE status = 'held';

CREATE TABLE reservation_unit (
  reservation_id uuid NOT NULL REFERENCES reservation (id) ON DELETE CASCADE,
  unit_id        uuid NOT NULL REFERENCES unit (id),
  PRIMARY KEY (reservation_id, unit_id)
);
CREATE INDEX reservation_unit_unit_idx ON reservation_unit (unit_id);

-- A ledger row of a reservation always names a reservation that exists. The ledger keeps its
-- commitment as text (it also serves labelled fixtures), so this is a trigger and not a foreign key.
CREATE FUNCTION allocation_commitment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.commitment_kind = 'reservation' AND NOT EXISTS (SELECT 1 FROM reservation r WHERE r.id::text = NEW.commitment_ref) THEN
    RAISE EXCEPTION 'allocation names reservation % which does not exist', NEW.commitment_ref USING ERRCODE = '23503', CONSTRAINT = 'allocation_reservation_fk';
  END IF;
  -- A hold of a reservation always carries the moment it runs out.
  IF NEW.commitment_kind = 'reservation' AND NEW.kind = 'hold' AND NEW.hold_expires_at IS NULL THEN
    RAISE EXCEPTION 'a reservation hold needs an expiry' USING ERRCODE = '23514', CONSTRAINT = 'allocation_hold_expiry';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER allocation_commitment_guard BEFORE INSERT OR UPDATE OF commitment_kind, commitment_ref, kind, hold_expires_at ON allocation FOR EACH ROW EXECUTE FUNCTION allocation_commitment_guard();

-- A refused reservation leaves a trace on the timeline of the case: what was asked, and that the space was taken.
ALTER TABLE opportunity_event DROP CONSTRAINT opportunity_event_kind_check;
ALTER TABLE opportunity_event ADD CONSTRAINT opportunity_event_kind_check CHECK (kind IN (
  'promoted', 'interest', 'transition', 'owner_changed', 'next_action', 'unit_confirmed', 'unit_declined', 'unit_rejected', 'unit_withdrawn',
  'activity_added', 'activity_done', 'activity_cancelled', 'survey_recorded', 'proposal_sent', 'proposal_response', 'assessment_recorded', 'thread_opened', 'note',
  'offer_made', 'offer_revised', 'offer_approved', 'offer_agreed', 'offer_rejected', 'offer_withdrawn', 'offer_expired', 'offer_void',
  'bid_invited', 'bid_submitted', 'award_recorded', 'award_accepted', 'award_withdrawn', 'round_closed',
  'reservation_made', 'reservation_released', 'reservation_expired', 'reservation_conflict',
  'contract_drafted', 'contract_revised', 'contract_approved', 'contract_signed', 'contract_activated', 'contract_ended', 'contract_renewed'));
