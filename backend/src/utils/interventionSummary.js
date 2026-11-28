import { parseWeaknessSummary } from './interventionPdf.js';

// Builds the consolidated, head-level view of a set of AI interventions.
//
// The NUMBERS in the summary are always computed here from the stored class
// results, never by the AI, so they can be trusted. The AI is only asked to
// write the short narrative around them (see buildSummaryPrompt).
//
// Reports are never blended: each (test x competency) report keeps its own
// figures, items and performance levels under its competency. Only simple
// averages are shown across reports, and performance-level counts are NOT added
// together (the same students appear once per competency, so a total would
// count them several times).

const mean = (values) => (values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null);

/** Strips markdown emphasis so excerpts read as plain text. */
function plainText(text) {
  return String(text ?? '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Titles of the "### strategy" headings in a recommendation (deterministic, no AI). */
function strategyTitles(markdown) {
  return String(markdown ?? '')
    .split(/\r?\n/)
    .map((l) => l.match(/^###\s+(.+)$/))
    .filter(Boolean)
    .map((m) => clip(plainText(m[1]), 80));
}

/**
 * @param {Array<{ assessment: { assessment_title: string, term?: string },
 *                 interventions: Array<{ competency_id?: string, competencyName: string,
 *                   weakness_summary?: string, ai_recommendation?: string, final_recommendation?: string }> }>} entries
 */
export function buildSummaryData(entries) {
  const byCompetency = new Map();
  const tests = [];
  const terms = [];
  let reports = 0;
  const reportAverages = [];
  let classWide = 0;
  let smallGroup = 0;
  let cutoff = 80;

  for (const { assessment, interventions } of entries) {
    if (!interventions?.length) continue;
    const testRow = { title: assessment.assessment_title, term: assessment.term ?? '', competencies: [], averages: [], belowPcts: [], students: [] };
    tests.push(testRow);
    if (testRow.term && !terms.includes(testRow.term)) terms.push(testRow.term);

    for (const iv of interventions) {
      reports += 1;
      const data = parseWeaknessSummary(iv.weakness_summary);
      const key = iv.competency_id ?? iv.competencyName;

      if (!byCompetency.has(key)) {
        byCompetency.set(key, {
          name: iv.competencyName,
          reports: 0,
          averages: [],
          belowPcts: [],
          scopes: { class: 0, small: 0, none: 0, limited: 0, unknown: 0 },
          perReport: [],
          strategies: [],
          excerpts: [],
        });
      }
      const row = byCompetency.get(key);
      row.reports += 1;
      testRow.competencies.push(iv.competencyName);

      // One entry per (test x competency) so reports never overlap.
      const report = {
        test: assessment.assessment_title,
        term: assessment.term ?? '',
        students: null,
        avgScore: null,
        belowPct: null,
        scopeKind: 'unknown',
        levels: [],
        weakItems: [],
        wrongAnswers: [],
      };

      if (data) {
        cutoff = data.cutoff ?? cutoff;
        report.students = data.studentsAssessed;
        report.avgScore = data.average;
        report.belowPct = data.belowPct;
        report.scopeKind = data.scopeKind;
        report.levels = data.descriptors.map((d) => ({ name: d.name, n: d.n }));

        row.averages.push(data.average);
        reportAverages.push(data.average);
        if (data.belowPct != null) row.belowPcts.push(data.belowPct);
        row.scopes[data.scopeKind] = (row.scopes[data.scopeKind] ?? 0) + 1;
        if (data.scopeKind === 'class') classWide += 1;
        if (data.scopeKind === 'small') smallGroup += 1;

        testRow.averages.push(data.average);
        if (data.belowPct != null) testRow.belowPcts.push(data.belowPct);
        testRow.students.push(data.studentsAssessed);

        const scored = data.items.filter((it) => it.percent != null).sort((a, b) => a.percent - b.percent);
        report.weakItems = scored.slice(0, 3).map((it) => ({ number: it.number, text: clip(it.text || '', 90), percent: it.percent }));

        // Most common wrong answers, with how many students chose them.
        report.wrongAnswers = data.items
          .filter((it) => it.wrongChoice && it.wrongCount)
          .map((it) => ({ number: it.number, choice: it.wrongChoice, text: clip(it.wrongText || '', 70), count: it.wrongCount }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 2);
      } else {
        row.scopes.unknown += 1;
      }
      row.perReport.push(report);

      const recommendation = iv.final_recommendation || iv.ai_recommendation;
      for (const t of strategyTitles(recommendation)) {
        if (!row.strategies.includes(t)) row.strategies.push(t);
      }
      const excerpt = clip(plainText(recommendation), 450);
      if (excerpt) row.excerpts.push(excerpt);
    }
  }

  const rows = [...byCompetency.values()]
    .map((r) => ({
      ...r,
      avgScore: mean(r.averages),
      avgBelowPct: mean(r.belowPcts),
      strategies: r.strategies.slice(0, 4),
    }))
    // Weakest competencies first; competencies without figures go last.
    .sort((a, b) => (a.avgScore ?? 101) - (b.avgScore ?? 101));

  const testRows = tests.map((t) => ({
    title: t.title,
    term: t.term,
    competencies: [...new Set(t.competencies)].length,
    avgScore: mean(t.averages),
    avgBelowPct: mean(t.belowPcts),
    students: t.students.length ? Math.max(...t.students) : null,
  }));

  return {
    cutoff,
    tests: testRows,
    terms,
    stats: {
      tests: tests.length,
      reports,
      competencies: rows.length,
      avgScore: mean(reportAverages),
      classWide,
      smallGroup,
    },
    rows,
  };
}

const levelsText = (levels) => (levels.length ? levels.map((l) => `${l.name} ${l.n}`).join(', ') : 'n/a');

/** Builds the prompt that asks the AI for the head-level narrative. */
export function buildSummaryPrompt(summary, { schoolName } = {}) {
  const lines = summary.rows.map((r, i) => {
    const scope = Object.entries(r.scopes).filter(([, n]) => n > 0).map(([k, n]) => `${k}:${n}`).join(', ') || 'n/a';
    const perTest = r.perReport.map((p) => {
      const items = p.weakItems.map((it) => `Item ${it.number}${it.text ? ` "${it.text}"` : ''} ${it.percent}% correct`).join('; ') || 'none recorded';
      const wrong = p.wrongAnswers.map((w) => `Item ${w.number}: ${w.count} students chose ${w.choice}${w.text ? ` ("${w.text}")` : ''}`).join('; ') || 'none recorded';
      return [
        `  - ${p.test}${p.term ? ` (${p.term})` : ''}: average ${p.avgScore ?? 'n/a'}%, ${p.belowPct ?? 'n/a'}% below the ${summary.cutoff}% cutoff, ${p.students ?? 'n/a'} students; levels: ${levelsText(p.levels)}`,
        `      Lowest-scoring items: ${items}`,
        `      Most common wrong answers: ${wrong}`,
      ].join('\n');
    }).join('\n');
    const strategies = r.strategies.length ? r.strategies.join('; ') : 'none listed';
    const actions = r.excerpts.slice(0, 2).map((e, k) => `  Plan excerpt ${k + 1}: ${e}`).join('\n');
    return [
      `${i + 1}. ${r.name}`,
      `  Reports: ${r.reports}; average class score: ${r.avgScore ?? 'n/a'}%; average share of students below the cutoff: ${r.avgBelowPct ?? 'n/a'}%; gap scope counts: ${scope}`,
      perTest,
      `  Strategies in the accepted plans: ${strategies}`,
      actions,
    ].filter(Boolean).join('\n');
  });

  const tests = summary.tests
    .map((t) => `${t.title}${t.term ? ` (${t.term})` : ''}: avg ${t.avgScore ?? 'n/a'}%, ${t.avgBelowPct ?? 'n/a'}% below cutoff`)
    .join('; ');

  return `You are helping prepare a consolidated report for the English Coordinator / Head of English Subject${schoolName ? ` of ${schoolName}` : ''}. The reader is not the classroom teacher: they decide on department-level support, so give them enough specific, usable detail to act on, but no per-student information.

Below are the accepted AI intervention reports for ${summary.stats.tests} test(s), grouped by competency, with each test listed separately under its competency. All figures were computed by the system. Use ONLY these figures and facts. Never invent numbers, test names, teachers, resources, or students, and never mention individual students. Do not add performance-level counts together across competencies or tests: the same students appear in every competency report of a test.

Overall: ${summary.stats.reports} competency report(s); average class score ${summary.stats.avgScore ?? 'n/a'}%; ${summary.stats.classWide} class-wide gap(s); ${summary.stats.smallGroup} small-group gap(s). Mastery cutoff: ${summary.cutoff}%.
Tests: ${tests}

${lines.join('\n\n')}

Write the summary in exactly this markdown structure:

## Overview
3-4 sentences. The overall picture, the competencies to address first, and anything that is going well. Cite the figures above.

## Key findings
Up to 6 bullets, weakest competency first. Each starts with the **competency name:** then 2 sentences (max 45 words): its average score and share below the cutoff, the hardest item(s), and the most common wrong answer if one is listed. If a competency appears in more than one test, name the test when you cite an item.

## Common misconceptions
2-4 bullets built only from the "most common wrong answers" data, naming the pattern (e.g. a tense or word choice students keep picking). If no wrong-answer data exists, write a single bullet saying none were recorded.

## Suggested next steps for the department
4-6 bullets. Each is a practical, department-level action (max 30 words) tied to a competency and grounded in the listed strategies and plan excerpts, such as shared re-teaching, common practice sets, or a short progress check. Do not invent resources, lesson numbers, or URLs.

## Points to watch
1-3 bullets on limited evidence, small-group gaps, or competencies already at or above the cutoff that need no extra action.

Formatting rules: use only the markdown shown (## headers and bullets with **bold** lead labels). No tables, no extra sections, no closing remark.`;
}

/** Removes a surrounding code fence if the model wrapped its answer in one. */
export function cleanSummaryMarkdown(text) {
  return String(text ?? '')
    .replace(/^\s*```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
}
