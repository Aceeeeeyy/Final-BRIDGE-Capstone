import { useState, useEffect } from "react";
import { Printer, Loader2, X, Shuffle } from "lucide-react";
import { exportTestPdf } from "../../services/api";

// Asks how the test should be printed, then downloads the PDF.
// Leave both shuffle boxes unticked to print the questions exactly as saved.
//
// Props:
// - assessmentId: which test to print
// - title: shown in the header
// - onClose: called when the dialog is dismissed
const PrintTestModal = ({ assessmentId, title, onClose }) => {
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [includeAnswerKey, setIncludeAnswerKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Close on Escape (unless a download is in progress).
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape" && !busy) onClose?.();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function handleDownload() {
    setBusy(true);
    setError(null);
    const { error: err } = await exportTestPdf(assessmentId, { shuffleQuestions, shuffleOptions, includeAnswerKey });
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    onClose?.();
  }

  const anyShuffle = shuffleQuestions || shuffleOptions;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={() => { if (!busy) onClose?.(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Print test as PDF"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#F1FFF5] border border-[#053225]/20 shadow-xl p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#053225] flex items-center gap-2">
              <Printer size={18} /> Print as PDF
            </h2>
            <p className="text-sm text-[#053225]/70 truncate">{title || "Untitled test"}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            title="Close"
            className="p-1 rounded hover:bg-[#053225]/10 text-[#053225] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-2">
          <label className="flex items-start gap-3 rounded-lg bg-[#6E9277]/20 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={shuffleQuestions}
              onChange={(e) => setShuffleQuestions(e.target.checked)}
              className="mt-1 accent-[#053225]"
            />
            <span className="text-sm text-[#053225]">
              <span className="font-semibold">Shuffle questions</span>
              <span className="block text-xs text-[#053225]/70">Print the questions in a random order.</span>
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-lg bg-[#6E9277]/20 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={shuffleOptions}
              onChange={(e) => setShuffleOptions(e.target.checked)}
              className="mt-1 accent-[#053225]"
            />
            <span className="text-sm text-[#053225]">
              <span className="font-semibold">Shuffle answer choices</span>
              <span className="block text-xs text-[#053225]/70">Rearrange the A, B, C, D choices within each question.</span>
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-lg bg-[#6E9277]/20 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAnswerKey}
              onChange={(e) => setIncludeAnswerKey(e.target.checked)}
              className="mt-1 accent-[#053225]"
            />
            <span className="text-sm text-[#053225]">
              <span className="font-semibold">Include answer key</span>
              <span className="block text-xs text-[#053225]/70">Adds a separate last page. It always matches the printed copy.</span>
            </span>
          </label>
        </div>

        <p className="mt-3 text-xs text-[#053225]/70 flex items-start gap-2">
          <Shuffle size={14} className="mt-0.5 shrink-0" />
          <span>
            {anyShuffle
              ? "A new random version is made every time you download. Your saved test is not changed."
              : "With both shuffle options off, the test prints exactly as you saved it."}
          </span>
        </p>

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm p-3">{error}</div>
        )}

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-[#053225] hover:bg-[#053225]/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={busy}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-[#053225] text-[#F1FFF5] hover:bg-[#6E9277] transition disabled:opacity-60"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
            {busy ? "Preparing PDF..." : "Download PDF"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrintTestModal;
