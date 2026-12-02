-- ============================================================
-- 014 — Subdomains become an editable, per-school list
-- ------------------------------------------------------------
-- Migration 013 hard-coded the three MATATAG subdomains in a CHECK
-- constraint. For future-proofing, the Administrator can now ADD a
-- subdomain from Manage Competencies, so the list lives in its own table
-- (one list per school, like competencies).
--
--   * competency_subdomains holds the list.
--   * The three MATATAG subdomains are seeded for every school that exists
--     (and the API seeds them lazily for any school that has none yet).
--   * The CHECK on competency_terms.subdomain is dropped; the API now
--     validates the value against the school's list instead.
--
-- Safe to re-run.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS competency_subdomains (
    subdomain_id   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    school_name    TEXT NOT NULL,
    subdomain_name TEXT NOT NULL,
    created_by     UUID REFERENCES users(user_id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_competency_subdomains_school_name
    ON competency_subdomains (school_name, lower(subdomain_name));

ALTER TABLE competency_subdomains ENABLE ROW LEVEL SECURITY;

ALTER TABLE competency_terms DROP CONSTRAINT IF EXISTS competency_terms_subdomain_check;

INSERT INTO competency_subdomains (school_name, subdomain_name)
SELECT s.school_name, d.subdomain_name
FROM (
    SELECT DISTINCT school_name FROM competencies WHERE school_name IS NOT NULL
    UNION
    SELECT DISTINCT school_name FROM users WHERE school_name IS NOT NULL
) s
CROSS JOIN (VALUES
    ('Listening and Reading'),
    ('Speaking and Writing'),
    ('Viewing and Representing')
) AS d(subdomain_name)
ON CONFLICT DO NOTHING;

COMMIT;
