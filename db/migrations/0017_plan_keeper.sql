-- 0017_plan_keeper.sql: who keeps an expansion plan (EXP-01, demonstration step 7 of M4).
--
-- Until now an Officer could keep a plan only for a prospect nobody had signed in for. The R1
-- demonstration needs an Officer to prepare an expansion plan for a partner that already has an
-- account. Such a plan is NFR's own working document: the tenant does not read it, and it reaches
-- the tenant only as a proposal. The tenant's own plan stays private to its organisation and NFR
-- still does not read it. The keeper is stored, so a plan does not change hands when a prospect
-- registers.

ALTER TABLE plan ADD COLUMN kept_by text NOT NULL DEFAULT 'tenant' CHECK (kept_by IN ('tenant', 'nfr'));

-- Plans made so far by an NFR account were prospect plans kept by NFR.
UPDATE plan p SET kept_by = 'nfr' FROM account a WHERE a.id = p.created_by AND a.role IN ('officer', 'manager');

CREATE INDEX plan_keeper_idx ON plan (kept_by, updated_at DESC);
