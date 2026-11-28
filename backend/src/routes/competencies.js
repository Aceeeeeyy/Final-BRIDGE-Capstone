import { Router } from 'express';
import { supabase } from '../supabaseClient.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, createCompetencySchema, updateCompetencySchema, competencyTermQuerySchema } from '../validation/schemas.js';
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
    .select(`${FIELDS}, competency_terms!inner(term, is_active)`)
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
  })));
});

// ── POST /api/competencies ────────────────────────────────────────────────────
// Administrator only. Adds a competency to ONE term.
// Body: { competencyName, description?, term }
// If the school already has a competency with this name (e.g. from another
// term) it is offered in this term too instead of creating a duplicate.
router.post('/', requireRole('Administrator'), validateBody(createCompetencySchema), async (req, res) => {
  const { competencyName, description, term } = req.body;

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
      .upsert({ competency_id: existing.competency_id, term, is_active: true }, { onConflict: 'competency_id,term' });
    if (upErr) return res.status(500).json({ error: upErr.message });
    if (!existing.is_active) {
      await supabase.from('competencies').update({ is_active: true }).eq('competency_id', existing.competency_id);
    }

    logAction({ userId: req.user.userId, action: 'COMPETENCY_TERM_ADD', entityType: 'competency', entityId: existing.competency_id, metadata: { competencyName: existing.competency_name, term }, req });
    return res.status(200).json({ ...existing, is_active: true });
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
    .insert({ competency_id: data.competency_id, term, is_active: true });
  if (linkErr) {
    // Do not leave a competency that no term can see.
    await supabase.from('competencies').delete().eq('competency_id', data.competency_id);
    return res.status(500).json({ error: linkErr.message });
  }

  logAction({ userId: req.user.userId, action: 'COMPETENCY_CREATE', entityType: 'competency', entityId: data.competency_id, metadata: { competencyName, term }, req });

  return res.status(201).json(data);
});

// ── PATCH /api/competencies/:id ───────────────────────────────────────────────
// Administrator only. Edits a competency's name/description (applies in every
// term it appears in), or hides/unhides it for ONE term.
// Body: { competencyName?, description?, isActive?, term? }  (term required with isActive)
// Hiding (rather than deleting) keeps every question and result that already
// references the competency.
router.patch('/:id', requireRole('Administrator'), validateParams(uuidParamSchema('id')), validateBody(updateCompetencySchema), async (req, res) => {
  const { competencyName, description, isActive, term } = req.body;
  const updates = {};
  if (competencyName !== undefined) updates.competency_name = competencyName;
  if (description !== undefined) updates.description = description;

  if (Object.keys(updates).length === 0 && isActive === undefined) {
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

  if (isActive !== undefined) {
    const { data: linked, error: linkErr } = await supabase
      .from('competency_terms')
      .update({ is_active: isActive })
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

  logAction({ userId: req.user.userId, action: 'COMPETENCY_UPDATE', entityType: 'competency', entityId: req.params.id, metadata: { ...updates, ...(isActive !== undefined ? { isActive, term } : {}) }, req });

  return res.json(isActive !== undefined ? { ...data, is_active: isActive } : data);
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
