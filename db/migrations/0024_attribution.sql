-- M6-4 • Business attribution (BI-04, BR-088).
--
-- One classification per opened outlet, with its reason and the evidence it was decided on. A new
-- decision replaces the current one; the earlier ones stay on record. The classification says how the
-- lead reached the platform. It is a record of the trail, not proof of cause.

CREATE TABLE attribution (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opening_id    uuid NOT NULL REFERENCES opening (id),
  channel       text NOT NULL CHECK (channel IN ('generated', 'assisted', 'organic', 'unknown')),
  reason        text NOT NULL CHECK (char_length(reason) BETWEEN 5 AND 1000),
  -- The facts read from the history of the case when the decision was taken, and what they supported.
  evidence      jsonb NOT NULL,
  suggested     text NOT NULL CHECK (suggested IN ('generated', 'assisted', 'organic', 'unknown')),
  status        text NOT NULL DEFAULT 'current' CHECK (status IN ('current', 'superseded')),
  decided_by    uuid NOT NULL REFERENCES account (id),
  decided_role  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz,
  CHECK ((status = 'superseded') = (superseded_at IS NOT NULL))
);
CREATE UNIQUE INDEX attribution_current_idx ON attribution (opening_id) WHERE status = 'current';
CREATE INDEX attribution_opening_idx ON attribution (opening_id, created_at);
