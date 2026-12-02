-- ============================================================
-- 013 — Competencies get a SUBDOMAIN (per term)
-- ------------------------------------------------------------
-- After choosing a term, the Administrator now chooses one of the three
-- MATATAG English subdomains before encoding the competency:
--   Listening and Reading | Speaking and Writing | Viewing and Representing
--
-- The subdomain lives on competency_terms (not competencies) so it follows
-- the same rule as hide/unhide: it belongs to a competency AS OFFERED IN
-- ONE TERM. Existing rows stay NULL ("Unassigned") until the admin assigns
-- them from Manage Competencies. Safe to re-run.
--
-- Backfill (checked against the DepEd MATATAG English Curriculum, Grades 2-10):
--   * Tenses of Verbs  -> Speaking and Writing  (EN#SW "Compose appropriate
--     sentences for clarity and coherence", item "using tenses of verbs")
--   * Figures of Speech -> Listening and Reading (EN#LR "Comprehend literary
--     texts", item "analyzing figures of speech to get and clarify meaning")
-- Only rows that have no subdomain yet are filled, so re-running never
-- overwrites a choice the Administrator made. Any other competency stays
-- "Unassigned" until the admin picks one.
-- ============================================================

BEGIN;

ALTER TABLE competency_terms ADD COLUMN IF NOT EXISTS subdomain TEXT;

ALTER TABLE competency_terms DROP CONSTRAINT IF EXISTS competency_terms_subdomain_check;
ALTER TABLE competency_terms ADD CONSTRAINT competency_terms_subdomain_check
    CHECK (subdomain IS NULL OR subdomain IN (
        'Listening and Reading',
        'Speaking and Writing',
        'Viewing and Representing'
    ));

UPDATE competency_terms ct
   SET subdomain = 'Speaking and Writing'
  FROM competencies c
 WHERE c.competency_id = ct.competency_id
   AND ct.subdomain IS NULL
   AND lower(c.competency_name) = 'tenses of verbs';

UPDATE competency_terms ct
   SET subdomain = 'Listening and Reading'
  FROM competencies c
 WHERE c.competency_id = ct.competency_id
   AND ct.subdomain IS NULL
   AND lower(c.competency_name) = 'figures of speech';

COMMIT;
