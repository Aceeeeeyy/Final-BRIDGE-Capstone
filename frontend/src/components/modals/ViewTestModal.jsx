import { useState, useEffect } from "react";
import { Eye, Loader2, X, Lock } from "lucide-react";
import QuestionCard from "./QuestionCard";
import { getAssessment } from "../../services/api";

// Read-only view of a published test (Ready for scores / Completed): the title,
// term, school year and every question with its answer choices and answer key.
// There is nothing to edit here on purpose — a published test is locked.
//
// Props:
// - assessmentId: which test to show
// - title: shown in the header while the test is still loading
// - onClose: called when the dialog is dismissed
const ViewTestModal = ({ assessmentId, title, onClose }) => {
  const [test, setTest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error: err } = await getAssessment(assessmentId);
      if (!active) return;
      if (err || !data) setError(err || "Could not load this test.");
      else setTest(data);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [assessmentId]);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Same shape QuestionCard already expects.
  function toDisplayQuestion(q) {
    const letters = (q.correct_answer || "").split(",").map((l) => l.trim()).filter(Boolean);
    return {
      id: q.question_id,
      competencyName: q.competencies?.competency_name,
      text: q.question_text,
      options: Array.isArray(q.options) ? q.options : [],
      answers: letters.map((l) => l.charCodeAt(0) - 65),
    };
  }

  const questions = (test?.questions || []).map(toDisplayQuestion);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="View test questions"
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#F1FFF5] border border-[#053225]/20 shadow-xl p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#053225] flex items-center gap-2">
              <Eye size={18} /> View questions
            </h2>
            <p className="text-sm text-[#053225]/70 break-words">{test?.assessment_title || title || "Untitled test"}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded hover:bg-[#053225]/10 text-[#053225]"
          >
            <X size={18} />
          </button>
        </div>

        {test && (
          <p className="text-xs text-[#053225]/70 mb-3">
            {test.assessment_type} &middot; {test.term}
            {test.school_year ? ` · SY ${test.school_year}` : ""} &middot; {questions.length} question{questions.length === 1 ? "" : "s"}
          </p>
        )}

        <div className="rounded-lg bg-amber-100 border border-amber-400 text-amber-900 text-xs p-3 mb-3 flex items-start gap-2">
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>This test is published, so it is view-only. Its questions and answer key can't be edited.</span>
        </div>

        <div className="flex-1 overflow-auto pr-1">
          {loading && (
            <div className="flex items-center gap-2 text-[#053225]/70 text-sm py-6">
              <Loader2 size={16} className="animate-spin" /> Loading questions...
            </div>
          )}
          {error && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm p-3">{error}</div>}
          {!loading && !error && questions.length === 0 && (
            <p className="text-sm text-[#053225]/60 py-4">This test has no questions.</p>
          )}
          {questions.map((q, i) => (
            <QuestionCard key={q.id} question={q} number={i + 1} readOnly />
          ))}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#053225] text-[#F1FFF5] hover:bg-[#6E9277] transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ViewTestModal;
