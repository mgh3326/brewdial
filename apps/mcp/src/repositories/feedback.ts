import type { CreateFeedbackInput, FeedbackDoc, RecipeCode, UpdateFeedbackInput } from '@brewdial/shared';
import type { ApiConfig } from '../config.js';
import { getJson, postJson, patchJson } from '../api.js';
import { rowToFeedback, type FeedbackRow } from '../mappers.js';
import { getRecipeByCode } from './recipes.js';

export class NotFoundError extends Error {}

export async function createFeedback(
  config: ApiConfig,
  input: CreateFeedbackInput,
  fetchImpl: typeof fetch = fetch
): Promise<FeedbackDoc> {
  // Agent feedback: POST /api/agent/feedback with camelCase body.
  // The endpoint verifies recipe existence and returns the inserted row.
  const body: Record<string, unknown> = {
    recipeCode: input.recipeCode,
    source: input.source ?? 'agent',
  };
  if (input.ratings !== undefined) body.ratings = input.ratings;
  if (input.actual !== undefined) body.actual = input.actual;
  if (input.comment !== undefined) body.comment = input.comment;
  if (input.rawComment !== undefined) body.rawComment = input.rawComment;
  if (input.quickTags !== undefined) body.quickTags = input.quickTags;
  if (input.desiredDirection !== undefined) body.desiredDirection = input.desiredDirection;
  if (input.nextHint !== undefined) body.nextHint = input.nextHint;

  const row = await postJson<FeedbackRow>(config, '/api/agent/feedback', body, fetchImpl);
  return rowToFeedback(row);
}

export async function editFeedback(config: ApiConfig, input: UpdateFeedbackInput, fetchImpl: typeof fetch = fetch) {
  const { id, ...body } = input;
  const result = await patchJson<Record<string, unknown>>(config, `/api/agent/feedback/${encodeURIComponent(id)}`, body, fetchImpl);
  if (result['dryRun'] === true) return result;
  return rowToFeedback(result as unknown as FeedbackRow);
}

export async function listFeedbackForRecipe(
  config: ApiConfig,
  recipeCode: RecipeCode,
  fetchImpl: typeof fetch = fetch
): Promise<FeedbackDoc[]> {
  // GET /api/agent/recipes/:code/feedback — any-status public recipe read.
  const rows = await getJson<FeedbackRow[]>(
    config,
    `/api/agent/recipes/${encodeURIComponent(recipeCode)}/feedback`,
    '',
    fetchImpl
  );
  return (Array.isArray(rows) ? rows : []).map(rowToFeedback);
}

// Re-export for context.ts (used to validate recipe before feedback).
export { getRecipeByCode };
