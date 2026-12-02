import { Router } from 'express';
import { supabase } from '../supabaseClient.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, createCompetencySchema, updateCompetencySchema, createSubdomainSchema, competencyTermQuerySchema } from '../validation/schemas.js';
import { validateParams, uuidParamSchema } from '../middleware/validation.js';
import { logAction } from '../utils/auditLog.js';

const router = Router();
router.use(requireAuth);

const FIELDS = 'competency_id, competency_name, description, is_active, created_at';
const TERMS = ['Term 1', 'Term 2', 'Term 3'];

// Every competency belongs to ONE school (competencies.school_name). Schools are
// independent: users only ever see and change their own school's list, and the
// school always comes from the signed JWT, never from the request body.
//
// Competencies are organised per TERM through competency_terms: the admin picks
// a term first, then encodes the competencies for it. A competency is one row
// per school (so history and the Competency Trend keep working across terms);
// the link table says which terms it is offered in, and whether it is hidden
// in that term. Hide / unhide therefore applies to one term at a time.


// ── Subdomains (per-school list) ──────────────────────────────────────────────
// The three MATATAG English subdomains are the starting list. The Administrator
// can add more from Manage Competencies, so the list lives in
// competency_subdomains. A school that has no rows yet gets the defaults.
const DEFAULT_SUBDOMAINS = ['Listening and Reading', 'Speaking and Writing', 'Viewing and Representing'];

async function loadSubdomains(schoolName) {
  const read = () => supabase
    .from('competency_subdomains')
    .select('subdomain_id, subdomain_name, created_at')
    .eq('school_name', schoolName)
    .order('created_at', { ascending: true })
    .order('subdomain_name', { ascending: true });

  let { data, error } = await read();
  if (error) return { error };

  if (!data || data.length === 0) {
    // Plain inserts: a concurrent request may seed the same rows first, and the
    // unique index then rejects the duplicate, which is harmless.
    for (const n of DEFAULT_SUBDOMAINS) {
      await supabase.from('competency_subdomains').insert({ school_name: schoolName, subdomain_name: n });
    }
    ({ data, error } = await read());
    if (error) return { error };
  }
  return { data };
}

// Returns the school's own spelling of a subdomain (case-insensitive match), or null.
async function canonicalSubdomain(schoolName, name) {
  const { data, error } = await loadSubdomains(schoolName);
  if (error) return { error };
  const match = (data || []).find((d) => d.subdomain_name.toLowerCase() === String(name).trim().toLowerCase());
  return { name: match ? match.subdomain_name : null };
}

// ── GET /api/competencies/subdomains ──────────────────────────────────────────
// Each row also carries in_use: how many competency entries (one per term a
// competency is offered in) currently sit under it, so the page can warn before
// a delete.
async function schoolCompetencyIds(schoolName) {
  const { data, error } = await supabase.from('competencies').select('competency_id').eq('school_name', schoolName);
  if (error) return { error };
  return { ids: (data || []).map((c) => c.competency_id) };
}

router.get('/subdomains', async (req, res) => {
  const { data, error } = await loadSubdomains(req.user.schoolName);
  if (error) return res.status(500).json({ error: error.message });

  const counts = {};
  const { ids, error: idsErr } = await schoolCompetencyIds(req.user.schoolName);
  if (idsErr) return res.status(500).json({ error: idsErr.message });
  if (ids.length > 0) {
    const { data: links, error: linkErr } = await supabase
      .from('competency_terms')
      .select('subdomain')
      .in('competency_id', ids)
      .not('subdomain', 'is', null);
    if (linkErr) return res.status(500).json({ error: linkErr.message });
    for (const l of links || []) counts[l.subdomain] = (counts[l.subdomain] || 0) + 1;
  }
  return res.json(data.map((d) => ({ ...d, in_use: counts[d.subdomain_name] || 0 })));
});

// ── POST /api/competencies/subdomains ─────────────────────────────────────────
// Administrator only. Body: { subdomainName }
router.post('/subdomains', requireRole('Administrator'), validateBody(createSubdomainSchema), async (req, res) => {
  const { subdomainName } = req.body;

  const existing = await canonicalSubdomain(req.user.schoolName, subdomainName);
  if (existing.error) return res.status(500).json({ error: existing.error.message });
  if (existing.name) return res.status(409).json({ error: `"${existing.name}" already exists.` });

  const { data, error } = await supabase
    .from('competency_subdomains')
    .insert({ school_name: req.user.schoolName, subdomain_name: subdomainName, created_by: req.user.userId })
    .select('subdomain_id, subdomain_name, created_at')
    .single();
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A subdomain with this name already exists.' });
    return res.status(500).json({ error: error.message });
  }

  logAction({ userId: req.user.userId, action: 'SUBDOMAIN_CREATE', entityType: 'competency_subdomain', entityId: data.subdomain_id, metadata: { subdomainName }, req });
  return res.status(201).json(data);
});

// ── PATCH /api/competencies/subdomains/:id ────────────────────────────────────
// Administrator only. Renames a subdomain; every competency that sits under it
// (in any term) follows the new name.
router.patch('/subdomains/:id', requireRole('Administrator'), validateParams(uuidParamSchema('id')), validateBody(createSubdomainSchema), async (req, res) => {
  const { subdomainName } = req.body;
  const schoolName = req.user.schoolName;

  const { data: row, error: rowErr } = await supabase
    .from('competency_subdomains')
    .select('subdomain_id, subdomain_name, created_at')
    .eq('subdomain_id', req.params.id)
    .eq('school_name', schoolName)
    .maybeSingle();
  if (rowErr) return res.status(500).json({ error: rowErr.message });
  if (!row) return res.status(404).json({ error: 'Subdomain not found.' });

  if (row.subdomain_name === subdomainName) return res.json(row);

  const { data: list, error: listErr } = await loadSubdomains(schoolName);
  if (listErr) return res.status(500).json({ error: listErr.message });
  const clash = list.find((d) => d.subdomain_id !== row.subdomain_id && d.subdomain_name.toLowerCase() === subdomainName.toLowerCase());
  if (clash) return res.status(409).json({ error: `"${clash.subdomain_name}" already exists.` });

  const { data: updated, error: upErr } = await supabase
    .from('competency_subdomains')
    .update({ subdomain_name: subdomainName })
    .eq('subdomain_id', row.subdomain_id)
    .eq('school_name', schoolName)
    .select('subdomain_id, subdomain_name, created_at')
    .single();
  if (upErr) {
    if (upErr.code === '23505') return res.status(409).json({ error: 'A subdomain with this name already exists.' });
    return res.status(500).json({ error: upErr.message });
  }

  // Competencies store the subdomain by name, so carry them over to the new name.
  const { ids, error: idsErr } = await schoolCompetencyIds(schoolName);
  let cascadeErr = idsErr;
  if (!cascadeErr && ids.length > 0) {
    ({ error: cascadeErr } = await supabase
      .from('competency_terms')
      .update({ subdomain: subdomainName })
      .eq('subdomain', row.subdomain_name)
      .in('competency_id', ids));
  }
  if (cascadeErr) {
    // Put the old name back so nothing is left pointing at a name that no longer exists.
    await supabase.from('competency_subdomains').update({ subdomain_name: row.subdomain_name }).eq('subdomain_id', row.subdomain_id);
    return res.status(500).json({ error: cascadeErr.message });
  }

  logAction({ userId: req.user.userId, action: 'SUBDOMAIN_RENAME', entityType: 'competency_subdomain', entityId: row.subdomain_id, metadata: { from: row.subdomain_name, to: subdomainName }, req });
  return res.json(updated);
});

// ── DELETE /api/competencies/subdomains/:id ───────────────────────────────────
// Administrator only. Deletes a subdomain. Competencies under it are NOT deleted:
// they move to "Unassigned" (in every term) and keep all their questions and
// results. The last remaining subdomain cannot be deleted.
router.delete('/subdomains/:id', requireRole('Administrator'), validateParams(uuidParamSchema('id')), async (req, res) => {
  const schoolName = req.user.schoolName;

  const { data: row, error: rowErr } = await supabase
    .from('competency_subdomains')
    .select('subdomain_id, subdomain_name')
    .eq('subdomain_id', req.params.id)
    .eq('school_name', schoolName)
    .maybeSingle();
  if (rowErr) return res.status(500).json({ error: rowErr.message });
  if (!row) return res.status(404).json({ error: 'Subdomain not found.' });

  const { data: list, error: listErr } = await loadSubdomains(schoolName);
  if (listErr) return res.status(500).json({ error: listErr.message });
  if (list.length <= 1) return res.status(409).json({ error: 'You need at least one subdomain. Add another one before deleting this one.' });

  // Unassign first, delete second: if the second step fails, nothing is left pointing at a missing subdomain.
  const { ids, error: idsErr } = await schoolCompetencyIds(schoolName);
  if (idsErr) return res.status(500).json({ error: idsErr.message });
  let unassigned = 0;
  if (ids.length > 0) {
    const { data: moved, error: moveErr } = await supabase
      .from('competency_terms')
      .update({ subdomain: null })
      .eq('subdomain', row.subdomain_name)
      .in('competency_id', ids)
      .select('competency_id');
    if (moveErr) return res.status(500).json({ error: moveErr.message });
    unassigned = (moved || []).length;
  }

  const { error: delErr } = await supabase
    .from('competency_subdomains')
    .delete()
    .eq('subdomain_id', row.subdomain_id)
    .eq('school_name', schoolName);
  if (delErr) return res.status(500).json({ error: delErr.message });

  logAction({ userId: req.user.userId, action: 'SUBDOMAIN_DELETE', entityType: 'competency_subdomain', entityId: row.subdomain_id, metadata: { subdomainName: row.subdomain_name, unassigned }, req });
  return res.json({ message: `Subdomain deleted. ${unassigned} competenc${unassigned === 1 ? 'y entry is' : 'y entries are'} now Unassigned.`, unassigned });
});

// ── GET /api/competencies ─────────────────────────────────────────────────────
// ?term=Term 1  → only the competencies offered in that term (what the
//                 QuestionBuilder uses, based on the test's term).
// no term       → every competency of the school (trend picker, etc.).
// ?includeInactive=true (Administrator only) also returns the hidden ones.
router.get('/', async (req, res) => {
  const includeInactive = req.query.includeInactive === 'true' && req.user.role === 'Administrator';
  const term = req.query.term;

  if (term !== undefined && !TERMS.includes(term)) {
    return res.status(400).json({ error: 'term must be Term 1, Term 2 or Term 3.' });
  }

  if (!term) {
    let query = supabase
      .from('competencies')
      .select(FIELDS)
      .eq('school_name', req.user.schoolName)
      .order('competency_name', { ascending: true });
    if (!includeInactive) query = query.eq('is_active', true);
    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });
    return res.json(data);
  }

  let query = supabase
    .from('competencies')
    .select(`${FIELDS}, competency_terms!inner(term, is_active, subdomain)`)
    .eq('school_name', req.user.schoolName)
    .eq('is_active', true)
    .eq('competency_terms.term', term)
    .order('competency_name', { ascending: true });
  if (!includeInactive) query = query.eq('competency_terms.is_active', true);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });

  // Report the per-term hidden state as is_active, and drop the join detail.
  return res.json((data || []).map(({ competency_terms, ...c }) => ({
    ...c,
    is_active: competency_terms?.[0]?.is_active ?? c.is_active,
    subdomain: competency_terms?.[0]?.subdomain ?? null,
  })));
});

// ── POST /api/competencies ────────────────────────────────────────────────────
// Administrator only. Adds a competency to ONE term.
// Body: { competencyName, description?, term, subdomain }
// If the school already has a competency with this name (e.g. from another
// term) it is offered in this term too instead of creating a duplicate.
router.post('/', requireRole('Administrator'), validateBody(createCompetencySchema), async (req, res) => {
  const { competencyName, description, term } = req.body;

  const sd = await canonicalSubdomain(req.user.schoolName, req.body.subdomain);
  if (sd.error) return res.status(500).json({ error: sd.error.message });
  if (!sd.name) return res.status(400).json({ error: 'Unknown subdomain. Choose one from the list or add it first.' });
  const subdomain = sd.name;

  // The school's list is small, so compare names (case-insensitively) here.
  const { data: existingRows, error: findErr } = await supabase
    .from('competencies')
    .select(FIELDS)
    .eq('school_name', req.user.schoolName);
  if (findErr) return res.status(500).json({ error: findErr.message });

  const existing = (existingRows || []).find((c) => c.competency_name.toLowerCase() === competencyName.toLowerCase());

  if (existing) {
    const { data: link, error: linkErr } = await supabase
      .from('competency_terms')
      .select('is_active')
      .eq('competency_id', existing.competency_id)
      .eq('term', term)
      .maybeSingle();
    if (linkErr) return res.status(500).json({ error: linkErr.message });

    if (link?.is_active) {
      return res.status(409).json({ error: `"${existing.competency_name}" is already in ${term}.` });
    }

    // Offered in another term, or hidden here: bring it into / back to this term.
    const { error: upErr } = await supabase
      .from('competency_terms')
      .upsert({ competency_id: existing.competency_id, term, is_active: true, subdomain }, { onConflict: 'competency_id,term' });
    if (upErr) return res.status(500).json({ error: upErr.message });
    if (!existing.is_active) {
      await supabase.from('competencies').update({ is_active: true }).eq('competency_id', existing.competency_id);
    }

    logAction({ userId: req.user.userId, action: 'COMPETENCY_TERM_ADD', entityType: 'competency', entityId: existing.competency_id, metadata: { competencyName: existing.competency_name, term, subdomain }, req });
    return res.status(200).json({ ...existing, is_active: true, subdomain });
  }

  const { data, error } = await supabase
    .from('competencies')
    .insert({ competency_name: competencyName, description: description || null, created_by: req.user.userId, school_name: req.user.schoolName })
    .select(FIELDS)
    .single();

  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A competency with this name already exists.' });
    return res.status(500).json({ error: error.message });
  }

  const { error: linkErr } = await supabase
    .from('competency_terms')
    .insert({ competency_id: data.competency_id, term, is_active: true, subdomain });
  if (linkErr) {
    // Do not leave a competency that no term can see.
    await supabase.from('competencies').delete().eq('competency_id', data.competency_id);
    return res.status(500).json({ error: linkErr.message });
  }

  logAction({ userId: req.user.userId, action: 'COMPETENCY_CREATE', entityType: 'competency', entityId: data.competency_id, metadata: { competencyName, term, subdomain }, req });

  return res.status(201).json({ ...data, subdomain });
});

// ── PATCH /api/competencies/:id ───────────────────────────────────────────────
// Administrator only. Edits a competency's name/description (applies in every
// term it appears in), or hides/unhides it for ONE term.
// Body: { competencyName?, description?, isActive?, subdomain?, term? }  (term required with isActive / subdomain)
// Hiding (rather than deleting) keeps every question and result that already
// references the competency.
router.patch('/:id', requireRole('Administrator'), validateParams(uuidParamSchema('id')), validateBody(updateCompetencySchema), async (req, res) => {
  const { competencyName, description, isActive, term } = req.body;
  let subdomain = req.body.subdomain;
  const updates = {};
  if (competencyName !== undefined) updates.competency_name = competencyName;
  if (description !== undefined) updates.description = description;

  if (Object.keys(updates).length === 0 && isActive === undefined && subdomain === undefined) {
    return res.status(400).json({ error: 'No fields to update.' });
  }

  // Confirm the competency belongs to this school before touching anything.
  const { data: owned, error: ownErr } = await supabase
    .from('competencies')
    .select('competency_id')
    .eq('competency_id', req.params.id)
    .eq('school_name', req.user.schoolName)
    .maybeSingle();
  if (ownErr) return res.status(500).json({ error: ownErr.message });
  if (!owned) return res.status(404).json({ error: 'Competency not found.' });

  if (subdomain !== undefined) {
    const sd = await canonicalSubdomain(req.user.schoolName, subdomain);
    if (sd.error) return res.status(500).json({ error: sd.error.message });
    if (!sd.name) return res.status(400).json({ error: 'Unknown subdomain. Choose one from the list or add it first.' });
    subdomain = sd.name;
  }

  if (isActive !== undefined || subdomain !== undefined) {
    const linkUpdates = {};
    if (isActive !== undefined) linkUpdates.is_active = isActive;
    if (subdomain !== undefined) linkUpdates.subdomain = subdomain;
    const { data: linked, error: linkErr } = await supabase
      .from('competency_terms')
      .update(linkUpdates)
      .eq('competency_id', req.params.id)
      .eq('term', term)
      .select('term')
      .maybeSingle();
    if (linkErr) return res.status(500).json({ error: linkErr.message });
    if (!linked) return res.status(404).json({ error: `This competency is not part of ${term}.` });
  }

  let data = null;
  if (Object.keys(updates).length > 0) {
    const result = await supabase
      .from('competencies')
      .update(updates)
      .eq('competency_id', req.params.id)
      .eq('school_name', req.user.schoolName)
      .select(FIELDS)
      .maybeSingle();
    if (result.error) {
      if (result.error.code === '23505') return res.status(409).json({ error: 'A competency with this name already exists.' });
      return res.status(500).json({ error: result.error.message });
    }
    data = result.data;
  } else {
    const result = await supabase.from('competencies').select(FIELDS).eq('competency_id', req.params.id).maybeSingle();
    data = result.data;
  }
  if (!data) return res.status(404).json({ error: 'Competency not found.' });

  logAction({ userId: req.user.userId, action: 'COMPETENCY_UPDATE', entityType: 'competency', entityId: req.params.id, metadata: { ...updates, ...(isActive !== undefined || subdomain !== undefined ? { isActive, subdomain, term } : {}) }, req });

  return res.json({ ...data, ...(isActive !== undefined ? { is_active: isActive } : {}), ...(subdomain !== undefined ? { subdomain } : {}) });
});

// ── DELETE /api/competencies/:id?term=Term 1 ─────────────────────────────────
// Administrator only. Hides the competency for ONE term (soft delete). A hard
// DELETE is never used: questions and competency_results reference
// competency_id, so it would either fail on the foreign key or silently orphan
// historical data. Use PATCH { isActive: true, term } to unhide.
router.delete('/:id', requireRole('Administrator'), validateParams(uuidParamSchema('id')), async (req, res) => {
  const parsed = competencyTermQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'term must be Term 1, Term 2 or Term 3.' });
  const { term } = parsed.data;

  const { data: owned, error: ownErr } = await supabase
    .from('competencies')
    .select('competency_id')
    .eq('competency_id', req.params.id)
    .eq('school_name', req.user.schoolName)
    .maybeSingle();
  if (ownErr) return res.status(500).json({ error: ownErr.message });
  if (!owned) return res.status(404).json({ error: 'Competency not found.' });

  const { data, error } = await supabase
    .from('competency_terms')
    .update({ is_active: false })
    .eq('competency_id', req.params.id)
    .eq('term', term)
    .select('term')
    .maybeSingle();

  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: `This competency is not part of ${term}.` });

  logAction({ userId: req.user.userId, action: 'COMPETENCY_RETIRE', entityType: 'competency', entityId: req.params.id, metadata: { term }, req });

  return res.json({ message: `Competency hidden for ${term}.` });
});

export default router;
