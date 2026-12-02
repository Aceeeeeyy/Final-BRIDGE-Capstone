import { useEffect, useState } from "react";
import { Loader2, Plus, Pencil, Eye, EyeOff, X, Check, Trash2 } from "lucide-react";
import { getCompetencies, createCompetency, updateCompetency, retireCompetency, getSubdomains, createSubdomain, updateSubdomain, deleteSubdomain } from "../../services/api";

// ── ManageCompetencies ───────────────────────────────────────────────────────
// Administrator-only. Competencies were previously two hardcoded, immutable
// seed rows (Tenses of Verbs, Figures of Speech) baked into schema.sql. This
// page makes the taxonomy admin-editable — the study itself still scopes
// BRIDGE's evaluation to those two MATATAG competencies, but the system no
// longer requires a code change to add a third (e.g. Reading Comprehension)
// down the line, which is what lets it generalize past this capstone.
const TERMS = ["Term 1", "Term 2", "Term 3"];
const UNASSIGNED = "Unassigned";

const ManageCompetencies = () => {
  // The term is chosen FIRST, then the subdomain; competencies are then
  // encoded (name + short description) under that term and subdomain.
  const [term, setTerm] = useState(null);
  const [subdomain, setSubdomain] = useState(null);
  // The school's subdomain list (starts with the three MATATAG subdomains; the admin can add more).
  const [subdomainRows, setSubdomainRows] = useState([]);
  const subdomains = subdomainRows.map((r) => r.subdomain_name);
  const selectedRow = subdomainRows.find((r) => r.subdomain_name === subdomain) || null;
  const [subdomainBeforeAdd, setSubdomainBeforeAdd] = useState(null);
  const [renamingSubdomain, setRenamingSubdomain] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showAddSubdomain, setShowAddSubdomain] = useState(false);
  const [newSubdomain, setNewSubdomain] = useState("");
  const [subdomainError, setSubdomainError] = useState(null);
  const [savingSubdomain, setSavingSubdomain] = useState(false);
  const [competencies, setCompetencies] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [includeInactive, setIncludeInactive] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSubdomain, setEditSubdomain] = useState("");

  async function load() {
    if (!term) return;
    setLoading(true);
    const { data, error: err } = await getCompetencies({ includeInactive, term });
    if (err) setError(err);
    else { setCompetencies(data || []); setError(null); }
    setLoading(false);
  }

  // Reload whenever the term or the "show hidden" toggle changes (load() reads both).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [term, includeInactive]);

  async function loadSubdomains() {
    const { data, error: err } = await getSubdomains();
    if (err) setError(err);
    else setSubdomainRows(data || []);
  }

  useEffect(() => { loadSubdomains(); }, []);

  async function handleAddSubdomain() {
    const name = newSubdomain.trim();
    if (!name) { setSubdomainError("Subdomain name is required."); return; }
    setSavingSubdomain(true);
    setSubdomainError(null);
    const { data, error: err } = await createSubdomain(name);
    setSavingSubdomain(false);
    if (err) { setSubdomainError(err); return; }
    setNewSubdomain("");
    setShowAddSubdomain(false);
    await loadSubdomains();
    if (data?.subdomain_name) chooseSubdomain(data.subdomain_name);
  }

  function chooseTerm(t) {
    setTerm(t);
    setCompetencies([]);
    setError(null);
    setShowAddForm(false);
    setFormError(null);
    setEditingId(null);
    setSubdomain(null);
  }

  async function handleRenameSubdomain() {
    const name = renameValue.trim();
    if (!name) { setSubdomainError("Subdomain name is required."); return; }
    setSavingSubdomain(true);
    setSubdomainError(null);
    const { data, error: err } = await updateSubdomain(selectedRow.subdomain_id, name);
    setSavingSubdomain(false);
    if (err) { setSubdomainError(err); return; }
    setRenamingSubdomain(false);
    setSubdomain(data?.subdomain_name || name);
    await loadSubdomains();
    load();
  }

  async function handleDeleteSubdomain() {
    const n = selectedRow.in_use;
    const note = n > 0
      ? `${n} competenc${n === 1 ? "y entry" : "y entries"} under it (across all terms) will become Unassigned. They are not deleted, and their questions and results are kept.`
      : "No competencies are under it.";
    if (!window.confirm(`Delete the subdomain "${selectedRow.subdomain_name}"? ${note}`)) return;
    setSubdomainError(null);
    const { error: err } = await deleteSubdomain(selectedRow.subdomain_id);
    if (err) { setSubdomainError(err); return; }
    setSubdomain(null);
    setShowAddForm(false);
    await loadSubdomains();
    load();
  }

  // Opening "Add subdomain" un-selects the current subdomain (so nothing looks
  // chosen while a new one is being typed); Cancel / closing brings it back.
  function openAddSubdomain() {
    if (showAddSubdomain) { closeAddSubdomain(); return; }
    setSubdomainBeforeAdd(subdomain);
    setSubdomain(null);
    setShowAddForm(false);
    setFormError(null);
    setRenamingSubdomain(false);
    setSubdomainError(null);
    setNewSubdomain("");
    setShowAddSubdomain(true);
  }

  function closeAddSubdomain() {
    setShowAddSubdomain(false);
    setSubdomainError(null);
    setNewSubdomain("");
    setSubdomain(subdomainBeforeAdd);
    setSubdomainBeforeAdd(null);
  }

  function chooseSubdomain(sd) {
    setShowAddSubdomain(false);
    setSubdomainBeforeAdd(null);
    setRenamingSubdomain(false);
    setSubdomainError(null);
    setSubdomain(sd);
    setShowAddForm(false);
    setFormError(null);
  }

  async function handleAdd() {
    if (!subdomain) { setFormError("Choose a subdomain first."); return; }
    if (!newName.trim()) { setFormError("Competency name is required."); return; }
    setSaving(true);
    setFormError(null);
    const { error: err } = await createCompetency({ competencyName: newName.trim(), description: newDescription.trim() || undefined, term, subdomain });
    setSaving(false);
    if (err) { setFormError(err); return; }
    setNewName(""); setNewDescription(""); setShowAddForm(false);
    load();
  }

  function startEdit(c) {
    setEditingId(c.competency_id);
    setEditName(c.competency_name);
    setEditDescription(c.description || "");
    setEditSubdomain(c.subdomain || "");
  }

  async function saveEdit(id) {
    setSaving(true);
    const { error: err } = await updateCompetency(id, {
      competencyName: editName.trim(),
      description: editDescription.trim() || null,
      term,
      ...(editSubdomain ? { subdomain: editSubdomain } : {}),
    });
    setSaving(false);
    if (err) { setError(err); return; }
    setEditingId(null);
    load();
  }

  async function toggleActive(c) {
    if (c.is_active) {
      if (!window.confirm(`Hide "${c.competency_name}" for ${term}? Existing questions and results that reference it are kept — it just won't appear as an option for new ${term} tests. You can unhide it any time.`)) return;
      const { error: err } = await retireCompetency(c.competency_id, term);
      if (err) { setError(err); return; }
    } else {
      const { error: err } = await updateCompetency(c.competency_id, { isActive: true, term });
      if (err) { setError(err); return; }
    }
    load();
  }

  // Safety net: a competency whose subdomain is somehow not in the list still shows up.
  const strayGroups = [...new Set(competencies.map((c) => c.subdomain).filter((sd) => sd && !subdomains.includes(sd)))];

  return (
    <section className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-950">Manage Competencies</h1>
          <p className="max-w-2xl text-slate-600">
            Choose a term, then a subdomain, then type the competency name and a short description.
            Teachers can select these competencies when building tests for that term.
          </p>
        </div>
        {term && subdomain && (
          <button
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#053225] text-white font-semibold px-5 py-2.5 hover:bg-[#6E9277] transition"
          >
            <Plus size={16} /> Add Competency
          </button>
        )}
      </div>

      {/* Step 1: choose the term */}
      <div>
        <div className="text-sm font-semibold text-[#053225] mb-2">1. Choose a term</div>
        <div className="inline-flex flex-wrap gap-2">
          {TERMS.map((t) => (
            <button
              key={t}
              onClick={() => chooseTerm(t)}
              aria-pressed={term === t}
              className={`rounded-lg px-5 py-2 text-sm font-semibold border transition ${
                term === t
                  ? "bg-[#053225] text-white border-[#053225]"
                  : "bg-white text-[#053225] border-[#053225]/30 hover:bg-[#053225]/5"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {!term && (
        <div className="rounded-2xl border border-dashed border-[#053225]/30 bg-white p-6 text-sm text-[#053225]/70">
          Pick Term 1, Term 2 or Term 3 above to see and encode its competencies.
        </div>
      )}

      {/* Step 2: choose the subdomain */}
      {term && (
        <div>
          <div className="text-sm font-semibold text-[#053225] mb-2">2. Choose a subdomain</div>
          <div className="inline-flex flex-wrap gap-2">
            {subdomains.map((sd) => (
              <button
                key={sd}
                onClick={() => chooseSubdomain(sd)}
                aria-pressed={subdomain === sd}
                className={`rounded-lg px-5 py-2 text-sm font-semibold border transition ${
                  subdomain === sd
                    ? "bg-[#053225] text-white border-[#053225]"
                    : "bg-white text-[#053225] border-[#053225]/30 hover:bg-[#053225]/5"
                }`}
              >
                {sd}
              </button>
            ))}
            <button
              onClick={openAddSubdomain}
              aria-pressed={showAddSubdomain}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold border border-dashed border-[#053225]/40 text-[#053225] hover:bg-[#053225]/5 transition ${showAddSubdomain ? "bg-[#053225]/10" : ""}`}
            >
              <Plus size={14} /> Add subdomain
            </button>
          </div>
          {selectedRow && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[#053225]">
              {renamingSubdomain ? (
                <>
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") handleRenameSubdomain(); }}
                    maxLength={80}
                    aria-label="New subdomain name"
                    className="rounded-lg border border-[#053225]/30 bg-white px-3 py-1.5 text-sm w-72 max-w-full"
                  />
                  <button
                    onClick={handleRenameSubdomain}
                    disabled={savingSubdomain}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#053225] text-white text-xs font-semibold px-3 py-1.5 disabled:opacity-60"
                  >
                    {savingSubdomain ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save
                  </button>
                  <button
                    onClick={() => { setRenamingSubdomain(false); setSubdomainError(null); }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#053225]/30 text-[#053225] text-xs font-semibold px-3 py-1.5"
                  >
                    <X size={12} /> Cancel
                  </button>
                </>
              ) : (
                <>
                  <span className="text-[#053225]/70">Selected: <span className="font-semibold text-[#053225]">{selectedRow.subdomain_name}</span></span>
                  <button
                    onClick={() => { setRenameValue(selectedRow.subdomain_name); setRenamingSubdomain(true); setSubdomainError(null); setShowAddSubdomain(false); }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#053225]/30 text-[#053225] text-xs font-semibold px-3 py-1.5 hover:bg-[#053225]/5"
                  >
                    <Pencil size={12} /> Rename
                  </button>
                  <button
                    onClick={handleDeleteSubdomain}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 text-red-600 text-xs font-semibold px-3 py-1.5 hover:bg-red-50"
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                </>
              )}
            </div>
          )}
          {!showAddSubdomain && subdomainError && <p className="mt-2 text-sm text-red-600">{subdomainError}</p>}
          {showAddSubdomain && (
            <div className="mt-3 rounded-2xl bg-[#053225]/10 p-4 space-y-3 max-w-xl">
              <input
                value={newSubdomain}
                onChange={(e) => setNewSubdomain(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleAddSubdomain(); }}
                maxLength={80}
                placeholder="New subdomain name"
                className="w-full rounded-lg border border-[#053225]/30 bg-white px-4 py-2 text-sm"
              />
              {subdomainError && <p className="text-sm text-red-600">{subdomainError}</p>}
              <div className="flex gap-2">
                <button
                  onClick={handleAddSubdomain}
                  disabled={savingSubdomain}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#053225] text-white text-sm font-semibold px-4 py-2 hover:bg-[#6E9277] transition disabled:opacity-60"
                >
                  {savingSubdomain ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save
                </button>
                <button
                  onClick={closeAddSubdomain}
                  className="inline-flex items-center gap-2 rounded-lg bg-white border border-[#053225]/30 text-[#053225] text-sm font-semibold px-4 py-2"
                >
                  <X size={14} /> Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {term && !subdomain && (
        <div className="rounded-2xl border border-dashed border-[#053225]/30 bg-white p-6 text-sm text-[#053225]/70">
          Pick a subdomain above to add a competency under it. The list below shows everything already encoded for {term}.
        </div>
      )}

      {term && subdomain && <div className="text-sm font-semibold text-[#053225]">3. Add a competency under {subdomain} ({term})</div>}

      {term && subdomain && showAddForm && (
        <div className="rounded-2xl bg-[#053225]/10 p-4 sm:p-6 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Competency name (e.g. Reading Comprehension)"
              className="rounded-lg border border-[#053225]/30 bg-white px-4 py-2 text-sm"
            />
            <input
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Short description"
              className="rounded-lg border border-[#053225]/30 bg-white px-4 py-2 text-sm"
            />
          </div>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex gap-2">
            <button
              onClick={handleAdd}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#053225] text-white text-sm font-semibold px-4 py-2 hover:bg-[#6E9277] transition disabled:opacity-60"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save
            </button>
            <button
              onClick={() => { setShowAddForm(false); setFormError(null); }}
              className="inline-flex items-center gap-2 rounded-lg bg-white border border-[#053225]/30 text-[#053225] text-sm font-semibold px-4 py-2"
            >
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {term && (
        <label className="flex items-center gap-2 text-sm text-[#053225]/80 w-fit">
          <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
          Show hidden competencies
        </label>
      )}

      {term && loading && (
        <div className="flex items-center gap-2 text-[#053225]/70">
          <Loader2 className="animate-spin" size={18} /> Loading competencies...
        </div>
      )}
      {term && error && <div className="rounded-xl border border-red-200 bg-red-50 text-red-700 p-4 text-sm">{error}</div>}

      {term && !loading && !error && competencies.length === 0 && (
        <div className="rounded-2xl bg-white border border-[#053225]/10 shadow-sm">
          <p className="p-6 text-sm text-[#053225]/60">No competencies for {term} yet. Choose a subdomain, then use Add Competency to encode one.</p>
        </div>
      )}

      {term && !loading && !error && [...subdomains, ...strayGroups, UNASSIGNED].map((group) => {
        const items = competencies.filter((c) => (c.subdomain || UNASSIGNED) === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="space-y-2">
            <div className="text-sm font-semibold text-[#053225]">
              {group} <span className="font-normal text-[#053225]/60">({items.length})</span>
            </div>
            <div className="rounded-2xl bg-white border border-[#053225]/10 shadow-sm overflow-hidden">
              {items.map((c) => (
                <div key={c.competency_id} className={`p-5 border-b border-[#053225]/5 last:border-0 ${!c.is_active ? "opacity-60" : ""}`}>
                  {editingId === c.competency_id ? (
                    <div className="space-y-2">
                      <select value={editSubdomain} onChange={(e) => setEditSubdomain(e.target.value)} className="w-full rounded-lg border border-[#053225]/30 bg-white px-3 py-1.5 text-sm">
                        <option value="">Subdomain (not set)</option>
                        {subdomains.map((sd) => <option key={sd} value={sd}>{sd}</option>)}
                      </select>
                      <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-lg border border-[#053225]/30 px-3 py-1.5 text-sm" />
                      <input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} placeholder="Description" className="w-full rounded-lg border border-[#053225]/30 px-3 py-1.5 text-sm" />
                      <p className="text-xs text-[#053225]/60">Name and description changes apply to this competency in every term. The subdomain applies to {term} only.</p>
                      <div className="flex gap-2">
                        <button onClick={() => saveEdit(c.competency_id)} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-[#053225] text-white text-xs font-semibold px-3 py-1.5">
                          <Check size={12} /> Save
                        </button>
                        <button onClick={() => setEditingId(null)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#053225]/30 text-[#053225] text-xs font-semibold px-3 py-1.5">
                          <X size={12} /> Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div>
                        <div className="font-semibold text-[#053225] flex flex-wrap items-center gap-2 break-words">
                          {c.competency_name}
                          {!c.is_active && <span className="text-xs font-medium text-slate-400 border border-slate-300 rounded-full px-2 py-0.5">Hidden</span>}
                        </div>
                        {c.description && <div className="text-sm text-slate-600 mt-0.5">{c.description}</div>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button onClick={() => startEdit(c)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#053225]/30 text-[#053225] text-xs font-semibold px-3 py-1.5 hover:bg-[#053225]/5">
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          onClick={() => toggleActive(c)}
                          className={`inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3 py-1.5 border ${
                            c.is_active ? "border-red-300 text-red-600 hover:bg-red-50" : "border-green-300 text-green-700 hover:bg-green-50"
                          }`}
                        >
                          {c.is_active ? <><EyeOff size={12} /> Hide</> : <><Eye size={12} /> Unhide</>}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
};

export default ManageCompetencies;
