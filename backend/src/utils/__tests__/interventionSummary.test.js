import { describe, it, expect } from 'vitest';
import { buildSummaryData, buildSummaryPrompt, cleanSummaryMarkdown } from '../interventionSummary.js';

const weakness = (avg, below, scope, items) => [
  'Total students assessed: 30',
  `Average class percentage: ${avg}% (median ${avg}%, lowest 20%, highest 95%)`,
  'Mastery cutoff: 80%',
  `Students below the cutoff (Learning Gap): ${Math.round(30 * below / 100)} (${below}%)`,
  `Scope: ${scope}`,
  '- Outstanding: 2 student(s)',
  '- Did not meet expectations: 9 student(s)',
  ...items,
].join('\n');

const iv = (competencyName, competency_id, w, rec = '## Plan\n**Reteach** the topic.') => ({
  competency_id, competencyName, weakness_summary: w, ai_recommendation: rec,
});

const entries = [
  { assessment: { assessment_title: 'Quiz 1', term: 'Term 1' }, interventions: [
    iv('Tenses of Verbs', 'c1', weakness(60, 70, 'CLASS-WIDE — most of the class', ['- Item 3 — "She ___ home": 40% answered correctly (correct answer: B). Most common wrong answer: C ("go") (9 students).']), '## Priority\n### Reteach with a timeline\n- **Use** a chart.\n### Daily error-correction drills\n- Short.'),
    iv('Figures of Speech', 'c2', weakness(90, 10, 'SMALL-GROUP — a few learners', [])),
  ] },
  { assessment: { assessment_title: 'Quiz 2', term: 'Term 1' }, interventions: [
    iv('Tenses of Verbs', 'c1', weakness(70, 50, 'CLASS-WIDE — most of the class', [])),
  ] },
  { assessment: { assessment_title: 'Empty test', term: 'Term 1' }, interventions: [] },
];

describe('buildSummaryData', () => {
  const s = buildSummaryData(entries);

  it('consolidates reports per competency, weakest first', () => {
    expect(s.rows.map((r) => r.name)).toEqual(['Tenses of Verbs', 'Figures of Speech']);
    expect(s.rows[0].reports).toBe(2);
    expect(s.rows[0].avgScore).toBe(65);
    expect(s.rows[0].avgBelowPct).toBe(60);
  });

  it('computes overall stats and ignores tests with no accepted report', () => {
    expect(s.stats.tests).toBe(2);
    expect(s.stats.reports).toBe(3);
    expect(s.stats.competencies).toBe(2);
    expect(s.stats.classWide).toBe(2);
    expect(s.stats.smallGroup).toBe(1);
    expect(s.stats.avgScore).toBe(73.3);
  });

  it('keeps each test report separate under its competency', () => {
    const tenses = s.rows[0];
    expect(tenses.perReport.map((p) => p.test)).toEqual(['Quiz 1', 'Quiz 2']);
    expect(tenses.perReport[0].weakItems[0].percent).toBe(40);
    expect(tenses.perReport[1].weakItems).toEqual([]);
  });

  it('does not crash on an unparseable weakness summary', () => {
    const odd = buildSummaryData([{ assessment: { assessment_title: 'Old' }, interventions: [iv('X', 'x', 'free text')] }]);
    expect(odd.rows[0].avgScore).toBe(null);
    expect(odd.stats.reports).toBe(1);
  });
});

describe('buildSummaryData (detail for administrators)', () => {
  const s = buildSummaryData(entries);
  const tenses = s.rows.find((r) => r.name === 'Tenses of Verbs');

  it('collects the most common wrong answers with counts, per report', () => {
    expect(tenses.perReport[0].wrongAnswers[0].count).toBe(9);
    expect(tenses.perReport[0].wrongAnswers[0].choice).toBe('C');
  });

  it('lists the strategy titles from the accepted plans', () => {
    expect(tenses.strategies).toEqual(['Reteach with a timeline', 'Daily error-correction drills']);
  });

  it('keeps performance levels per report and never adds them across competencies', () => {
    expect(tenses.perReport[0].levels.find((l) => l.name === 'Outstanding').n).toBe(2);
    expect(s.levels).toBeUndefined();
    expect(s.stats.studentResults).toBeUndefined();
  });

  it('builds one summary row per test that has reports', () => {
    expect(s.tests.map((t) => t.title)).toEqual(['Quiz 1', 'Quiz 2']);
    expect(s.tests[0].competencies).toBe(2);
    expect(s.tests[0].avgScore).toBe(75);
  });
});

describe('buildSummaryPrompt', () => {
  it('carries the computed figures and the required structure', () => {
    const prompt = buildSummaryPrompt(buildSummaryData(entries), { schoolName: 'Demo School' });
    expect(prompt).toContain('Tenses of Verbs');
    expect(prompt).toContain('average class score: 65%');
    expect(prompt).toContain('## Overview');
    expect(prompt).toContain('## Suggested next steps for the department');
    expect(prompt).toContain('## Common misconceptions');
    expect(prompt).toContain('9 students chose C');
    expect(prompt).toContain('Quiz 1 (Term 1): average 60%');
    expect(prompt).toContain('Reteach with a timeline');
    expect(prompt).toContain('Demo School');
  });
});

describe('cleanSummaryMarkdown', () => {
  it('removes a wrapping code fence', () => {
    expect(cleanSummaryMarkdown('```markdown\n## Overview\nHi\n```')).toBe('## Overview\nHi');
  });
  it('leaves normal text alone', () => {
    expect(cleanSummaryMarkdown('## Overview\nHi')).toBe('## Overview\nHi');
  });
});
