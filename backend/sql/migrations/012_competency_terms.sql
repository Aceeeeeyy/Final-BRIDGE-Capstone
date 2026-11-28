-- ============================================================
-- 012 — Competencies are organised per TERM
-- ------------------------------------------------------------
-- The Administrator now picks a term (Term 1 / 2 / 3) first and then
-- encodes the competencies for that term. A competency stays ONE row per
-- school (so history and the Competency Trend keep working across terms);
-- which terms it is offered in lives in this link table.
--
-- Hide / Unhide now works per term: is_active here controls whether the
-- competency is offered for NEW tests of that term. Existing questions and
-- results are never touched.
--
-- Safe to re-run. Every existing competency is linked to all three terms
-- (keeping its current hidden/visible state) so nothing disappears the day
-- this is deployed; the admin then removes what does not belong.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS competency_terms (
    competency_id UUID    NOT NULL REFERENCES competencies(competency_id) ON DELETE CASCADE,
    term          TEXT    NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (competency_id, term)
);

CREATE INDEX IF NOT EXISTS idx_competency_terms_term ON competency_terms (term);

-- Same as every other table in this project: RLS on, no policies. The backend
-- uses the service-role key (which bypasses RLS); browsers using the anon or
-- authenticated keys get no access at all.
ALTER TABLE competency_terms ENABLE ROW LEVEL SECURITY;

INSERT INTO competency_terms (competency_id, term, is_active)
SELECT c.competency_id, t.term, c.is_active
FROM competencies c
CROSS JOIN (VALUES ('Term 1'), ('Term 2'), ('Term 3')) AS t(term)
ON CONFLICT (competency_id, term) DO NOTHING;

COMMIT;
