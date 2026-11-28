import PDFDocument from 'pdfkit';

// ── Palette (kept light + print-friendly, matches interventionPdf.js) ───────
const C = {
  brand: '#053225',
  ink:   '#1f2933',
  body:  '#3e4c59',
  muted: '#7b8794',
  rule:  '#dde5df',
  panel: '#f4f8f5',
};

const PAGE_MARGIN = 50;
const OPTION_INDENT = 22;

const letter = (i) => String.fromCharCode(65 + i);

/** Fisher–Yates shuffle. Returns a NEW array; the input is left untouched. */
export function shuffled(list, rng = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Turns the raw question rows into print-ready items.
 *
 * - Blank option slots are dropped (they are unused slots, not real choices).
 * - With shuffleOptions the remaining choices are reordered and the answer key
 *   is re-lettered to match, so the key always describes the PRINTED paper.
 * - With shuffleQuestions the question order is randomised; each item keeps
 *   its originalNumber so the key can point back to the original numbering.
 *
 * @param {Array} questions rows with question_number, question_text, options, correct_answer, competencies
 * @param {{ shuffleQuestions?: boolean, shuffleOptions?: boolean, rng?: () => number }} opts
 */
export function prepareTestItems(questions, { shuffleQuestions = false, shuffleOptions = false, rng = Math.random } = {}) {
  const ordered = [...questions].sort((a, b) => (a.question_number ?? 0) - (b.question_number ?? 0));

  let items = ordered.map((q, idx) => {
    const originalCorrect = new Set(
      String(q.correct_answer ?? '')
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .map((l) => l.charCodeAt(0) - 65),
    );

    // Keep each real choice together with whether it is correct.
    let choices = (Array.isArray(q.options) ? q.options : [])
      .map((text, i) => ({ text: String(text ?? '').trim(), correct: originalCorrect.has(i) }))
      .filter((c) => c.text);

    if (shuffleOptions) choices = shuffled(choices, rng);

    return {
      originalNumber: q.question_number ?? idx + 1,
      text: (q.question_text ?? '').trim(),
      choices,
      // Fallback for questions saved without options: show the stored letters.
      fallbackKey: String(q.correct_answer ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    };
  });

  if (shuffleQuestions) items = shuffled(items, rng);

  return items.map((item, i) => {
    const keyLetters = item.choices.length
      ? item.choices.map((c, ci) => (c.correct ? letter(ci) : null)).filter(Boolean)
      : item.fallbackKey;
    return { ...item, number: i + 1, keyLetters };
  });
}

// ── Layout helpers ──────────────────────────────────────────────────────────
const bottomLimit = (doc) => doc.page.height - doc.page.margins.bottom;

function ensureSpace(doc, height) {
  if (doc.y + height > bottomLimit(doc)) doc.addPage();
}

/** Height a question block needs, so it is never split awkwardly across pages. */
function questionHeight(doc, item, width) {
  doc.font('Helvetica').fontSize(11);
  let h = doc.heightOfString(`${item.number}. ${item.text || '(No question text)'}`, { width });
  if (item.keyLetters.length > 1) h += 14;
  if (item.choices.length) {
    for (let i = 0; i < item.choices.length; i++) {
      h += doc.heightOfString(`${letter(i)}.  ${item.choices[i].text}`, { width: width - OPTION_INDENT }) + 3;
    }
  } else {
    h += 22;
  }
  return h + 14;
}

function drawQuestion(doc, item, x, width) {
  ensureSpace(doc, questionHeight(doc, item, width));

  doc.font('Helvetica-Bold').fontSize(11).fillColor(C.ink)
    .text(`${item.number}. `, x, doc.y, { continued: true, width })
    .font('Helvetica')
    .text(item.text || '(No question text)', { width });

  if (item.keyLetters.length > 1) {
    doc.moveDown(0.15).font('Helvetica-Oblique').fontSize(9).fillColor(C.muted)
      .text('Select all that apply.', x + OPTION_INDENT, doc.y, { width: width - OPTION_INDENT });
  }

  doc.moveDown(0.3);

  if (item.choices.length) {
    item.choices.forEach((choice, i) => {
      doc.font('Helvetica').fontSize(11).fillColor(C.body)
        .text(`${letter(i)}.  ${choice.text}`, x + OPTION_INDENT, doc.y, { width: width - OPTION_INDENT });
      doc.moveDown(0.2);
    });
  } else {
    doc.font('Helvetica').fontSize(11).fillColor(C.body)
      .text('Answer: ______________________', x + OPTION_INDENT, doc.y, { width: width - OPTION_INDENT });
  }

  doc.moveDown(0.9);
}

function drawAnswerKey(doc, items, { shuffleQuestions, x, width }) {
  doc.addPage();
  doc.font('Helvetica-Bold').fontSize(18).fillColor(C.brand).text('Answer Key', x, doc.y, { width });
  doc.moveDown(0.2);
  doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(
    shuffleQuestions
      ? 'Matches the printed order of this copy. "Original" is the question number in the saved test, which is the numbering used when scores are uploaded.'
      : 'Matches the printed order of this copy.',
    x, doc.y, { width },
  );
  doc.moveDown(0.8);

  // Row-major grid: 1 2 3 / 4 5 6 / ... so it reads like the paper does.
  const colCount = shuffleQuestions ? 2 : 3;
  const colWidth = width / colCount;
  const rowHeight = 20;

  for (let i = 0; i < items.length; i += colCount) {
    if (doc.y + rowHeight > bottomLimit(doc)) doc.addPage();
    const cy = doc.y;
    items.slice(i, i + colCount).forEach((item, col) => {
      const cx = x + col * colWidth;
      const answer = item.keyLetters.length ? item.keyLetters.join(', ') : '-';
      doc.font('Helvetica-Bold').fontSize(11).fillColor(C.ink)
        .text(`${item.number}.`, cx, cy, { width: 28, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(11).fillColor(C.brand)
        .text(answer, cx + 30, cy, { width: 52, lineBreak: false });
      if (shuffleQuestions) {
        doc.font('Helvetica').fontSize(9).fillColor(C.muted)
          .text(`(Original ${item.originalNumber})`, cx + 86, cy + 2, { width: colWidth - 90, lineBreak: false });
      }
    });
    doc.y = cy + rowHeight;
  }
}

/**
 * Builds the printable test PDF and returns the (unended) PDFKit document.
 * The caller pipes it to the response and calls doc.end().
 *
 * @param {{
 *   assessment: { assessment_title: string, assessment_type?: string, term?: string, school_year?: string },
 *   schoolName?: string|null,
 *   items: ReturnType<typeof prepareTestItems>,
 *   shuffleQuestions?: boolean,
 *   shuffleOptions?: boolean,
 *   includeAnswerKey?: boolean,
 * }} params
 */
export function buildTestPdf({ assessment, schoolName, items, shuffleQuestions = false, shuffleOptions = false, includeAnswerKey = false }) {
  const doc = new PDFDocument({ margin: PAGE_MARGIN, size: 'A4', bufferPages: true });
  const x = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // ── Header ───────────────────────────────────────────────────────────────
  if (schoolName) {
    doc.font('Helvetica').fontSize(10).fillColor(C.muted).text(schoolName, x, doc.y, { width, align: 'center' });
    doc.moveDown(0.3);
  }
  doc.font('Helvetica-Bold').fontSize(18).fillColor(C.brand)
    .text(assessment.assessment_title || 'Untitled test', x, doc.y, { width, align: 'center' });

  const meta = [assessment.assessment_type, assessment.term, assessment.school_year ? `SY ${assessment.school_year}` : null]
    .filter(Boolean).join('  ·  ');
  if (meta) {
    doc.moveDown(0.2).font('Helvetica').fontSize(10).fillColor(C.body).text(meta, x, doc.y, { width, align: 'center' });
  }
  doc.moveDown(1);

  doc.moveTo(x, doc.y).lineTo(x + width, doc.y).strokeColor(C.rule).lineWidth(1).stroke();
  doc.moveDown(0.8);

  doc.font('Helvetica-Oblique').fontSize(9.5).fillColor(C.muted)
    .text('Read each question carefully and choose the best answer.', x, doc.y, { width });
  doc.moveDown(0.9);

  // ── Questions ────────────────────────────────────────────────────────────
  if (items.length === 0) {
    doc.font('Helvetica').fontSize(11).fillColor(C.muted).text('This test has no questions yet.', x, doc.y, { width });
  }
  items.forEach((item) => drawQuestion(doc, item, x, width));

  // ── Answer key (optional, always on its own page) ────────────────────────
  if (includeAnswerKey && items.length) {
    drawAnswerKey(doc, items, { shuffleQuestions, x, width });
  }

  // ── Footer on every page ─────────────────────────────────────────────────
  const versionLabel = [
    shuffleQuestions ? 'questions shuffled' : 'original question order',
    shuffleOptions ? 'choices shuffled' : 'original choice order',
  ].join(', ');
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const footerY = doc.page.height - doc.page.margins.bottom + 18;
    // Writing below the bottom margin would otherwise trigger a new page.
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor(C.muted)
      .text(`${assessment.assessment_title || 'Test'}  ·  ${versionLabel}`, x, footerY, { width: width - 60, lineBreak: false })
      .text(`Page ${i - range.start + 1} of ${range.count}`, x + width - 60, footerY, { width: 60, align: 'right', lineBreak: false });
    doc.page.margins.bottom = savedBottom;
  }

  return doc;
}
