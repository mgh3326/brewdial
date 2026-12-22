import { Hono } from 'hono'
import { mapFeedbackRow } from './feedback.js'
import { getDb, insertAgentRecipe, getRecipeAnyStatus, updateRecipe, setRecipeStatus, supersedeRecipe, insertAgentFeedback, updateFeedback, RecipeNotFoundError, getGlobalPreference, setGlobalPreference, updateBeanAttributes, resyncBeanIdentity, insertBeanPurchaseLink, insertXBloomBrews, upsertXBloomRecipeLink, listXBloomRecipeLinks, listXBloomBrews, getXBloomBrew, listPriorXBloomBrewMetrics, recipeExists, listRecipeChildren, setRecipeParent, listFeedbackByRecipe } from '@brewdial/db'
import { validateCreateRecipeInput, validateUpdateBeanAttributesInput, validateCreateBeanPurchaseLinkInput, validateUpdatePreferencesInput, validateUpdateRecipeControls, validateUpdateFeedbackInput, validateActualBrewParams, validateXBloomBrew, parseXBloomBrewRecord, hintXBloomBrewAnomaly, isRecipeCode } from '@brewdial/shared'
import type { XBloomBrew } from '@brewdial/shared'

export const agentRouter = new Hono()

// POST /agent/brews — accept only normalized records; raw cloud parsing belongs to the collector.
agentRouter.post('/brews', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'brews') || !Array.isArray((body as Record<string, unknown>).brews)) {
    return c.json({ error: 'body must contain only a brews array' }, 400)
  }
  const brews = (body as { brews: unknown[] }).brews
  if (brews.length < 1 || brews.length > 100) return c.json({ error: 'brews must contain 1 to 100 items' }, 400)
  const validated = brews.map(validateXBloomBrew)
  const errors = validated.flatMap((result, index) => result.ok ? [] : result.errors.map((error) => `brews[${index}].${error}`))
  if (errors.length) return c.json({ error: 'validation failed', details: errors }, 400)
  const result = await insertXBloomBrews(getDb(), validated.map((item) => item.ok ? item.value : null).filter((item) => item !== null))
  return c.json(result, 200)
})

// POST /agent/xbloom/brew-records — parse untrusted cloud records without retaining
// account/device fields. The request body is deliberately never included in logs.
agentRouter.post('/xbloom/brew-records', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'records') || !Array.isArray((body as Record<string, unknown>).records)) {
    return c.json({ error: 'body must contain only a records array' }, 400)
  }
  const records = (body as { records: unknown[] }).records
  if (records.length < 1 || records.length > 200) return c.json({ error: 'records must contain 1 to 200 items' }, 400)

  const brews: XBloomBrew[] = []
  const skipped: Array<{ index: number; reason: string }> = []
  records.forEach((record, index) => {
    try {
      const parsed = parseXBloomBrewRecord(record)
      if (parsed.ok) brews.push(parsed.value)
      else skipped.push({ index, reason: parsed.reason })
    } catch (error) {
      // Parser messages describe fields and validation rules, never raw values.
      skipped.push({ index, reason: error instanceof Error ? error.message : 'invalid_record' })
    }
  })
  const result = brews.length ? await insertXBloomBrews(getDb(), brews) : { inserted: [], duplicate: [] }
  return c.json({ ...result, skipped }, 200)
})

// GET /agent/brews — summaries only; the 1 Hz curve is available from the detail route.
agentRouter.get('/brews', async (c) => {
  const rawLimit = c.req.query('limit')
  const limit = rawLimit === undefined ? 20 : Number(rawLimit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return c.json({ error: 'limit must be an integer from 1 to 100' }, 400)
  const recipeCode = c.req.query('recipeCode')
  if (recipeCode && !isRecipeCode(recipeCode)) return c.json({ error: 'invalid recipeCode' }, 400)
  const xbloomRecipeId = c.req.query('xbloomRecipeId')
  if (xbloomRecipeId && !/^\d{1,32}$/.test(xbloomRecipeId)) return c.json({ error: 'invalid xbloomRecipeId' }, 400)
  const since = c.req.query('since')
  if (since && (!Number.isFinite(Date.parse(since)) || Number.isNaN(Date.parse(since)))) return c.json({ error: 'invalid since timestamp' }, 400)
  const rows = await listXBloomBrews(getDb(), { limit, recipeCode, xbloomRecipeId, since })
  return c.json(rows)
})

// GET /agent/brews/:id — full brew, live recipe link, and prior-run advisory hint.
agentRouter.get('/brews/:id', async (c) => {
  const brew = await getXBloomBrew(getDb(), c.req.param('id'))
  if (!brew) return c.json({ error: 'brew not found' }, 404)
  const baseline = await listPriorXBloomBrewMetrics(getDb(), brew)
  const { curve: _curve, recipeSnapshot: _snapshot, ...metricInput } = brew
  const anomalyHint = hintXBloomBrewAnomaly(metricInput, baseline)
  return c.json({ ...brew, linkedRecipe: brew.recipeCode ? { recipeCode: brew.recipeCode, title: brew.recipeTitle, currentVersion: brew.recipeVersion } : null, anomalyHint })
})

agentRouter.put('/xbloom-recipe-links/:xbloomRecipeId', async (c) => {
  const xbloomRecipeId = c.req.param('xbloomRecipeId')
  if (!/^\d{1,32}$/.test(xbloomRecipeId)) return c.json({ error: 'invalid xbloomRecipeId' }, 400)
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof (body as Record<string, unknown>).recipeCode !== 'string' || !isRecipeCode((body as { recipeCode: string }).recipeCode)) {
    return c.json({ error: 'recipeCode is required' }, 400)
  }
  const recipeCode = (body as { recipeCode: string }).recipeCode
  const db = getDb()
  if (!await recipeExists(db, recipeCode)) return c.json({ error: 'recipe not found' }, 404)
  await upsertXBloomRecipeLink(db, xbloomRecipeId, recipeCode)
  return c.json({ xbloomRecipeId, recipeCode })
})

agentRouter.get('/xbloom-recipe-links', async (c) => c.json(await listXBloomRecipeLinks(getDb())))

// POST /agent/recipes — agent creates a recipe
// Server hard-codes created_by='agent', owner_id=null, is_official=false, version=1, status='active'.
// Any owner_id / is_official / created_by values in the body are silently stripped.
agentRouter.post('/recipes', async (c) => {
  const body = await c.req.json().catch(() => null)
  const result = validateCreateRecipeInput(body)
  if (!result.ok) {
    return c.json({ error: 'validation failed', details: result.errors }, 400)
  }
  const input = result.value
  if (input.parentCode && !await recipeExists(getDb(), input.parentCode)) return c.json({ error: 'parent not found' }, 400)
  // Strip owner_id / is_official / created_by — server always controls these.
  const row = await insertAgentRecipe(getDb(), {
    method: input.method,
    title: input.title,
    beanId: input.beanId,
    beanSnapshot: input.beanSnapshot,
    params: input.params,
    steps: input.steps,
    intent: input.intent,
    notes: input.notes,
    adjustmentFromPrevious: input.adjustmentFromPrevious,
    dripperPortability: input.dripperPortability,
    parentCode: input.parentCode,
  })
  return c.json(row, 201)
})

agentRouter.get('/recipes', async (c) => {
  const query = new URL(c.req.url).searchParams
  if (query.size !== 1 || !query.has('parentCode') || !isRecipeCode(query.get('parentCode') ?? '')) return c.json({ error: 'parentCode is required' }, 400)
  return c.json(await listRecipeChildren(getDb(), query.get('parentCode')!))
})

agentRouter.put('/recipes/:code/parent', async (c) => {
  const code = c.req.param('code')
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'parentCode') || (body as Record<string, unknown>).parentCode !== null && (typeof (body as Record<string, unknown>).parentCode !== 'string' || !isRecipeCode((body as { parentCode: string }).parentCode))) return c.json({ error: 'body must contain only parentCode (COF-NNNN or null)' }, 400)
  try {
    const row = await setRecipeParent(getDb(), code, (body as { parentCode: string | null }).parentCode)
    return c.json(row)
  } catch (err: unknown) {
    const ecode = err instanceof Error ? (err as NodeJS.ErrnoException).code : undefined
    if (ecode === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    if (ecode === 'PARENT_NOT_FOUND') return c.json({ error: 'parent not found' }, 400)
    if (ecode === 'INVALID_PARENT') return c.json({ error: err instanceof Error ? err.message : 'invalid parent' }, 400)
    throw err
  }
})

// GET /agent/recipes/:code — returns a recipe of ANY status (test, superseded, active, etc.)
agentRouter.get('/recipes/:code', async (c) => {
  const db = getDb()
  const code = c.req.param('code')
  const row = await getRecipeAnyStatus(db, code)
  if (!row) return c.json({ error: 'not found' }, 404)
  return c.json(row)
})

// GET /agent/recipes/:code/feedback — feedback for any-status public recipes.
agentRouter.get('/recipes/:code/feedback', async (c) => {
  const db = getDb()
  const code = c.req.param('code')
  const recipe = await getRecipeAnyStatus(db, code)
  if (!recipe || recipe.owner_id !== null) return c.json({ error: 'recipe not found' }, 404)
  const rows = await listFeedbackByRecipe(db, code)
  return c.json(rows.map(mapFeedbackRow))
})

// PATCH /agent/recipes/:code — update editable fields; version is bumped by 1.
// params merge by top-level key (null removes a key). expectedVersion: stale → 409 and no write.
// dryRun: 200 with before/after/changed and no write.
agentRouter.patch('/recipes/:code', async (c) => {
  const db = getDb()
  const code = c.req.param('code')
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return c.json({ error: 'invalid body' }, 400)

  const controls = validateUpdateRecipeControls(body)
  if (!controls.ok) return c.json({ error: 'validation failed', details: controls.errors }, 400)

  // Strip guard-protected fields — server must never write these on update
  const { title, params, steps, notes, intent, beanSnapshot, adjustmentFromPrevious, dripperPortability } = body as Record<string, unknown>
  const patch = { title, params, steps, notes, intent, beanSnapshot, adjustmentFromPrevious, dripperPortability } as Parameters<typeof updateRecipe>[2]

  try {
    const result = await updateRecipe(db, code, patch, controls.value)
    if (result.kind === 'dryRun') {
      return c.json({ dryRun: true, before: result.before, after: result.after, changed: result.changed })
    }
    return c.json(result.row)
  } catch (err: unknown) {
    if (err instanceof Error && (err as NodeJS.ErrnoException & { code?: string }).code === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    if (err instanceof Error && 'code' in err && err.code === 'VERSION_CONFLICT' && 'currentVersion' in err) {
      return c.json({ error: 'version_conflict', currentVersion: err.currentVersion }, 409)
    }
    if (err instanceof Error && 'code' in err && err.code === 'INVALID_PARAMS') return c.json({ error: 'validation failed', details: [err.message] }, 400)
    throw err
  }
})

// PATCH /agent/recipes/:code/status — set recipe status
agentRouter.patch('/recipes/:code/status', async (c) => {
  const db = getDb()
  const code = c.req.param('code')
  const body = await c.req.json().catch(() => null)
  const status = (body as Record<string, unknown> | null)?.status
  if (typeof status !== 'string') return c.json({ error: 'status is required' }, 400)

  const VALID = new Set(['active', 'archived', 'superseded', 'test', 'reference'])
  if (!VALID.has(status)) return c.json({ error: 'invalid status', valid: ['active', 'archived', 'superseded', 'test', 'reference'] }, 400)

  try {
    const row = await setRecipeStatus(db, code, status)
    return c.json(row)
  } catch (err: unknown) {
    if (err instanceof Error && (err as NodeJS.ErrnoException & { code?: string }).code === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    if (err instanceof Error && (err as NodeJS.ErrnoException & { code?: string }).code === 'INVALID_STATUS') return c.json({ error: 'invalid status' }, 400)
    throw err
  }
})

// PATCH /agent/beans/:id — update a bean's structured attribute columns (ROB-654).
// Only normalized attribute columns are writable here; name/roaster/origin/process/
// roast_level/notes stay owned by recipe snapshots (find_or_create_bean). Inherits
// agentAuth via the /api/agent/* mount.
agentRouter.patch('/beans/:id', async (c) => {
  const db = getDb()
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  const result = validateUpdateBeanAttributesInput(body)
  if (!result.ok) {
    return c.json({ error: 'validation failed', details: result.errors }, 400)
  }

  try {
    const row = await updateBeanAttributes(db, id, result.value)
    return c.json(row)
  } catch (err: unknown) {
    const code = err instanceof Error ? (err as NodeJS.ErrnoException & { code?: string }).code : undefined
    if (code === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    // Merged-row range conflict (e.g. partial agtron patch) — clean 400, never a raw CHECK 500.
    if (code === 'INVALID_RANGE') return c.json({ error: 'validation failed', details: [err instanceof Error ? err.message : 'invalid range'] }, 400)
    throw err
  }
})

// POST /agent/beans/:id/resync — re-derive the bean's non-key identity fields
// (origin / process / roast_level / notes) from its newest PUBLIC recipe snapshot.
// find_or_create_bean only fires on recipe INSERT, so correcting an existing
// recipe's bean_snapshot otherwise leaves the shared bean row stale — and
// BeanCard/BeanDetail read beans.origin, not the snapshot. name/roaster are not
// resynced (they are the unique key; a rename is a merge, not a resync).
agentRouter.post('/beans/:id/resync', async (c) => {
  const db = getDb()
  const id = c.req.param('id')
  try {
    const result = await resyncBeanIdentity(db, id)
    return c.json(result)
  } catch (err: unknown) {
    const code = err instanceof Error ? (err as NodeJS.ErrnoException & { code?: string }).code : undefined
    if (code === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    throw err
  }
})

// POST /agent/beans/:id/purchase-links — register a vendor/product link for a bean.
agentRouter.post('/beans/:id/purchase-links', async (c) => {
  const db = getDb()
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  const result = validateCreateBeanPurchaseLinkInput(body)
  if (!result.ok) {
    return c.json({ error: 'validation failed', details: result.errors }, 400)
  }
  try {
    const row = await insertBeanPurchaseLink(db, { beanId: id, ...result.value })
    return c.json(row, 201)
  } catch (err: unknown) {
    const code = err instanceof Error ? (err as NodeJS.ErrnoException & { code?: string }).code : undefined
    if (code === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    throw err
  }
})

// POST /agent/feedback — agent submits feedback for a recipe
// source whitelist: {agent, mcp, coffee_profile, api}; default 'agent'.
const AGENT_FEEDBACK_SOURCES = new Set(['agent', 'mcp', 'coffee_profile', 'api'])

agentRouter.post('/feedback', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return c.json({ error: 'invalid body' }, 400)

  const b = body as Record<string, unknown>
  const recipeCode = b['recipeCode']
  if (typeof recipeCode !== 'string' || !recipeCode) {
    return c.json({ error: 'recipeCode is required' }, 400)
  }

  // Validate source if provided; default to 'agent'.
  const rawSource = b['source']
  if (rawSource !== undefined && !AGENT_FEEDBACK_SOURCES.has(rawSource as string)) {
    return c.json(
      { error: 'invalid source', valid: [...AGENT_FEEDBACK_SOURCES] },
      400,
    )
  }
  const source = (rawSource as string | undefined) ?? 'agent'

  const actualErrors: string[] = []
  const actual = validateActualBrewParams(b['actual'], actualErrors)
  if (actualErrors.length) return c.json({ error: 'validation failed', details: actualErrors }, 400)

  const db = getDb()
  try {
    const row = await insertAgentFeedback(db, {
      recipeCode,
      source,
      beanId: b['beanId'] as string | undefined,
      ratings: b['ratings'],
      actual,
      comment: b['comment'] as string | undefined,
      rawComment: b['rawComment'] as string | undefined,
      quickTags: b['quickTags'] as string[] | undefined,
      desiredDirection: b['desiredDirection'] as string[] | undefined,
      nextHint: b['nextHint'] as string[] | undefined,
    })
    return c.json(row, 201)
  } catch (err: unknown) {
    if (err instanceof RecipeNotFoundError) return c.json({ error: 'recipe not found' }, 404)
    throw err
  }
})

agentRouter.patch('/feedback/:id', async (c) => {
  const body = await c.req.json().catch(() => null)
  const validation = validateUpdateFeedbackInput({ ...(body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}), id: c.req.param('id') })
  if (!validation.ok) return c.json({ error: 'validation failed', details: validation.errors }, 400)
  const { id, expectedUpdatedAt, dryRun, ...patch } = validation.value
  try {
    const result = await updateFeedback(getDb(), id, patch, { expectedUpdatedAt, dryRun })
    if (result.kind === 'dryRun') return c.json({ dryRun: true, before: result.before, after: result.after, changed: result.changed })
    return c.json(result.row)
  } catch (err: unknown) {
    const code = err instanceof Error ? (err as Error & { code?: string }).code : undefined
    if (code === 'NOT_FOUND') return c.json({ error: 'not found' }, 404)
    if (code === 'VERSION_CONFLICT' && 'currentUpdatedAt' in (err as object)) return c.json({ error: 'version_conflict', currentUpdatedAt: (err as Error & { currentUpdatedAt: string }).currentUpdatedAt }, 409)
    throw err
  }
})

// GET /agent/preferences/global — returns the singleton 'global' preferences row.
agentRouter.get('/preferences/global', async (c) => {
  const db = getDb()
  const row = await getGlobalPreference(db)
  return c.json(row ?? null)
})

// POST /agent/preferences/global — replace the singleton taste tags.
// agentAuth is applied by the /agent/* mount in app.ts, so this is the only
// supported write path for global preferences.
agentRouter.post('/preferences/global', async (c) => {
  const body = await c.req.json().catch(() => null)
  const result = validateUpdatePreferencesInput(body)
  if (!result.ok) return c.json({ error: 'validation failed', details: result.errors }, 400)
  const row = await setGlobalPreference(getDb(), result.value)
  return c.json(row)
})

// POST /agent/recipes/supersede — link old → new in a supersede relationship
agentRouter.post('/recipes/supersede', async (c) => {
  const db = getDb()
  const body = await c.req.json().catch(() => null)
  const oldCode = (body as Record<string, unknown> | null)?.oldCode
  const newCode = (body as Record<string, unknown> | null)?.newCode
  if (typeof oldCode !== 'string' || typeof newCode !== 'string') {
    return c.json({ error: 'oldCode and newCode are required' }, 400)
  }

  // Self-supersede guard: a recipe cannot supersede itself.
  if (oldCode === newCode) {
    return c.json({ error: 'cannot supersede a recipe with itself' }, 400)
  }

  try {
    const result = await supersedeRecipe(db, oldCode, newCode)
    return c.json(result)
  } catch (err: unknown) {
    if (err instanceof Error && (err as NodeJS.ErrnoException & { code?: string }).code === 'NOT_FOUND') return c.json({ error: 'not found', detail: err.message }, 404)
    throw err
  }
})
