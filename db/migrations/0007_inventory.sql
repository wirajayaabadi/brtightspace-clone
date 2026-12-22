-- M2 • Commercial master data: station, physical area, physical cell, commercial unit, tariff,
-- occupancy, availability, entitlement and the allocation ledger.
--
-- Four things are stored apart and never derived from one another by a write:
--   physical occupancy      unit.occupancy_state (+ occupancy history)
--   contract status         derived from allocation rows of kind 'contract'
--   commercial availability unit.availability
--   reservation status      derived from allocation rows of kind 'hold'
-- An unknown value is NULL. It is never stored or read as zero (business rule 13).

CREATE TABLE city (
  key        text PRIMARY KEY,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE station
  ADD COLUMN address          text,
  ADD COLUMN city_key         text,
  ADD COLUMN facilities       text[] NOT NULL DEFAULT '{}',
  ADD COLUMN has_tour_360     boolean NOT NULL DEFAULT false,
  ADD COLUMN photos           text[] NOT NULL DEFAULT '{}',
  ADD COLUMN coordinate_state text NOT NULL DEFAULT 'ok' CHECK (coordinate_state IN ('ok', 'missing', 'suspect')),
  -- Guess from the station number only. A label for analysis: it never grants authority (business rules 6, 7).
  ADD COLUMN ownership_inferred text CHECK (ownership_inferred IN ('coco', 'codo', 'dodo')),
  -- Never set to 'active' by an import. Only a person confirms that a station is part of the active network.
  ADD COLUMN network_status   text NOT NULL DEFAULT 'unconfirmed' CHECK (network_status IN ('unconfirmed', 'active', 'inactive')),
  ADD COLUMN origin           text NOT NULL DEFAULT 'import' CHECK (origin IN ('import', 'managed', 'fixture')),
  ADD COLUMN created_by       uuid REFERENCES account (id),
  ADD COLUMN updated_at       timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN row_version      integer NOT NULL DEFAULT 1;
UPDATE station SET origin = 'fixture' WHERE is_synthetic;
UPDATE station SET coordinate_state = 'missing' WHERE latitude IS NULL OR longitude IS NULL;
CREATE INDEX station_city_idx ON station (city_key);
CREATE INDEX station_position_idx ON station (latitude, longitude) WHERE coordinate_state = 'ok';

-- Legacy "area sekitar" of the snapshot: display only, no coordinates, not used for radius analysis.
CREATE TABLE station_surrounding (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id  uuid NOT NULL REFERENCES station (id) ON DELETE CASCADE,
  position    integer NOT NULL,
  name        text NOT NULL,
  note        text,
  category    text NOT NULL,
  distance_km double precision,
  UNIQUE (station_id, position)
);
CREATE INDEX station_surrounding_category_idx ON station_surrounding (category, station_id);

-- Legacy brand logos of the snapshot ("Mitra" page). Not a partner identity.
CREATE TABLE marketplace_brand_logo (
  name     text PRIMARY KEY,
  logo     text NOT NULL,
  units    integer NOT NULL,
  position integer NOT NULL
);

-- Physical area of a station. An area is split into cells; a commercial unit is a set of cells.
CREATE TABLE area (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id     uuid NOT NULL REFERENCES station (id),
  label          text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  size_m2        numeric(12, 2) CHECK (size_m2 > 0),
  floor          text,
  position       text CHECK (position IN ('inside', 'outside')),
  verification   text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to   date,
  is_synthetic   boolean NOT NULL DEFAULT false,
  created_by     uuid REFERENCES account (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    integer NOT NULL DEFAULT 1,
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE INDEX area_station_idx ON area (station_id);

-- Smallest physical piece that can be committed. The allocation ledger blocks cells, not units,
-- so unit A and the combined unit A+B can never be committed for the same period.
CREATE TABLE cell (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id     uuid NOT NULL REFERENCES area (id),
  label       text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  size_m2     numeric(12, 2) CHECK (size_m2 > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (area_id, label)
);

-- Commercial unit: what is offered. `space_code` is a business attribute and is NOT unique:
-- the snapshot repeats codes, and a code alone never joins a contract to a unit (BR-029).
CREATE TABLE unit (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id            uuid NOT NULL REFERENCES station (id),
  area_id               uuid REFERENCES area (id),
  space_code            text NOT NULL CHECK (char_length(space_code) BETWEEN 1 AND 80),
  label                 text,
  description           text,
  size_m2               numeric(12, 2) CHECK (size_m2 > 0),
  electricity_w         numeric(12, 2) CHECK (electricity_w > 0),
  height_m              numeric(8, 2) CHECK (height_m > 0),
  length_m              numeric(8, 2) CHECK (length_m > 0),
  width_m               numeric(8, 2) CHECK (width_m > 0),
  floor                 text,
  position              text CHECK (position IN ('inside', 'outside')),
  photos                text[] NOT NULL DEFAULT '{}',
  -- The period the listing is rented by, known even when no amount is stated.
  rent_period           text CHECK (rent_period IN ('year', 'month')),
  origin                text NOT NULL CHECK (origin IN ('import', 'managed', 'fixture')),
  lifecycle             text NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active', 'retired')),
  verification          text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  verified_by           uuid REFERENCES account (id),
  verified_at           timestamptz,
  -- true while an open issue holds this unit back from aggregation, availability and allocation.
  reconciliation_hold   boolean NOT NULL DEFAULT false,
  -- Physical occupancy, latest observation (history in `occupancy`).
  occupancy_state       text NOT NULL DEFAULT 'unknown' CHECK (occupancy_state IN ('occupied', 'vacant', 'unknown')),
  occupant_label        text,
  occupant_logo         text,
  -- Commercial availability, set by a person with authority or reported by the source listing.
  availability          text NOT NULL DEFAULT 'needs_confirmation' CHECK (availability IN ('available', 'upcoming', 'needs_confirmation', 'not_offered')),
  availability_from     date,
  availability_verified boolean NOT NULL DEFAULT false,
  availability_note     text,
  -- Per attribute group: where the current value comes from. Absent key = imported listing, reported, unverified.
  provenance            jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_synthetic          boolean NOT NULL DEFAULT false,
  created_by            uuid REFERENCES account (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  row_version           integer NOT NULL DEFAULT 1,
  CHECK (availability <> 'upcoming' OR availability_from IS NOT NULL)
);
CREATE INDEX unit_station_idx ON unit (station_id);
CREATE INDEX unit_code_idx ON unit (station_id, space_code);
CREATE INDEX unit_listing_idx ON unit (lifecycle, availability, occupancy_state);
CREATE INDEX unit_size_idx ON unit (size_m2);

-- Which cells a unit occupies, with the dates the composition holds.
CREATE TABLE unit_cell (
  unit_id    uuid NOT NULL REFERENCES unit (id) ON DELETE CASCADE,
  cell_id    uuid NOT NULL REFERENCES cell (id),
  valid_from date NOT NULL DEFAULT CURRENT_DATE,
  valid_to   date,
  PRIMARY KEY (unit_id, cell_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);
CREATE INDEX unit_cell_cell_idx ON unit_cell (cell_id);

-- Rental tariff. `listed` is a price copied from the source listing whose type is not stated.
CREATE TABLE tariff (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        uuid NOT NULL REFERENCES unit (id) ON DELETE CASCADE,
  mode           text NOT NULL CHECK (mode IN ('fixed', 'negotiable', 'starting_from', 'range', 'on_request', 'listed')),
  amount         bigint CHECK (amount >= 0),
  upper_amount   bigint CHECK (upper_amount >= 0),
  period         text CHECK (period IN ('year', 'month')),
  -- Same amount per year, so that monthly and yearly tariffs compare on one basis (BR-015).
  annual_amount  bigint GENERATED ALWAYS AS (CASE period WHEN 'year' THEN amount WHEN 'month' THEN amount * 12 END) STORED,
  value_kind     text NOT NULL DEFAULT 'reported' CHECK (value_kind IN ('reported', 'derived', 'estimated', 'simulated')),
  verification   text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  source_kind    text NOT NULL CHECK (source_kind IN ('import', 'dealer', 'nfr', 'system')),
  source_label   text NOT NULL,
  note           text,
  effective_from date NOT NULL,
  effective_to   date,
  recorded_by    uuid REFERENCES account (id),
  recorded_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  -- on request carries no number; every other mode needs one, with its period.
  CHECK ((mode = 'on_request') = (amount IS NULL)),
  CHECK ((amount IS NULL) = (period IS NULL)),
  -- a range needs both ends in order (BR-019); other modes have no upper end.
  CHECK ((mode = 'range') = (upper_amount IS NOT NULL)),
  CHECK (upper_amount IS NULL OR amount <= upper_amount)
);
CREATE UNIQUE INDEX tariff_current_idx ON tariff (unit_id) WHERE effective_to IS NULL;
CREATE INDEX tariff_annual_idx ON tariff (annual_amount) WHERE effective_to IS NULL;

-- Physical occupancy observations.
CREATE TABLE occupancy (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        uuid NOT NULL REFERENCES unit (id) ON DELETE CASCADE,
  state          text NOT NULL CHECK (state IN ('occupied', 'vacant', 'unknown')),
  occupant_label text,
  observed_on    date NOT NULL,
  value_kind     text NOT NULL DEFAULT 'reported' CHECK (value_kind IN ('reported', 'derived', 'estimated', 'simulated')),
  verification   text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  source_kind    text NOT NULL CHECK (source_kind IN ('import', 'dealer', 'nfr', 'system')),
  source_label   text NOT NULL,
  note           text,
  recorded_by    uuid REFERENCES account (id),
  recorded_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX occupancy_unit_idx ON occupancy (unit_id, observed_on DESC, recorded_at DESC);

-- Commercial entitlement: which organisation holds an economic right on a station, on what basis, for
-- which period. Recorded by NFR. It keeps dealer revenue apart from Pertamina's contribution
-- (business rule 21) and is not a mandate: holding an entitlement grants no right to act.
CREATE TABLE entitlement (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id    uuid NOT NULL REFERENCES station (id),
  beneficiary   uuid NOT NULL REFERENCES organization (id),
  basis         text NOT NULL CHECK (basis IN ('dealer_revenue', 'pertamina_contribution', 'management_fee', 'other')),
  note          text NOT NULL CHECK (char_length(note) BETWEEN 5 AND 500),
  starts_on     date NOT NULL,
  ends_on       date,
  verification  text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  recorded_by   uuid NOT NULL REFERENCES account (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on > starts_on)
);
CREATE INDEX entitlement_station_idx ON entitlement (station_id);

-- Allocation ledger: the only source of "this cell is committed for this period".
-- Period is [start, end): a contract to 31 December ends exclusively on 1 January.
-- The exclusion constraint makes a double allocation impossible, whatever the application does.
CREATE TABLE allocation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cell_id         uuid NOT NULL REFERENCES cell (id),
  unit_id         uuid NOT NULL REFERENCES unit (id),
  span            daterange NOT NULL CHECK (NOT isempty(span) AND lower_inc(span) AND NOT upper_inc(span) AND lower(span) IS NOT NULL AND upper(span) IS NOT NULL),
  kind            text NOT NULL CHECK (kind IN ('hold', 'contract')),
  active          boolean NOT NULL DEFAULT true,
  -- The commitment this allocation belongs to. Reservations and contracts arrive in M5; until then
  -- the ledger is exercised with labelled fixtures.
  commitment_kind text NOT NULL CHECK (commitment_kind IN ('fixture', 'reservation', 'contract')),
  commitment_ref  text NOT NULL CHECK (char_length(commitment_ref) BETWEEN 8 AND 128),
  hold_expires_at timestamptz,
  created_by      uuid REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  released_at     timestamptz,
  release_reason  text,
  CHECK (active = (released_at IS NULL)),
  CHECK ((kind = 'hold') OR (hold_expires_at IS NULL)),
  EXCLUDE USING gist (cell_id WITH =, span WITH &&) WHERE (active)
);
-- A replay of the same commitment creates no second allocation.
CREATE UNIQUE INDEX allocation_commitment_idx ON allocation (commitment_kind, commitment_ref, cell_id) WHERE active;
CREATE INDEX allocation_unit_idx ON allocation (unit_id);
CREATE INDEX allocation_cell_idx ON allocation (cell_id) WHERE active;

-- Shortlist of a signed-in account. `tariff_seen` lets the page say "the tariff changed since you saved this".
CREATE TABLE shortlist_item (
  account_id  uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  unit_id     uuid NOT NULL REFERENCES unit (id) ON DELETE CASCADE,
  tariff_seen uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, unit_id)
);

-- Stations created before the import pipeline existed keep their identity: the crosswalk is filled
-- from their source key, so the first pipeline run adopts them instead of creating twins.
INSERT INTO identity_crosswalk (source, object_type, external_key, object_id)
SELECT CASE WHEN is_synthetic THEN 'synthetic-fixture' ELSE 'brightspace-snapshot' END, 'station', source_key, id FROM station
ON CONFLICT DO NOTHING;

-- Version of the public catalogue. Any committed change to the tables the marketplace reads raises it,
-- so the application reloads its read model. One row; the update is transactional with the change.
CREATE TABLE catalog_state (
  id      boolean PRIMARY KEY DEFAULT true CHECK (id),
  version bigint NOT NULL DEFAULT 1
);
INSERT INTO catalog_state DEFAULT VALUES;

CREATE FUNCTION bump_catalog_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE catalog_state SET version = version + 1;
  RETURN NULL;
END $$;

CREATE TRIGGER station_catalog AFTER INSERT OR UPDATE OR DELETE ON station FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER unit_catalog AFTER INSERT OR UPDATE OR DELETE ON unit FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER tariff_catalog AFTER INSERT OR UPDATE OR DELETE ON tariff FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER allocation_catalog AFTER INSERT OR UPDATE OR DELETE ON allocation FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER surrounding_catalog AFTER INSERT OR UPDATE OR DELETE ON station_surrounding FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER city_catalog AFTER INSERT OR UPDATE OR DELETE ON city FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER brand_logo_catalog AFTER INSERT OR UPDATE OR DELETE ON marketplace_brand_logo FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
CREATE TRIGGER issue_catalog AFTER INSERT OR UPDATE OR DELETE ON data_issue FOR EACH STATEMENT EXECUTE FUNCTION bump_catalog_version();
