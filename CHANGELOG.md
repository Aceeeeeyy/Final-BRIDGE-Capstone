# BRIDGE — Pre-defense hardening and bug-fix pass

## ⚠️ Action required
1. In `backend/`, run **`npm install`** (new package `express-async-errors`; `zod` upgraded to 4.x and `openai` to 7.x to clear the `npm audit` findings; `body-parser` patched). `npm audit --omit=dev` now reports 0 vulnerabilities.
2. In `frontend/`, run `npm install` (no new packages; the project's own lint/build are unchanged).
3. No database change and no new environment variables.

## Backend
- **AI reports were being cut off** on the Claude, OpenAI and DeepSeek providers (`max_tokens` was 1024 for a 750–900-word report). Raised to 3000.
- **Async errors can no longer crash the server.** Express 4 does not catch rejected async handlers; `express-async-errors` now forwards them to the error handler, and a process-level `unhandledRejection` logger is in place.
- **New `middleware/errorHandler.js`.** Malformed JSON now returns 400 (was 500), oversized or non-CSV uploads return 413 / 400 with a friendly message (were 500), and genuine server faults return a generic message instead of leaking database/library error text (details are logged server-side only).
- **AI generation is rate limited per user** (`aiGenerateLimiter`, 15 requests / 15 minutes) because every call is a paid request to the AI provider. `/ai-intervention/generate` also answers 404 instead of throwing if the assessment/competency lookup comes back empty.
- **Audit-log IP addresses can no longer be forged.** They now use `req.ip` (which honours `trust proxy`) instead of the client-controlled left-most `X-Forwarded-For` value.
- Schemas made zod-4 compatible (`message:` / `code: 'custom'`; identical behaviour on zod 3).
- New tests: `middleware/__tests__/errorHandler.test.js` and `validation/__tests__/schemas.test.js` (backend suite: 64 → 84 tests).

## Frontend
- **Navigation no longer rebuilds the whole page.** `RequireAuth` and the teacher/admin layouts were declared inside `AppRoutes`, so React treated them as brand-new components on every render and remounted the sidebar and page on every navigation. They are now module-level components.
- **Expired sessions are handled.** When the refresh token can no longer be used, the app clears the session and returns to the login page with a "Your session has expired" notice (previously it stayed on screens that only showed errors). Applies to normal requests, CSV upload and PDF export. A corrupted `bridge-user` value in storage no longer blanks the app.
- **Faster first load.** Dashboard, Upload, Archives, AI Intervention, admin pages, etc. are now code-split (main bundle 882 KB → 287 KB). Logos resized from 2000×2000 to 512×512 (1.9 MB → 0.26 MB) and the favicon is a proper 128 px `public/favicon.png`.
- **Lint is clean** (was 22 problems): removed unused `React` imports, fixed a mis-written `eslint-disable` in `ManageCompetencies.jsx`, and turned off `react-hooks/set-state-in-effect` in `eslint.config.js` with a written reason (it flags the standard cancel-safe "fetch when the selection changes" effect, which is correct as written).
- **School year is now a drop-down** in the test builder (Upload page): SY 2026-2027, 2027-2028, 2028-2029, 2029-2030. Each option is saved as the plain `YYYY-YYYY` text the database column and API expect. The current school year is pre-selected (and sent when the draft is created, so what is shown is what is saved); a test already filed under a year outside the list still shows it. Backend `schoolYear` validation now also requires two consecutive years (2026-2028 is rejected).
- Replaced the Vite template README with real setup, `VITE_API_URL`, and auth notes. `backend/frontend-integration/api.js` re-synced with `frontend/src/services/api.js`.

## Deployment
- `backend/package.json` now declares `"engines": { "node": ">=22" }` (the upgraded `openai` package requires Node 22+; Render reads this to pick the Node version).
- New `frontend/vercel.json` rewrites every path to `index.html`, so refreshing or bookmarking a page like `/teacher/dashboard` works on Vercel instead of returning 404.

## Not changed
- Anyone can still choose the Administrator role and any school at signup (unchanged by decision).
- `backend/.env` is still present in the project folder; keep it out of anything you share.

---

# BRIDGE — NIST-aligned password rules at signup + button wording

- **Sign Up now enforces NIST SP 800-63B-4 password rules** (password is one factor next to the emailed code, so the MFA minimum applies): at least 8 characters; up to 128 allowed (NIST requires accepting at least 64), spaces and any characters allowed; **no** forced symbol/uppercase/number rules; rejected if it is on the common/breached list (also with trailing digits/symbols or letter-for-symbol swaps such as `p@ssw0rd2026`), repetitive or sequential (`aaaaaaaa`, `12345678`, `abcd1234`), or built from the user's name, email, or "BRIDGE".
- The Sign Up page shows a live checklist and the **Sign Up button stays disabled until the password passes**. The same check runs in the backend (`signupSchema`), so it cannot be bypassed by calling the API directly. The Reset Password page has the same live checklist and disabled button, and the reset-password route uses the same backend check.
- The old strength meter (which rewarded symbols/uppercase) was removed; the "qwerty101" placeholder, which the new rules reject, is now "At least 8 characters".
- Login Verification page: button text changed from "Verify & Log In" to "Verify and Log In".
- Files: `frontend/src/utils/passwordPolicy.js` and `backend/src/utils/passwordPolicy.js` (new, identical), `SignUp.jsx`, `ResetPassword.jsx`, `VerifyLogin.jsx`, `backend/src/validation/schemas.js`, `backend/src/utils/__tests__/passwordPolicy.test.js` (new).
- No new packages, no new environment variables, no database change.

---

# BRIDGE — Schools are independent (competencies, archives, admin access)

Each school's data is now separate from every other school's. An Administrator still chooses their school at signup, but can only see and change data that belongs to that school.

## ⚠️ Action required (do it in this order)
1. **Back up the Supabase database.**
2. **Run `backend/sql/migrations/011_competencies_per_school.sql`** in the Supabase SQL editor (safe to run twice). It gives every school its own copy of the competency list and moves all existing questions, results and interventions to their own school's copy. Run it **before** the new backend code goes live: the new code expects `competencies.school_name`.
3. Deploy / restart the backend. No new packages and no new environment variables. The frontend is unchanged.

## What changed
- **Competencies are per school.** Editing, adding or retiring one in School A no longer affects School B. Names are unique per school, ignoring case. A question can only use a competency from the teacher's own school (400 otherwise).
- **Admins are limited to their own school** everywhere. One shared check (`canAccessOwner` in `middleware/auth.js`) now decides access: a teacher sees only their own records; an administrator sees only records of teachers in the same school (school taken from the signed login token). It fails closed. It replaces the old rule that let any administrator open any assessment.
- **Lists scoped to the admin's school:** Archives recommendations (`GET /api/ai-intervention`), Archives PDFs (`GET /api/reports`), tests list (`GET /api/assessments`), dashboard test dropdown (`GET /api/dashboard`), audit logs.
- **Single-record routes scoped:** dashboard, item analysis, student gaps, assessments (view/edit/publish/delete), CSV upload, AI generate/review, PDF export, report logging and deletion.
- Files: `backend/src/middleware/auth.js`, `backend/src/routes/{aiIntervention,assessments,auditLogs,competencies,dashboard,reports,upload}.js`, `backend/sql/migrations/011_competencies_per_school.sql` (new).

## Verification performed
- 72 end-to-end checks passed against the real `schema.sql` + migrations 001-011 on PostgreSQL, behind PostgREST (the engine Supabase uses), running the real Express app, with two admins and three teachers in two schools. They cover the lists, every single-record route in both directions, same-school access still working, a real PDF export, competency independence, and the School Overview numbers.
- Migration 011 was run on seeded data from three schools: every question, result and intervention (6 / 6 / 3) ended up pointing at its own school's competency, no PDF record was lost, and a second run changed nothing.
- `npm test` in `backend/`: 55 passing. `npm run build` in `frontend/` succeeds.
- **Not tested:** the live Supabase project itself. After deploying, log in as an admin of each school and check that Archives, the tests list and Manage Competencies show different data.
- **Not changed (by decision):** anyone can still choose Administrator and any school at signup, so a new admin of a school can see that school's data.

---

# BRIDGE — Item Analysis & Competency Trend math fixes

- **Item Analysis now uses ALL students.** Right/wrong counts per question (correct + wrong = students who took the test; wrong includes blanks, with the blank count shown). The discrimination index is now the item-rest (corrected point-biserial) correlation across all students, replacing the top/bottom-27% split. Same bands (<0 Needs Review, <0.20 Needs Improvement, <0.30 Fair, <0.40 Good, else Excellent) and same 10 / 30 student reliability thresholds.
- **Trend: `totalItems` was items x students** (e.g. 5 items x 30 students showed "150 items"). It now reports the real number of items; the old figure is `itemResponses`. Points built on fewer than 5 items are marked tentative (`enoughEvidence`).
- **Trend, Administrator view was not limited to the admin's school.** It is now filtered by `students.school_name`.
- Files: `grading.js`, `dashboard.js`, `Dashboard.jsx`, `grading.test.js`. Run `npm test` once (the sandbox could not run vitest; the same checks were run with plain node).

---

# BRIDGE — Email login code (two-step login)

After the email and password are accepted, BRIDGE now emails a 6-digit code ("you are trying to log in to BRIDGE") and the user must type it before they are fully logged in. It works like the signup email verification: the code is sent and checked by Supabase Auth, so it uses the same SMTP setup already in place.

## ⚠️ Action required
1. **Edit one email template in Supabase** (Dashboard → Authentication → Emails → Templates → **Magic Link**). Paste the contents of `backend/email-templates/login-code.html` and set the subject to `Your BRIDGE login code`. Without this, the email will go out with Supabase's default Magic Link wording and a link instead of your message. The template must contain `{{ .Token }}`.
2. No SQL migration is needed. No new environment variables.
3. Keep `backend/.env` out of the zip (it was included again) and rotate any keys it contains.

## How it works
| Step | Request | What happens |
|---|---|---|
| 1 | `POST /api/auth/login` `{ email, password }` | Same checks as before (lockout, password, verified email). If they pass, a code is emailed and the response is `{ requiresTwoFactor: true, email, challengeToken }`. **No access/refresh token is issued.** |
| 2 | `POST /api/auth/login/verify` `{ challengeToken, code }` | Checks the code. Only now are the access and refresh tokens issued. |
| – | `POST /api/auth/login/resend-code` `{ challengeToken }` | Sends a fresh code (60 s cooldown in the UI). |

Design decisions worth knowing:
- **`challengeToken`** is a 10-minute signed token that proves the password step just passed. It is signed with a key derived from `JWT_SECRET`, so it cannot be used as an access token and vice versa. Without it, the code alone would be a way to log in **without the password** (Supabase's anon key is public, so anyone can make Supabase email a code to any address).
- **Wrong codes count toward the same lockout** as wrong passwords (5 failures → 15-minute lock), so the 6-digit code can't be brute-forced. The counter resets only after a fully successful login.
- The token travels in React Router state, not the URL or localStorage, so refreshing the code page sends the user back to the login page.
- Audit log: `LOGIN_CODE_SENT`, `LOGIN_CODE_FAILED`, and `LOGIN` (now with `twoFactor: true`).
- Unverified-email accounts still get the existing "verify your email" flow first.

## Files
`backend/src/routes/auth.js`, `backend/src/utils/loginChallenge.js` (new), `backend/src/validation/schemas.js`, `backend/src/middleware/rateLimiters.js`, `backend/email-templates/login-code.html` (new), `frontend/src/components/pages/VerifyLogin.jsx` (new), `frontend/src/App.jsx`, `frontend/src/services/api.js`, tests in `backend/src/utils/__tests__/loginChallenge.test.js` and `backend/src/routes/__tests__/authLoginCode.test.js` (new).

## Verification performed
- `npm test` in `backend/`: 53 passing (36 existing + 17 new). The route tests run the real `auth.js` against a mocked Supabase and cover: no tokens after step 1, tokens only after the right code, wrong password sends no code, a valid code without a valid challenge is refused, a code belonging to another account is refused, lockout after 5 wrong codes, locked accounts can't verify, resend, and rate-limited sends.
- `npm run build` in `frontend/` succeeds. `npm run lint` reports the same 4 `react-hooks/static-components` errors in `App.jsx` as before this change (layouts defined inside the component); none were added.
- **Not tested:** a real email send. That depends on your Supabase template/SMTP, so please do one live login after step 1 above.

---

# BRIDGE — Learning-gap accuracy fixes (math review)

Fixes found when the calculations were checked against the system's main purpose: identifying real learning gaps without misleading results. DepEd descriptor bands are intentionally unchanged.

## ⚠️ Action required
1. **Run `backend/sql/migrations/010_school_year.sql`** in the Supabase SQL Editor (adds `assessments.school_year`, backfilled from `created_at`; Jun–Dec → `YYYY-YYYY+1`, Jan–May → `YYYY-1-YYYY`). Review the backfill if a test belongs to a different school year than the one it was created in.
2. No other migration is needed. The evidence rule is derived at read time, so existing results are corrected automatically.
3. Keep `backend/.env` out of the zip and rotate any keys it contains.

## What changed
| # | Problem | Fix | Files |
|---|---|---|---|
| 1 | Class average hid struggling students (12×100% + 8×50% = "80%, Satisfactory") | Every competency now also shows **N of M students below 80%** and its scope (**Small group** / **Class-wide**, at ≥50% of students). Bar labels show one decimal, so 79.6% no longer displays as "80%". | `dashboard.js`, `Dashboard.jsx` |
| 2 | Few items made the 80% rule meaningless (3–4 items: one slip = "Learning Gap") | Competencies with fewer than **5 items** report **Insufficient Evidence** (`MIN_ITEMS_FOR_EVIDENCE` in `grading.js`). They are excluded from "least/highest mastered", from AI auto-generation, and are labelled "Few items". | `grading.js`, `dashboard.js`, `aiIntervention.js`, `AIIntervention.jsx` |
| 3 | Descriptors | Unchanged (follows DepEd). | — |
| 4 | Trend averaged result percentages (a 2-item quiz = a 20-item exam) and merged different school years | Trend is **item-weighted** (`SUM(correct)/SUM(total)`), grouped by **school year + term**, with school-year and **section** filters; each point shows items / students / tests behind it. Section comes from ZipGrade's `QuizClass`. The trend is labelled as indicative (different tests differ in difficulty). | `dashboard.js`, `grading.js`, `Dashboard.jsx`, `QuestionBuilder.jsx`, `upload.js`, `assessments.js`, `schemas.js`, `010_school_year.sql` |
| 5 | Discrimination index depended on database row order when scores tied, and ran on tiny classes | Deterministic tie-break (student_id); not computed under **10** students; **10–29** shown as *indicative only* (not used to flag items; such items read "Limited Data"); **30+** fully reliable. | `grading.js` (`rankForDiscrimination`), `dashboard.js`, `Dashboard.jsx` |
| 6 | No view of who has a gap in which competency | New `GET /api/dashboard/:assessmentId/student-gaps` and a **Learning Gaps by Student and Competency** table (anonymized codes, correct/total, %, status, "only students with a gap" filter). Score Tracking also shows %. | `dashboard.js`, `api.js`, `Dashboard.jsx` |
| 7 | AI only received class counts, so advice was generic | The prompt now includes items per competency, the 80% cutoff, scope (class-wide vs small-group), score spread, per-item % correct and the **most common wrong answer** (with its option text), plus an instruction not to invent data and to call limited-evidence results tentative. Aggregates only, no student identities. | `aiIntervention.js` |
| 8 | Blank/failed scans were saved as 0% | Rows with no bubbled answers are **skipped with a message**. | `upload.js` |
| 9 | Same student twice in one CSV silently overwrote their own answers | Duplicate identity within a file is skipped with a message. | `upload.js` |
| 10 | A student imported by name first, then with an ExternalID, became two students | Unambiguous name match is linked and the ExternalID is backfilled. | `upload.js` |
| 11 | Admin overview averaged percentages and counted gaps without the evidence rule | Item-weighted averages, gap % and insufficient-evidence counts. | `dashboard.js`, `AdminOverview.jsx` |

(An older changelog entry says the trend uses Q1–Q4; the system uses Term 1–3.)

## Verification performed
- Unit tests: 36 passing (24 existing + 12 new for the evidence rule, gap scope, school year, pooled percentage, deterministic grouping). Run with `npm test` in `backend/`.
- End-to-end check of the real route code against an in-memory database: item-weighted trend (86.36% where the old method gave 70%), school-year/section filters, "40% below 80% but class average exactly 80%", Insufficient Evidence handling, per-student gap table, identical item analysis under reversed row order, and AI prompt contents.
- All edited JS/JSX files parse cleanly. `npm run build` was not run here; please run it once.

---

# BRIDGE — Security & Feature Update (2026-07-15)

This update addresses 11 issues found in a code review of the BRIDGE capstone system, covering one privacy-compliance bug and ten security/feature gaps. Each item below maps to a specific ask; see the referenced files for implementation detail.

## ⚠️ Action required before your defense
1. **Rotate every API key/secret in the old `backend/.env`.** It was included in the zip you shared, which means the Supabase service-role key, JWT secret, and all four AI provider keys must be treated as compromised. Generate new ones and update your own local `.env` (not committed, not zipped).
2. **Run `sql/migrations/003_security_and_features.sql`** in the Supabase SQL Editor, after `schema.sql` and migrations 001–002. It creates the new tables/columns below and **backfills existing students** — any student already in your database has their real name moved out of `code_name` and into the restricted `student_roster` table automatically.
3. **Run `npm install`** in `backend/` and `frontend/` — three new backend dependencies (`express-rate-limit`, `helmet`, `zod`) and one dev dependency (`vitest`) were added.

## 1. Anonymization fix (RA 10173)
`students.code_name` is now always a system-generated code (`S0001`, `S0002`, ...) minted atomically per school by the new `next_student_code()` Postgres function. Real names/LRNs from ZipGrade CSVs are written only to the new `student_roster` table, which has Row-Level Security enabled with **no policies** — meaning only the backend's service-role client can read it; Supabase's anon/authenticated roles are denied by default. `grading.js`'s `parseZipGradeRow()` no longer builds a `codeName` from a real name at all — it returns `realName`/`externalId` separately, and `upload.js` is the only place that ever writes them (to the restricted table).
**Files:** `sql/migrations/003_...sql`, `src/utils/grading.js`, `src/routes/upload.js`

## 2–3. Rate limiting + Helmet
`express-rate-limit` is applied per-route (login: 10/15min keyed by IP+email; signup: 8/hour; refresh: 30/15min; CSV upload: 20/15min per user) plus a 500/15min backstop across all of `/api`. `helmet()` is applied globally in `index.js`.
**Files:** `src/middleware/rateLimiters.js`, `src/index.js`, `src/routes/auth.js`, `src/routes/upload.js`

## 4. Input validation (zod)
Every route that previously trusted `req.body`'s shape now validates it first via a `validateBody(schema)` middleware, covering auth, assessments/questions, AI intervention generate/review, competencies, and reports.
**Files:** `src/validation/schemas.js`, applied across all route files

## 5. Short-lived access token + refresh token rotation
Access tokens now expire in **15 minutes** (was effectively session-length). A new `refresh_tokens` table (hashed tokens, revocable, rotated on every use) backs `POST /api/auth/refresh` and `POST /api/auth/logout`. The frontend's `api.js` transparently refreshes on a 401 and retries the original request once, with a single-flight guard so concurrent requests don't race each other's refresh calls.
**Files:** `sql/migrations/003_...sql`, `src/routes/auth.js`, `frontend/src/services/api.js`

## 6. Automated tests (Vitest)
24 unit tests cover `grading.js`: descriptor/mastery boundary values, ZipGrade item-count detection (including malformed/sparse columns), key extraction, row parsing (explicitly asserting no `codeName` is ever produced), and answer matching. Run with `npm test` in `backend/`.
**Files:** `src/utils/__tests__/grading.test.js`

## 7. Audit log
A new `audit_logs` table records logins (success/failure), CSV uploads, AI generation/review actions, and competency changes, each with actor, IP, and metadata. Viewable via `GET /api/audit-logs` (Administrator only).
**Files:** `sql/migrations/003_...sql`, `src/utils/auditLog.js`, `src/routes/auditLogs.js`, wired into `auth.js`/`upload.js`/`aiIntervention.js`/`competencies.js`

## 8. Longitudinal / trend view
`GET /api/dashboard/trends?competencyId=&studentId=` returns average mastery per quarter (Q1–Q4) for a competency, for one student or the whole class. Rendered as a line chart on the teacher Dashboard.
**Files:** `src/routes/dashboard.js`, `frontend/src/components/pages/Dashboard.jsx`

## 9. Teacher review step for AI interventions
Every generated recommendation now starts as `review_status = 'Pending Review'`. `PATCH /api/ai-intervention/:id/review` lets a teacher mark it Accepted, Edited (saving their own final wording to `final_recommendation`), or Rejected. PDF exports use the edited version when present and flag rejected ones instead of silently including them.
**Files:** `sql/migrations/003_...sql`, `src/routes/aiIntervention.js`, `src/utils/interventionPdf.js`, `src/routes/reports.js`, `frontend/src/components/pages/AIIntervention.jsx`

## 10. Configurable competency taxonomy
Competencies are no longer two immutable seed rows. Administrators can add, edit, and soft-delete (retire/restore) competencies via `POST/PATCH/DELETE /api/competencies`, with a new `is_active` flag preserving history for existing questions/results.
**Files:** `sql/migrations/003_...sql`, `src/routes/competencies.js`, `frontend/src/components/pages/ManageCompetencies.jsx`

## 11. Admin cross-teacher/school rollup
`GET /api/dashboard/admin-overview` (Administrator only) aggregates every teacher's completed assessments in the admin's school: total teachers/assessments/students, school-wide competency mastery, and a per-teacher breakdown flagging classes averaging below the DepEd "Satisfactory" cutoff (80%). This is now the default admin landing page.
**Files:** `src/routes/dashboard.js`, `frontend/src/components/pages/AdminOverview.jsx`, `frontend/src/components/modals/AdminSidebar.jsx`, `frontend/src/App.jsx`

---

### Verification performed
- `npm test` (backend): 24/24 passing
- `node --check` on every modified/new backend source file: no syntax errors
- `npm run build` (frontend, Vite): builds cleanly

## Manage Competencies — subdomain layer (panel request)
- Admin flow is now **Term → Subdomain → competency name + short description**. Subdomains: Listening and Reading, Speaking and Writing, Viewing and Representing.
- The subdomain is stored per term on `competency_terms.subdomain` (new migration `013_competency_subdomain.sql`). **Run it in Supabase before deploying the backend.** The migration also fills in the two existing competencies per the MATATAG curriculum: Tenses of Verbs → Speaking and Writing, Figures of Speech → Listening and Reading (in every term). Any other competency shows as "Unassigned" until the admin edits it and picks a subdomain.
- API: `POST /competencies` now requires `subdomain`; `PATCH /competencies/:id` accepts `{ subdomain, term }`; `GET /competencies?term=` returns `subdomain`.
- The list is grouped by subdomain. Short description is now expected when adding.

## Manage Competencies — add your own subdomains
- A new **Add subdomain** button next to the three MATATAG subdomains lets the Administrator add more (e.g. for future curriculum changes). The new subdomain is selected right away.
- Subdomains are now a per-school list (`competency_subdomains`, new migration `014_competency_subdomains_table.sql` — **run it after 013**). The three MATATAG subdomains are the starting list for every school; the old fixed-value check from 013 is dropped.
- API: `GET /competencies/subdomains`, `POST /competencies/subdomains` (Administrator only, case-insensitive duplicates rejected). Adding or editing a competency now checks the subdomain against the school's list.

## Manage Competencies — rename and delete subdomains
- Select a subdomain on the page to get **Rename** and **Delete** buttons (Add subdomain was already there).
- **Rename** updates the subdomain everywhere: every competency under it, in every term, follows the new name.
- **Delete** never deletes competencies. Those under it move to "Unassigned" (all terms) and keep their questions and results; the confirmation says how many. The last remaining subdomain cannot be deleted.
- API: `PATCH /competencies/subdomains/:id` and `DELETE /competencies/subdomains/:id` (Administrator only); `GET /competencies/subdomains` now also returns `in_use`. Renames and deletes are written to the audit log (SUBDOMAIN_RENAME, SUBDOMAIN_DELETE).
- No new migration (014 already covers this).

## Manage Competencies — Add subdomain no longer leaves the old one highlighted
- Clicking **Add subdomain** now un-selects the current subdomain (and hides its Rename/Delete row and the Add Competency form) while the new-name box is open. Cancel restores the previous selection; Save selects the new subdomain.

## Manage Competencies wording + published tests are view-only (teacher side)
- Manage Competencies: removed "(you can add, rename or delete subdomains)" from the page description.
- **View questions**: tests under "Ready for scores" and "Completed" now have a **View** button that opens a read-only screen with the title, type, term, school year and every question with its choices and answer key.
- **Published tests can no longer be edited.** The Edit button on "Ready for scores" tests is replaced by View. The server enforces this too: adding, changing or deleting questions, or changing the title/term/school year, of any non-Draft test is rejected (`assessments.js`, `EDITABLE_STATUSES = ['Draft']`). Print and CSV upload still work; deleting a not-yet-scored test is unchanged.
- Publishing now asks for confirmation, since it locks the questions.
- No database change.
