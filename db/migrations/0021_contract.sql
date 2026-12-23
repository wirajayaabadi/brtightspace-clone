-- M5-4 • Contract (CTR-01 to CTR-04, closes G06) and its private documents (G08).
--
-- Five facts that are kept apart, each with its own record and its own moment:
--   Opportunity Won    the contractual allocation is on the ledger (opportunity.status = 'won');
--   Contract Signed    the signed document is on record (contract.signed_at);
--   Contract Active    the effective date has come and the conditions were checked (contract.activated_at);
--   Outlet Operational the outlet opened, as a person recorded it (contract.operational_on);
--   Revenue Realized   not recorded at M5 (monitoring, M6).
-- A contract is between one tenant organisation and the mandate holder of one station.

CREATE TABLE contract_template (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key          text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{2,40}$'),
  version      integer NOT NULL CHECK (version > 0),
  title        text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  -- Plain text. Lines starting with "# " are headings; {{name}} is replaced by a value of the agreed terms.
  body         text NOT NULL CHECK (char_length(body) BETWEEN 50 AND 40000),
  status       text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'retired')),
  -- 'demo': sample wording, not a legal text approved by Pertamina.
  label        text NOT NULL DEFAULT 'demo' CHECK (label IN ('demo', 'approved')),
  note         text CHECK (char_length(note) <= 1000),
  created_by   uuid REFERENCES account (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  retired_at   timestamptz,
  UNIQUE (key, version)
);
CREATE UNIQUE INDEX contract_template_published_idx ON contract_template (key) WHERE status = 'published';

CREATE SEQUENCE contract_number_seq;

CREATE TABLE contract (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number           text NOT NULL UNIQUE,
  opportunity_id   uuid NOT NULL REFERENCES opportunity (id),
  organization_id  uuid NOT NULL REFERENCES organization (id),
  station_id       uuid NOT NULL REFERENCES station (id),
  -- The agreed offer version the terms were taken from. A renewal has its own terms and names its predecessor instead.
  version_id       uuid REFERENCES offer_version (id),
  predecessor_id   uuid REFERENCES contract (id),
  template_id      uuid NOT NULL REFERENCES contract_template (id),
  -- Terms. Period [from, to): `period_to` is the first day that is free again.
  period_from      date NOT NULL,
  period_to        date NOT NULL,
  annual_rent      bigint NOT NULL CHECK (annual_rent > 0),
  payment_schedule text NOT NULL CHECK (payment_schedule IN ('annual_upfront', 'semiannual', 'quarterly', 'monthly')),
  deposit          bigint CHECK (deposit >= 0),
  included_services text CHECK (char_length(included_services) <= 1000),
  conditions       text CHECK (char_length(conditions) <= 2000),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'signed', 'active', 'expired', 'terminated', 'cancelled')),
  current_document_id uuid,
  -- Contract Signed.
  signed_on        date,
  signed_at        timestamptz,
  signed_by        uuid REFERENCES account (id),
  signed_document_id uuid,
  -- Whether the space is committed to this contract on the ledger. 'missing': signed, but the space
  -- could not be committed; activation is held and the case was escalated.
  allocation_state text NOT NULL DEFAULT 'none' CHECK (allocation_state IN ('none', 'secured', 'missing', 'ended')),
  allocation_problem text,
  secured_at       timestamptz,
  escalated_at     timestamptz,
  -- Contract Active.
  activated_at     timestamptz,
  activated_by     uuid REFERENCES account (id),
  -- Outlet Operational: a separate fact, recorded by a person.
  operational_on   date,
  operational_note text CHECK (char_length(operational_note) <= 1000),
  operational_recorded_by uuid REFERENCES account (id),
  operational_recorded_at timestamptz,
  -- The end: the period ran out, a Manager ended it, or it was cancelled before signature.
  ended_on         date,
  ended_at         timestamptz,
  ended_by         uuid REFERENCES account (id),
  end_reason       text CHECK (char_length(end_reason) <= 1000),
  is_synthetic     boolean NOT NULL DEFAULT false,
  created_by       uuid NOT NULL REFERENCES account (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  row_version      integer NOT NULL DEFAULT 1,
  CHECK (period_from < period_to),
  CHECK (version_id IS NOT NULL OR predecessor_id IS NOT NULL),
  CHECK ((status IN ('signed', 'active', 'expired', 'terminated')) = (signed_at IS NOT NULL) OR status = 'cancelled'),
  CHECK ((status IN ('expired', 'terminated', 'cancelled')) = (ended_at IS NOT NULL)),
  -- Active means the space is committed. There is no active contract without its allocation.
  CHECK (status <> 'active' OR (allocation_state = 'secured' AND activated_at IS NOT NULL)),
  CHECK (allocation_state IN ('none', 'ended') OR signed_at IS NOT NULL),
  CHECK (operational_on IS NULL OR activated_at IS NOT NULL)
);
-- One contract in the making per opportunity (a renewal counts on its own), and one renewal in the making per predecessor.
CREATE UNIQUE INDEX contract_open_idx ON contract (opportunity_id) WHERE status IN ('draft', 'in_review', 'approved') AND predecessor_id IS NULL;
CREATE UNIQUE INDEX contract_agreed_idx ON contract (opportunity_id) WHERE status IN ('signed', 'active') AND predecessor_id IS NULL;
CREATE UNIQUE INDEX contract_renewal_idx ON contract (predecessor_id) WHERE status <> 'cancelled';
CREATE INDEX contract_org_idx ON contract (organization_id, status);
CREATE INDEX contract_station_idx ON contract (station_id, status);
CREATE INDEX contract_period_idx ON contract (period_to) WHERE status IN ('signed', 'active');

CREATE TABLE contract_unit (
  contract_id uuid NOT NULL REFERENCES contract (id) ON DELETE CASCADE,
  unit_id     uuid NOT NULL REFERENCES unit (id),
  annual_rent bigint NOT NULL CHECK (annual_rent > 0),
  PRIMARY KEY (contract_id, unit_id)
);
CREATE INDEX contract_unit_unit_idx ON contract_unit (unit_id);

-- The terms of a contract are what was agreed. They are written once. A renewal is a new contract
-- that names this one, so the rent history of an earlier period is never overwritten (BR-083).
CREATE FUNCTION contract_terms_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'contract_unit' THEN
    RAISE EXCEPTION 'the units of a contract are not changed' USING ERRCODE = '23514', CONSTRAINT = 'contract_terms_fixed';
  END IF;
  IF (NEW.opportunity_id, NEW.organization_id, NEW.station_id, NEW.version_id, NEW.predecessor_id, NEW.period_from, NEW.period_to, NEW.annual_rent, NEW.payment_schedule, NEW.deposit, NEW.included_services, NEW.conditions, NEW.number)
     IS DISTINCT FROM (OLD.opportunity_id, OLD.organization_id, OLD.station_id, OLD.version_id, OLD.predecessor_id, OLD.period_from, OLD.period_to, OLD.annual_rent, OLD.payment_schedule, OLD.deposit, OLD.included_services, OLD.conditions, OLD.number) THEN
    RAISE EXCEPTION 'the terms of contract % are not changed; a renewal is a new contract', OLD.number USING ERRCODE = '23514', CONSTRAINT = 'contract_terms_fixed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_terms_guard BEFORE UPDATE ON contract FOR EACH ROW EXECUTE FUNCTION contract_terms_guard();
CREATE TRIGGER contract_unit_guard BEFORE UPDATE OR DELETE ON contract_unit FOR EACH ROW EXECUTE FUNCTION contract_terms_guard();

-- Document versions. Approvals point at one version: a changed document is a new version that nobody has approved yet (BR-081).
CREATE TABLE contract_document (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contract (id) ON DELETE CASCADE,
  version_no  integer NOT NULL CHECK (version_no > 0),
  -- 'draft': the text the parties review. 'signed': the signed copy, recorded once.
  kind        text NOT NULL CHECK (kind IN ('draft', 'signed')),
  -- 'template': made by the system from the template and the agreed terms. 'upload': a file a person provided.
  source      text NOT NULL CHECK (source IN ('template', 'upload')),
  file_id     uuid NOT NULL REFERENCES file_object (id),
  sha256      text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  clauses     text CHECK (char_length(clauses) <= 8000),
  note        text CHECK (char_length(note) <= 1000),
  -- 'withdrawn': taken back by NFR (wrong file); the parties can no longer open it.
  state       text NOT NULL DEFAULT 'current' CHECK (state IN ('current', 'superseded', 'withdrawn')),
  withdrawn_at timestamptz,
  withdrawn_by uuid REFERENCES account (id),
  withdrawn_reason text CHECK (char_length(withdrawn_reason) <= 1000),
  created_by  uuid NOT NULL REFERENCES account (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, version_no),
  CHECK ((state = 'withdrawn') = (withdrawn_at IS NOT NULL))
);
CREATE UNIQUE INDEX contract_document_signed_idx ON contract_document (contract_id) WHERE kind = 'signed' AND state <> 'withdrawn';
ALTER TABLE contract ADD CONSTRAINT contract_current_document_fk FOREIGN KEY (current_document_id) REFERENCES contract_document (id);
ALTER TABLE contract ADD CONSTRAINT contract_signed_document_fk FOREIGN KEY (signed_document_id) REFERENCES contract_document (id);

-- Who approved or sent back which document version, in which capacity. The tenant's PIC, the
-- mandate holder of the station (with the mandate it acted under) and a Manager of NFR.
CREATE TABLE contract_approval (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id   uuid NOT NULL REFERENCES contract (id) ON DELETE CASCADE,
  document_id   uuid NOT NULL REFERENCES contract_document (id) ON DELETE CASCADE,
  side          text NOT NULL CHECK (side IN ('tenant', 'dealer', 'nfr')),
  actor_account uuid NOT NULL REFERENCES account (id),
  actor_role    text NOT NULL,
  mandate_id    uuid REFERENCES mandate (id),
  decision      text NOT NULL CHECK (decision IN ('approve', 'return')),
  reason        text CHECK (char_length(reason) <= 1000),
  at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, side),
  CHECK ((side = 'dealer') = (mandate_id IS NOT NULL)),
  CHECK (decision = 'approve' OR char_length(reason) >= 5)
);
-- An approval is given to the version under review, never to one that was replaced or taken back.
CREATE FUNCTION contract_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d record;
BEGIN
  SELECT cd.state, cd.kind, cd.contract_id, c.current_document_id, c.status INTO d FROM contract_document cd JOIN contract c ON c.id = cd.contract_id WHERE cd.id = NEW.document_id FOR SHARE OF c;
  IF d.contract_id <> NEW.contract_id OR d.kind <> 'draft' OR d.state <> 'current' OR d.current_document_id <> NEW.document_id OR d.status <> 'in_review' THEN
    RAISE EXCEPTION 'document % is not the version under review', NEW.document_id USING ERRCODE = '23514', CONSTRAINT = 'contract_approval_current';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_approval_guard BEFORE INSERT ON contract_approval FOR EACH ROW EXECUTE FUNCTION contract_approval_guard();
CREATE RULE contract_approval_no_update AS ON UPDATE TO contract_approval DO INSTEAD NOTHING;

CREATE TABLE contract_event (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id uuid NOT NULL REFERENCES contract (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('drafted', 'revised', 'submitted', 'approved', 'returned', 'fully_approved', 'document_withdrawn', 'signed', 'allocation_secured', 'allocation_missing', 'escalated',
                                            'activated', 'activation_refused', 'outlet_opened', 'expired', 'terminated', 'cancelled', 'renewal_drafted')),
  from_status text,
  to_status   text,
  actor_account uuid REFERENCES account (id),
  actor_role  text,
  reason      text CHECK (char_length(reason) <= 1000),
  payload     jsonb NOT NULL DEFAULT '{}',
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_event_idx ON contract_event (contract_id, at DESC, id DESC);

ALTER TABLE reservation ADD CONSTRAINT reservation_contract_fk FOREIGN KEY (contract_id) REFERENCES contract (id);

-- The ledger: a row of a contract names a contract that exists, as a row of a reservation names a reservation.
CREATE OR REPLACE FUNCTION allocation_commitment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.commitment_kind = 'reservation' AND NOT EXISTS (SELECT 1 FROM reservation r WHERE r.id::text = NEW.commitment_ref) THEN
    RAISE EXCEPTION 'allocation names reservation % which does not exist', NEW.commitment_ref USING ERRCODE = '23503', CONSTRAINT = 'allocation_reservation_fk';
  END IF;
  IF NEW.commitment_kind = 'reservation' AND NEW.kind = 'hold' AND NEW.hold_expires_at IS NULL THEN
    RAISE EXCEPTION 'a reservation hold needs an expiry' USING ERRCODE = '23514', CONSTRAINT = 'allocation_hold_expiry';
  END IF;
  IF NEW.commitment_kind = 'contract' AND NEW.commitment_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND NOT EXISTS (SELECT 1 FROM contract c WHERE c.id::text = NEW.commitment_ref) THEN
    RAISE EXCEPTION 'allocation names contract % which does not exist', NEW.commitment_ref USING ERRCODE = '23503', CONSTRAINT = 'allocation_contract_fk';
  END IF;
  RETURN NEW;
END $$;

-- Private files of a contract: the document versions and the signed copy (G08).
ALTER TABLE file_object DROP CONSTRAINT file_object_purpose_check;
ALTER TABLE file_object ADD CONSTRAINT file_object_purpose_check CHECK (purpose IN ('proposal_snapshot', 'message_attachment', 'survey_evidence', 'opportunity_evidence', 'simulation_export', 'contract_document', 'contract_signed'));
ALTER TABLE file_object DROP CONSTRAINT file_object_object_type_check;
ALTER TABLE file_object ADD CONSTRAINT file_object_object_type_check CHECK (object_type IN ('proposal', 'message', 'opportunity', 'activity', 'simulation', 'contract'));

ALTER TABLE opportunity_event DROP CONSTRAINT opportunity_event_kind_check;
ALTER TABLE opportunity_event ADD CONSTRAINT opportunity_event_kind_check CHECK (kind IN (
  'promoted', 'interest', 'transition', 'owner_changed', 'next_action', 'unit_confirmed', 'unit_declined', 'unit_rejected', 'unit_withdrawn',
  'activity_added', 'activity_done', 'activity_cancelled', 'survey_recorded', 'proposal_sent', 'proposal_response', 'assessment_recorded', 'thread_opened', 'note',
  'offer_made', 'offer_revised', 'offer_approved', 'offer_agreed', 'offer_rejected', 'offer_withdrawn', 'offer_expired', 'offer_void',
  'bid_invited', 'bid_submitted', 'award_recorded', 'award_accepted', 'award_withdrawn', 'round_closed',
  'reservation_made', 'reservation_released', 'reservation_expired', 'reservation_conflict',
  'contract_drafted', 'contract_revised', 'contract_approved', 'contract_signed', 'contract_activated', 'contract_ended', 'contract_renewed', 'contract_cancelled', 'contract_escalated'));

-- A sample template so that the flow can be shown. Its wording is a demo, not a legal text of Pertamina.
INSERT INTO contract_template (key, version, title, label, note, body) VALUES ('lease_standard', 1, 'Perjanjian Sewa Ruang Usaha (contoh)', 'demo',
  'Contoh susunan pasal untuk demo. Bukan naskah hukum resmi; berlaku sampai NFR menerbitkan templat yang disahkan.',
$body$# Para Pihak
Perjanjian nomor {{contract_number}} ini dibuat antara {{dealer_name}} sebagai pemegang mandat pengelolaan {{station}} (selanjutnya "Pengelola") dan {{tenant_name}} untuk brand {{brand_name}} (selanjutnya "Penyewa"), dengan fasilitasi PT Pertamina (Persero) melalui fungsi Non Fuel Retail.

# Pasal 1. Objek Sewa
Pengelola menyewakan kepada Penyewa ruang usaha berikut di {{station}}:
{{unit_table}}

# Pasal 2. Jangka Waktu
Sewa berlaku sejak {{period_from}} sampai dengan {{period_until}}. Ruang kembali tersedia pada {{period_to}}.

# Pasal 3. Harga Sewa dan Pembayaran
Harga sewa seluruh objek adalah {{annual_rent}} per tahun, atau {{period_rent}} untuk seluruh jangka waktu. Pembayaran dilakukan {{payment_schedule}}. Uang jaminan: {{deposit}}.

# Pasal 4. Layanan yang Termasuk
{{included_services}}

# Pasal 5. Syarat Khusus
{{conditions}}

# Pasal 6. Ketentuan Tambahan
{{clauses}}

# Pasal 7. Dasar Kesepakatan
Nilai dan jangka waktu pada perjanjian ini diambil dari {{basis}}. Perubahan nilai atau jangka waktu hanya dilakukan melalui kesepakatan baru para pihak.
$body$);
