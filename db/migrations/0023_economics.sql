-- M6-2 • Economic contribution (BI-03, business rule 21).
--
-- Four kinds of value are kept apart and never added to one another:
--   estimated   a rent expected from an open opportunity (listed tariff or the offer on the table);
--   simulated   a fee computed from a labelled scenario, because the real fee is not known;
--   contracted  what a signed contract says: the rent of the mandate holder, and Pertamina's
--               entitlement when one is on record with its evidence;
--   realized    money a source confirmed, as an economic event with its payment reference.
-- Only the last two tables below are new facts; the first three kinds are read from what exists.
--
-- The rent of a space belongs to whoever holds the space (the dealer on a DODO station). It is never
-- counted as Pertamina's income unless an entitlement says so.
--
-- One payment reported twice (paid to Pertamina Retail, reported to PPN) is ONE event with two
-- references. The identity of an event is contract + kind + booking day (+ a sequence number that
-- only a Manager's decision raises), and a unique index holds that. A second report with another
-- amount, or a second reference from the same source, puts the event on hold: it leaves every total
-- until a Manager decides what it is.

CREATE TABLE contract_entitlement (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id   uuid NOT NULL REFERENCES contract (id),
  kind          text NOT NULL CHECK (kind IN ('management_fee', 'revenue_share', 'rent')),
  basis         text NOT NULL CHECK (basis IN ('fixed_per_year', 'percent_of_rent', 'percent_of_turnover')),
  -- Whole rupiah per year, for a fixed basis.
  amount        bigint CHECK (amount > 0),
  -- Percent (0 < p <= 100), for a percentage basis.
  percent       numeric(7, 4) CHECK (percent > 0 AND percent <= 100),
  beneficiary   text NOT NULL CHECK (beneficiary IN ('pertamina_retail', 'pertamina_patra_niaga', 'pertamina_other')),
  -- Where the right is written down: the agreement, the letter, the clause.
  evidence      text NOT NULL CHECK (char_length(evidence) BETWEEN 5 AND 500),
  status        text NOT NULL DEFAULT 'current' CHECK (status IN ('current', 'superseded')),
  superseded_at timestamptz,
  superseded_by uuid REFERENCES account (id),
  is_synthetic  boolean NOT NULL DEFAULT false,
  recorded_by   uuid NOT NULL REFERENCES account (id),
  recorded_role text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((basis = 'fixed_per_year') = (amount IS NOT NULL)),
  CHECK ((basis <> 'fixed_per_year') = (percent IS NOT NULL)),
  -- The rent of a space is a right to the rent itself: it cannot be a share of turnover.
  CHECK (kind <> 'rent' OR basis = 'percent_of_rent'),
  CHECK ((status = 'current') = (superseded_at IS NULL))
);
CREATE UNIQUE INDEX contract_entitlement_current_idx ON contract_entitlement (contract_id, kind) WHERE status = 'current';
CREATE INDEX contract_entitlement_contract_idx ON contract_entitlement (contract_id);

CREATE TABLE economic_event (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id   uuid NOT NULL REFERENCES contract (id),
  kind          text NOT NULL CHECK (kind IN ('rent', 'management_fee', 'revenue_share')),
  -- Who the money is for. 'mandate_holder': the holder of the space, never added to Pertamina's total.
  beneficiary   text NOT NULL CHECK (beneficiary IN ('mandate_holder', 'pertamina')),
  -- Whole rupiah. For an event on hold: the amount of the first reference, shown and never added.
  amount        bigint NOT NULL CHECK (amount > 0),
  booked_on     date NOT NULL,
  -- 1 for the payment of that kind and day. A second, separate payment exists only by a Manager's decision.
  seq           integer NOT NULL DEFAULT 1 CHECK (seq > 0),
  state         text NOT NULL DEFAULT 'confirmed' CHECK (state IN ('confirmed', 'held', 'void')),
  hold_reason   text CHECK (hold_reason IN ('amount_mismatch', 'ambiguous_reference')),
  -- The entitlement the receipt answers to, when one was on record. Without one a fee is shown as "no recorded basis".
  entitlement_id uuid REFERENCES contract_entitlement (id),
  resolution    text CHECK (resolution IN ('same_payment', 'separate_payments', 'void')),
  resolution_reason text CHECK (char_length(resolution_reason) <= 1000),
  resolved_by   uuid REFERENCES account (id),
  resolved_at   timestamptz,
  is_synthetic  boolean NOT NULL DEFAULT false,
  recorded_by   uuid NOT NULL REFERENCES account (id),
  recorded_role text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  row_version   integer NOT NULL DEFAULT 1,
  CHECK ((state = 'held') = (hold_reason IS NOT NULL)),
  CHECK ((kind = 'rent') OR beneficiary = 'pertamina'),
  CHECK (resolution IS NULL OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND char_length(resolution_reason) >= 5))
);
-- One event per contract, kind, day and sequence: the same fee cannot become two events by being reported twice.
CREATE UNIQUE INDEX economic_event_identity_idx ON economic_event (contract_id, kind, booked_on, seq) WHERE state <> 'void';
CREATE INDEX economic_event_contract_idx ON economic_event (contract_id, booked_on);
CREATE INDEX economic_event_state_idx ON economic_event (state, booked_on);

-- Who reported the payment and under which reference. A reference of a source names one payment, once.
CREATE TABLE payment_ref (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid NOT NULL REFERENCES economic_event (id),
  source        text NOT NULL CHECK (source IN ('pertamina_retail', 'ppn', 'dealer', 'tenant', 'bank', 'other')),
  external_reference text NOT NULL CHECK (char_length(external_reference) BETWEEN 3 AND 120),
  amount        bigint NOT NULL CHECK (amount > 0),
  recorded_by   uuid NOT NULL REFERENCES account (id),
  recorded_role text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- false once its event was voided: the reference is kept as history and is free to name the right payment.
  active        boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX payment_ref_identity_idx ON payment_ref (source, lower(external_reference)) WHERE active;
CREATE INDEX payment_ref_event_idx ON payment_ref (event_id);

-- An event on hold opens a commercial issue, so that it is seen where problems are worked on.
ALTER TABLE commercial_issue ADD COLUMN event_id uuid REFERENCES economic_event (id);
CREATE UNIQUE INDEX commercial_issue_event_idx ON commercial_issue (event_id) WHERE event_id IS NOT NULL;
