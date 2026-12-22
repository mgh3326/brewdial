import { Hono } from 'hono'
import { getDb, listFeedbackByRecipe, getRecipeByCode } from '@brewdial/db'

export const feedback = new Hono()

export function mapFeedbackRow(row: Awaited<ReturnType<typeof listFeedbackByRecipe>>[number]) {
  return {
    ...row,
    recipeVersion: row.recipe_version,
    recipeSnapshot: row.recipe_snapshot,
    onCurrentVersion: row.recipe_version != null && row.recipe_version === row.recipe_current_version,
  }
}

// GET /recipes/:code/feedback
feedback.get('/:code/feedback', async (c) => {
  const db = getDb()
  const code = c.req.param('code')
  const appUserId = c.get('appUserId') as string | undefined
  // Visibility gate (ROB-642 C2): private recipes only resolve for their owner.
  const recipe = await getRecipeByCode(db, code, appUserId)
  if (!recipe) return c.json({ error: 'recipe not found' }, 404)
  const rows = await listFeedbackByRecipe(db, code)
  return c.json(rows.map(mapFeedbackRow))
})
