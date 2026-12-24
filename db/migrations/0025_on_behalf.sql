-- After M6 • A proposal for a company that has no account yet (DEC-429).
--
-- NFR approaches a company before anybody of that company has signed in. Two records are then
-- written by an Officer from what the company said outside the application, each with who said it,
-- when, and what backs it:
--   * the needs of a business format (a brief in force without the company's own confirmation), and
--   * the answer to a location of a proposal.
-- Both are marked as recorded by NFR and stay so marked. They open a discussion and commit nothing:
-- approving a rent, holding a space and signing a contract are still done by the company itself.

-- `basis`: who put the version in force. `tenant`: the company's PIC confirmed it. `recorded_by_nfr`:
-- an Officer recorded what a company without an account conveyed. The PIC may later confirm the same
-- version, which turns the basis into `tenant`; the record of who recorded it stays.
ALTER TABLE brief
  ADD COLUMN basis       text NOT NULL DEFAULT 'tenant' CHECK (basis IN ('tenant', 'recorded_by_nfr')),
  ADD COLUMN recorded_by uuid REFERENCES account (id),
  ADD COLUMN recorded_at timestamptz,
  ADD COLUMN evidence    text CHECK (evidence IS NULL OR char_length(evidence) BETWEEN 10 AND 1000);
ALTER TABLE brief
  ADD CONSTRAINT brief_recorded_has_source CHECK (basis = 'tenant' OR (recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND evidence IS NOT NULL AND conveyed_by IS NOT NULL AND conveyed_on IS NOT NULL));

-- `response_basis`: who gave the answer to the application. `recipient`: the PIC of the receiving
-- company. `recorded_by_nfr`: an Officer, from an answer the company gave outside the application.
ALTER TABLE proposal_item
  ADD COLUMN response_basis       text NOT NULL DEFAULT 'recipient' CHECK (response_basis IN ('recipient', 'recorded_by_nfr')),
  ADD COLUMN response_conveyed_by text CHECK (response_conveyed_by IS NULL OR char_length(response_conveyed_by) BETWEEN 2 AND 120),
  ADD COLUMN response_conveyed_on date,
  ADD COLUMN response_channel     text CHECK (response_channel IS NULL OR response_channel IN ('email', 'letter', 'meeting', 'phone', 'message')),
  ADD COLUMN response_evidence    text CHECK (response_evidence IS NULL OR char_length(response_evidence) BETWEEN 10 AND 1000);
ALTER TABLE proposal_item
  ADD CONSTRAINT proposal_item_recorded_has_source CHECK (response_basis = 'recipient'
    OR (response <> 'pending' AND responded_by IS NOT NULL AND response_conveyed_by IS NOT NULL AND response_conveyed_on IS NOT NULL AND response_channel IS NOT NULL AND response_evidence IS NOT NULL));
