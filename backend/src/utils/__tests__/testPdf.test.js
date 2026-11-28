import { describe, it, expect } from 'vitest';
import { prepareTestItems, buildTestPdf, shuffled } from '../testPdf.js';

const sample = [
  { question_number: 2, question_text: 'Q two', options: ['a2', 'b2', 'c2', 'd2'], correct_answer: 'B' },
  { question_number: 1, question_text: 'Q one', options: ['a1', '', 'c1', ''], correct_answer: 'C' },
  { question_number: 3, question_text: 'Q three', options: ['a3', 'b3', 'c3', 'd3'], correct_answer: 'A,D' },
];

// Deterministic "random" so tests never flake.
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('prepareTestItems', () => {
  it('keeps original order and letters when nothing is shuffled', () => {
    const items = prepareTestItems(sample);
    expect(items.map((i) => i.text)).toEqual(['Q one', 'Q two', 'Q three']);
    expect(items.map((i) => i.number)).toEqual([1, 2, 3]);
    expect(items[1].keyLetters).toEqual(['B']);
    expect(items[2].keyLetters).toEqual(['A', 'D']);
  });

  it('drops blank option slots and re-letters the key', () => {
    const [q1] = prepareTestItems(sample);
    expect(q1.choices.map((c) => c.text)).toEqual(['a1', 'c1']);
    expect(q1.keyLetters).toEqual(['B']); // "c1" is now the 2nd printed choice
  });

  it('shuffled choices still point the key at the same wording', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const items = prepareTestItems(sample, { shuffleOptions: true, rng: seeded(seed) });
      for (const item of items) {
        const original = sample.find((q) => q.question_number === item.originalNumber);
        const wantedTexts = original.correct_answer.split(',').map((l) => original.options[l.charCodeAt(0) - 65]).sort();
        const keyedTexts = item.keyLetters.map((l) => item.choices[l.charCodeAt(0) - 65].text).sort();
        expect(keyedTexts).toEqual(wantedTexts);
      }
    }
  });

  it('shuffling questions keeps every question once and tracks original numbers', () => {
    const items = prepareTestItems(sample, { shuffleQuestions: true, rng: seeded(7) });
    expect(items.map((i) => i.number)).toEqual([1, 2, 3]);
    expect(items.map((i) => i.originalNumber).sort()).toEqual([1, 2, 3]);
  });

  it('does not mutate its input', () => {
    const copy = JSON.parse(JSON.stringify(sample));
    prepareTestItems(sample, { shuffleQuestions: true, shuffleOptions: true });
    expect(sample).toEqual(copy);
  });

  it('handles legacy questions with no options', () => {
    const [item] = prepareTestItems([{ question_number: 1, question_text: 'Old', options: null, correct_answer: 'C' }]);
    expect(item.choices).toEqual([]);
    expect(item.keyLetters).toEqual(['C']);
  });
});

describe('shuffled', () => {
  it('returns a permutation', () => {
    expect(shuffled([1, 2, 3, 4, 5], seeded(3)).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('buildTestPdf', () => {
  it('produces a valid PDF, with and without the answer key', async () => {
    for (const includeAnswerKey of [false, true]) {
      const items = prepareTestItems(sample, { shuffleQuestions: true, shuffleOptions: true });
      const doc = buildTestPdf({
        assessment: { assessment_title: 'Quiz 1', assessment_type: 'Summative Test', term: 'Term 1', school_year: '2026-2027' },
        schoolName: 'Test School',
        items,
        shuffleQuestions: true,
        shuffleOptions: true,
        includeAnswerKey,
      });
      const chunks = [];
      const done = new Promise((resolve) => doc.on('end', resolve));
      doc.on('data', (c) => chunks.push(c));
      doc.end();
      await done;
      const buf = Buffer.concat(chunks);
      expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(buf.length).toBeGreaterThan(1000);
    }
  });

  it('works for a test with no questions', async () => {
    const doc = buildTestPdf({ assessment: { assessment_title: 'Empty' }, items: [] });
    const chunks = [];
    const done = new Promise((resolve) => doc.on('end', resolve));
    doc.on('data', (c) => chunks.push(c));
    doc.end();
    await done;
    expect(Buffer.concat(chunks).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
