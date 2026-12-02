// Guards the zod schemas (and the zod 4 upgrade) against regressions.
import { describe, it, expect } from 'vitest';
import {
  signupSchema, loginSchema, resetPasswordSchema, createQuestionSchema,
  reviewInterventionSchema, createAssessmentSchema, updateAssessmentSchema, generateInterventionSchema, validateBody,
  createCompetencySchema, updateCompetencySchema, createSubdomainSchema, competencyTermQuerySchema, exportTestPdfSchema,
  exportInterventionsSummarySchema,
} from '../schemas.js';

const uuid = '3f2b8c1e-5d4a-4b6e-9a7c-1d2e3f4a5b6c';
const goodSignup = {
  firstName: 'Ana', lastName: 'Reyes', email: 'Ana.Reyes@Example.com',
  password: 'correct horse battery staple 42', role: 'Teacher', schoolName: 'Talon Elementary School',
};

describe('signupSchema', () => {
  it('accepts a valid payload and lower-cases the email', () => {
    const r = signupSchema.safeParse(goodSignup);
    expect(r.success).toBe(true);
    expect(r.data.email).toBe('ana.reyes@example.com');
  });
  it('rejects an unknown school with the friendly message', () => {
    const r = signupSchema.safeParse({ ...goodSignup, schoolName: 'Nowhere High' });
    expect(r.success).toBe(false);
    expect(r.error.issues[0].message).toBe('Please select a valid school');
  });
  it('rejects an invalid role', () => {
    expect(signupSchema.safeParse({ ...goodSignup, role: 'Superuser' }).success).toBe(false);
  });
  it('applies the password policy (a password built from the user\'s own name is rejected)', () => {
    const r = signupSchema.safeParse({ ...goodSignup, password: 'AnaReyes!!2026' });
    expect(r.success).toBe(false);
    expect(r.error.issues.some((i) => i.path.includes('password'))).toBe(true);
  });
  it('rejects a short password', () => {
    expect(signupSchema.safeParse({ ...goodSignup, password: 'short' }).success).toBe(false);
  });
});

describe('loginSchema / resetPasswordSchema', () => {
  it('login rejects a bad email', () => {
    expect(loginSchema.safeParse({ email: 'nope', password: 'x' }).success).toBe(false);
  });
  it('reset rejects a password equal to the email', () => {
    const r = resetPasswordSchema.safeParse({ email: 'a@b.com', code: '123456', newPassword: 'a@b.com' });
    expect(r.success).toBe(false);
  });
  it('reset accepts a strong password', () => {
    expect(resetPasswordSchema.safeParse({ email: 'a@b.com', code: '123456', newPassword: 'a very long unusual passphrase 99' }).success).toBe(true);
  });
  it('reset rejects a non-numeric code', () => {
    expect(resetPasswordSchema.safeParse({ email: 'a@b.com', code: 'abcdef', newPassword: 'a very long unusual passphrase 99' }).success).toBe(false);
  });
});

describe('question / assessment / intervention schemas', () => {
  it('createQuestion accepts blank option slots and fills them with ""', () => {
    const r = createQuestionSchema.safeParse({ competencyId: uuid, correctAnswer: 'A', options: ['one', undefined, 'three'] });
    expect(r.success).toBe(true);
    expect(r.data.options).toEqual(['one', '', 'three']);
  });
  it('createQuestion rejects <2 options and non-uuid competency', () => {
    expect(createQuestionSchema.safeParse({ competencyId: uuid, correctAnswer: 'A', options: ['one'] }).success).toBe(false);
    expect(createQuestionSchema.safeParse({ competencyId: 'abc', correctAnswer: 'A' }).success).toBe(false);
  });
  it('createAssessment enforces type/term/schoolYear format', () => {
    expect(createAssessmentSchema.safeParse({ assessmentType: 'Summative Test', term: 'Term 1', schoolYear: '2026-2027' }).success).toBe(true);
    expect(createAssessmentSchema.safeParse({ assessmentType: 'Quiz', term: 'Term 1' }).success).toBe(false);
    expect(createAssessmentSchema.safeParse({ assessmentType: 'Summative Test', term: 'Term 1', schoolYear: '26-27' }).success).toBe(false);
  });
  it('accepts each school year offered in the dropdown, and rejects malformed or non-consecutive ones', () => {
    for (const sy of ['2026-2027', '2027-2028', '2028-2029', '2029-2030']) {
      expect(createAssessmentSchema.safeParse({ assessmentType: 'Summative Test', term: 'Term 1', schoolYear: sy }).success).toBe(true);
      expect(updateAssessmentSchema.safeParse({ schoolYear: sy }).success).toBe(true);
    }
    for (const bad of ['2026-2028', '2027-2026', '2026-2026', 'SY 2026-2027', '2026/2027', '26-27', '']) {
      expect(updateAssessmentSchema.safeParse({ schoolYear: bad }).success).toBe(false);
    }
  });
  it('review requires finalRecommendation when Edited', () => {
    expect(reviewInterventionSchema.safeParse({ status: 'Edited' }).success).toBe(false);
    expect(reviewInterventionSchema.safeParse({ status: 'Edited', finalRecommendation: 'My text' }).success).toBe(true);
    expect(reviewInterventionSchema.safeParse({ status: 'Accepted' }).success).toBe(true);
  });
  it('generateIntervention requires two uuids', () => {
    expect(generateInterventionSchema.safeParse({ assessmentId: uuid, competencyId: uuid }).success).toBe(true);
    expect(generateInterventionSchema.safeParse({ assessmentId: uuid }).success).toBe(false);
  });
});

describe('validateBody middleware', () => {
  it('replaces req.body on success and answers 400 with labelled issues on failure', () => {
    const mw = validateBody(loginSchema);
    const okReq = { body: { email: ' A@B.com ', password: 'x' } };
    let called = false;
    mw(okReq, {}, () => { called = true; });
    expect(called).toBe(true);
    expect(okReq.body.email).toBe('a@b.com');

    let status, payload;
    const res = { status(s) { status = s; return this; }, json(p) { payload = p; } };
    mw({ body: { email: 'bad' } }, res, () => {});
    expect(status).toBe(400);
    expect(payload.error).toMatch(/email/);
  });
});

describe('competency (per-term) schemas', () => {
  it('createCompetency requires a valid term', () => {
    const sub = 'Speaking and Writing';
    expect(createCompetencySchema.safeParse({ competencyName: 'Tenses of Verbs', term: 'Term 2', subdomain: sub }).success).toBe(true);
    expect(createCompetencySchema.safeParse({ competencyName: 'Tenses of Verbs', subdomain: sub }).success).toBe(false);
    expect(createCompetencySchema.safeParse({ competencyName: 'Tenses of Verbs', term: 'Term 4', subdomain: sub }).success).toBe(false);
  });

  it('createCompetency requires a non-empty subdomain', () => {
    expect(createCompetencySchema.safeParse({ competencyName: 'X', term: 'Term 1', subdomain: 'Viewing and Representing' }).success).toBe(true);
    expect(createCompetencySchema.safeParse({ competencyName: 'X', term: 'Term 1' }).success).toBe(false);
    expect(createCompetencySchema.safeParse({ competencyName: 'X', term: 'Term 1', subdomain: '   ' }).success).toBe(false);
  });

  it('createSubdomain needs a name of at most 80 characters', () => {
    expect(createSubdomainSchema.safeParse({ subdomainName: 'Media Literacy' }).success).toBe(true);
    expect(createSubdomainSchema.safeParse({ subdomainName: '' }).success).toBe(false);
    expect(createSubdomainSchema.safeParse({ subdomainName: 'x'.repeat(81) }).success).toBe(false);
    // Rename uses the same body, and trims surrounding spaces.
    expect(createSubdomainSchema.parse({ subdomainName: '  Media Literacy ' }).subdomainName).toBe('Media Literacy');
  });

  it('updateCompetency needs a term whenever subdomain is sent', () => {
    expect(updateCompetencySchema.safeParse({ subdomain: 'Listening and Reading' }).success).toBe(false);
    expect(updateCompetencySchema.safeParse({ subdomain: 'Listening and Reading', term: 'Term 1' }).success).toBe(true);
  });

  it('updateCompetency needs a term whenever isActive is sent', () => {
    expect(updateCompetencySchema.safeParse({ isActive: false }).success).toBe(false);
    expect(updateCompetencySchema.safeParse({ isActive: false, term: 'Term 1' }).success).toBe(true);
    expect(updateCompetencySchema.safeParse({ competencyName: 'Renamed' }).success).toBe(true);
  });

  it('competencyTermQuery accepts only the three terms', () => {
    expect(competencyTermQuerySchema.safeParse({ term: 'Term 3' }).success).toBe(true);
    expect(competencyTermQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('exportTestPdfSchema', () => {
  it('defaults every option to false', () => {
    expect(exportTestPdfSchema.parse({})).toEqual({ shuffleQuestions: false, shuffleOptions: false, includeAnswerKey: false });
  });
  it('rejects non-boolean values', () => {
    expect(exportTestPdfSchema.safeParse({ shuffleQuestions: 'yes' }).success).toBe(false);
  });
});

describe('exportInterventionsSummarySchema', () => {
  const sel = [{ assessmentId: uuid, competencyId: uuid }];
  it('defaults includeDetails to false', () => {
    expect(exportInterventionsSummarySchema.parse({ selections: sel }).includeDetails).toBe(false);
  });
  it('requires at least one selection', () => {
    expect(exportInterventionsSummarySchema.safeParse({ selections: [] }).success).toBe(false);
  });
});
