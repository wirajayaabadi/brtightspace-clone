-- 0015_proposal.sql: proposals (PRP-01 .. PRP-03, MAT-09) and the opportunity level of Portfolio Optimization (OPT-02).
--
-- A proposal is NFR's offer of one or several locations to one organisation. It is written as a
-- draft, reviewed as the recipient will see it, and sent. Sending freezes what the recipient reads
-- (snapshot) and the PDF made from it: later changes to units, tariffs or the brief never alter a
-- sent version; they mark it as needing review (MAT-09). A revision is a new version in the same
-- series; earlier versions and the responses given to them stay.
--
-- `internal` and `internal_note` hold NFR's own assessment and anything confidential. They are
-- never part of the snapshot, the PDF or any answer to the recipient.

CREATE TABLE proposal (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id       uuid NOT NULL,
  version_no      integer NOT NULL DEFAULT 1 CHECK (version_no > 0),
  previous_id     uuid REFERENCES proposal (id),
  recipient_org   uuid NOT NULL REFERENCES organization (id),
  title           text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  -- draft: being written. sent: delivered, readable by the recipient. superseded: a newer version was sent. withdrawn: taken back by NFR.
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'superseded', 'withdrawn')),
  -- What the recipient will read besides the locations: overview, opportunity, terms, next action, validity, layers.
  content         jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- NFR only. Never sent.
  internal        jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- The recipient's view, frozen at sending.
  snapshot        jsonb,
  snapshot_digest text CHECK (snapshot_digest ~ '^[0-9a-f]{64}$'),
  pdf_file        uuid REFERENCES file_object (id),
  sent_at         timestamptz,
  sent_by         uuid REFERENCES account (id),
  withdrawn_reason text,
  is_synthetic    boolean NOT NULL DEFAULT false,
  created_by      uuid NOT NULL REFERENCES account (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     integer NOT NULL DEFAULT 1,
  UNIQUE (series_id, version_no),
  CHECK ((status = 'draft') = (sent_at IS NULL) OR status = 'withdrawn'),
  CHECK ((sent_at IS NULL) = (snapshot IS NULL)),
  CHECK ((sent_at IS NULL) = (sent_by IS NULL))
);
CREATE INDEX proposal_recipient_idx ON proposal (recipient_org, sent_at DESC);
CREATE INDEX proposal_series_idx ON proposal (series_id, version_no DESC);
-- One draft per series at a time.
CREATE UNIQUE INDEX proposal_one_draft_idx ON proposal (series_id) WHERE status = 'draft';

-- One location of a proposal: a unit of an opportunity, with the offer as it stood when the item was last refreshed.
CREATE TABLE proposal_item (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id     uuid NOT NULL REFERENCES proposal (id) ON DELETE CASCADE,
  opportunity_id  uuid NOT NULL REFERENCES opportunity (id),
  unit_id         uuid NOT NULL REFERENCES unit (id),
  station_id      uuid NOT NULL REFERENCES station (id),
  position        integer NOT NULL DEFAULT 0,
  -- What the offer rests on. Compared with the present to tell that a sent version needs review.
  unit_version    integer NOT NULL,
  tariff_id       uuid REFERENCES tariff (id),
  tariff_mode     text,
  listed_rent     numeric(16, 2),
  brief_version   integer NOT NULL,
  -- When the offer of this location was last looked at by NFR (creation or refresh). A data issue on the unit that
  -- is resolved after this moment asks for another look (ADM-04).
  reviewed_at     timestamptz NOT NULL DEFAULT now(),
  -- Commercial information the Officer may edit for this proposal. Shown to the recipient.
  note            text CHECK (note IS NULL OR char_length(note) <= 1000),
  -- NFR only. Never sent.
  internal_note   text CHECK (internal_note IS NULL OR char_length(internal_note) <= 2000),
  -- The recipient's answer for this location. `carried`: answered in an earlier version and kept as it was.
  response        text NOT NULL DEFAULT 'pending' CHECK (response IN ('pending', 'accepted', 'rejected', 'revision_requested')),
  response_reason text,
  responded_by    uuid REFERENCES account (id),
  responded_at    timestamptz,
  carried         boolean NOT NULL DEFAULT false,
  UNIQUE (proposal_id, opportunity_id, unit_id),
  CHECK ((response = 'pending') = (responded_at IS NULL)),
  CHECK (response = 'pending' OR response_reason IS NOT NULL)
);
CREATE INDEX proposal_item_opportunity_idx ON proposal_item (opportunity_id);
CREATE INDEX proposal_item_unit_idx ON proposal_item (unit_id);

-- OPT-02: an assessment at the opportunity level keeps the facts it was made on (units, period,
-- rent, fee scenario), so an earlier assessment stays explainable after the opportunity changes.
ALTER TABLE assessment ADD COLUMN context jsonb;
