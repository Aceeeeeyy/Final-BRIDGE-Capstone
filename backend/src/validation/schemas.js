import { z } from 'zod';
import { firstPasswordError } from '../utils/passwordPolicy.js';

/**
 * Express middleware factory: validates req.body against a zod schema.
 * On success, req.body is REPLACED with the parsed (typed, trimmed) result,
 * so downstream handlers can trust its shape instead of re-checking it.
 * On failure, responds 400 with a compact, field-labeled error list.
 */
export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`);
      return res.status(400).json({ error: issues.join('; ') });
    }
    req.body = result.data;
    next();
  };
}

// ── Auth ─────────────────────────────────────────────────────────────────────
export const signupSchema = z.object({
  firstName:  z.string().trim().min(1, 'First name is required').max(100),
  middleName: z.string().trim().max(100).optional().nullable(),
  lastName:   z.string().trim().min(1, 'Last name is required').max(100),
  email:      z.string().trim().toLowerCase().email('Invalid email address').max(255),
  password:   z.string().min(8, 'Password must be at least 8 characters').max(128),
  role:       z.enum(['Teacher', 'Administrator']),
  schoolName: z.enum(
    ['Talon Elementary School', 'Talon 3 Elementary School', 'Pamplona Elementary School Central'],
    { message: 'Please select a valid school' }
  ),
}).superRefine((data, ctx) => {
  // NIST SP 800-63B-4 password rules (password is one factor of MFA: the emailed code).
  const message = firstPasswordError(data.password, {
    email: data.email,
    firstName: data.firstName,
    middleName: data.middleName,
    lastName: data.lastName,
  });
  if (message) ctx.addIssue({ code: 'custom', message, path: ['password'] });
});

export const loginSchema = z.object({
  email:    z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const verifyLoginSchema = z.object({
  challengeToken: z.string().min(20, 'challengeToken is required').max(2000),
  code:           z.string().trim().regex(/^\d{6}$/, 'Code must be 6 digits'),
});

export const resendLoginCodeSchema = z.object({
  challengeToken: z.string().min(20, 'challengeToken is required').max(2000),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10, 'refreshToken is required'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
});

export const resetPasswordSchema = z.object({
  email:       z.string().trim().toLowerCase().email('Invalid email address').max(255),
  code:        z.string().trim().regex(/^\d{6,10}$/, 'Code must be 6-10 digits'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
}).refine(
  (data) => data.newPassword.toLowerCase() !== data.email,
  { message: 'Password must not be the same as your email.', path: ['newPassword'] }
).superRefine((data, ctx) => {
  // Same NIST rules as signup, so a weak password can't be slipped in via reset.
  const message = firstPasswordError(data.newPassword, { email: data.email });
  if (message) ctx.addIssue({ code: 'custom', message, path: ['newPassword'] });
});

export const verifyEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
  code:  z.string().trim().regex(/^\d{6}$/, 'Code must be 6 digits'),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
});

// ── Assessments ──────────────────────────────────────────────────────────────
// DepEd school year stored as text "YYYY-YYYY" with consecutive years
// (e.g. 2026-2027). The database column is plain TEXT, so this is the gatekeeper.
const schoolYearSchema = z
  .string()
  .regex(/^\d{4}-\d{4}$/, 'School year must look like 2026-2027.')
  .refine((v) => Number(v.slice(5)) === Number(v.slice(0, 4)) + 1, 'School year must be two consecutive years, e.g. 2026-2027.');

export const createAssessmentSchema = z.object({
  assessmentTitle: z.string().trim().max(200).optional(),
  assessmentType:  z.enum(['Summative Test', 'Term Examination']),
  term:            z.enum(['Term 1', 'Term 2', 'Term 3']),
  schoolYear:      schoolYearSchema.optional(),
});

export const updateAssessmentSchema = z.object({
  assessmentTitle: z.string().trim().max(200).optional(),
  assessmentType:  z.enum(['Summative Test', 'Term Examination']).optional(),
  term:            z.enum(['Term 1', 'Term 2', 'Term 3']).optional(),
  schoolYear:      schoolYearSchema.optional(),
});

// Answer-choice wording (A/B/C/D...). Array index 0 = "A", 1 = "B", etc. —
// blank strings are allowed so an unused option slot doesn't shift the
// positions of the ones after it.
const questionOptionsSchema = z
  .array(z.string().trim().max(500).optional().default(''))
  .min(2, 'At least two answer options are required.')
  .max(10, 'A question cannot have more than 10 answer options.');

export const createQuestionSchema = z.object({
  questionText:  z.string().trim().max(1000).optional().nullable(),
  competencyId:  z.string().uuid('competencyId must be a valid UUID'),
  options:       questionOptionsSchema.optional().nullable(),
  correctAnswer: z.string().trim().min(1, 'correctAnswer is required').max(20),
});

export const updateQuestionSchema = z.object({
  questionText:  z.string().trim().max(1000).optional().nullable(),
  competencyId:  z.string().uuid('competencyId must be a valid UUID').optional(),
  options:       questionOptionsSchema.optional().nullable(),
  correctAnswer: z.string().trim().min(1).max(20).optional(),
});

// Options for the printable test PDF. All default to false (original order, no key).
export const exportTestPdfSchema = z.object({
  shuffleQuestions: z.boolean().optional().default(false),
  shuffleOptions:   z.boolean().optional().default(false),
  includeAnswerKey: z.boolean().optional().default(false),
});

// ── AI Intervention ──────────────────────────────────────────────────────────
export const generateInterventionSchema = z.object({
  assessmentId: z.string().uuid('assessmentId must be a valid UUID'),
  competencyId: z.string().uuid('competencyId must be a valid UUID'),
});

export const reviewInterventionSchema = z.object({
  status: z.enum(['Accepted', 'Edited', 'Rejected']),
  finalRecommendation: z.string().trim().max(8000).optional(),
}).refine(
  (data) => data.status !== 'Edited' || (data.finalRecommendation && data.finalRecommendation.length > 0),
  { message: 'finalRecommendation is required when status is "Edited".', path: ['finalRecommendation'] }
);

// ── Competencies ─────────────────────────────────────────────────────────────
const termSchema = z.enum(['Term 1', 'Term 2', 'Term 3'], { message: 'term must be Term 1, Term 2 or Term 3.' });

// Subdomains are an editable per-school list (competency_subdomains). The shape
// is checked here; that the name is actually in the school's list is checked
// in the route.
const subdomainSchema = z.string().trim().min(1, 'subdomain is required').max(80);

export const createSubdomainSchema = z.object({
  subdomainName: z.string().trim().min(1, 'subdomainName is required').max(80),
});

// Competencies are encoded per term: the term is chosen first, then the
// subdomain, then the competency name and short description.
export const createCompetencySchema = z.object({
  competencyName: z.string().trim().min(1, 'competencyName is required').max(150),
  description:    z.string().trim().max(500).optional().nullable(),
  term:           termSchema,
  subdomain:      subdomainSchema,
});

// Name/description edits apply to the competency everywhere. isActive (hide/unhide)
// and subdomain apply to ONE term, so they must come with that term.
export const updateCompetencySchema = z.object({
  competencyName: z.string().trim().min(1).max(150).optional(),
  description:    z.string().trim().max(500).optional().nullable(),
  isActive:       z.boolean().optional(),
  subdomain:      subdomainSchema.optional(),
  term:           termSchema.optional(),
}).refine((d) => (d.isActive === undefined && d.subdomain === undefined) || d.term !== undefined, { message: 'term is required when changing isActive or subdomain.', path: ['term'] });

export const competencyTermQuerySchema = z.object({ term: termSchema });


// ── Reports ──────────────────────────────────────────────────────────────────
export const createReportSchema = z.object({
  assessmentId: z.string().uuid('assessmentId must be a valid UUID'),
  reportType:   z.enum(['Bar Chart', 'Pie Chart', 'Item Analysis', 'Scores', 'AI Recommendation']),
  reportTitle:  z.string().trim().min(1).max(200),
  filePath:     z.string().trim().max(500).optional().nullable(),
});

export const exportInterventionsSchema = z.object({
  selections: z.array(z.object({
    assessmentId: z.string().uuid(),
    competencyId: z.string().uuid(),
  })).min(1, 'selections[] is required.'),
});

// Consolidated (head-level) export: same selection plus an option to append the
// detailed pages as reference.
export const exportInterventionsSummarySchema = exportInterventionsSchema.extend({
  includeDetails: z.boolean().optional().default(false),
});
