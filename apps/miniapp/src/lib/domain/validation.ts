// GENERATED from packages/shared/src/validation.ts by scripts/sync-miniapp-domain.mjs.
// Do not edit: change packages/shared and run `pnpm domain:sync`.
import type { CreateFeedbackInput, CreateRecipeInput, UpdateFeedbackInput } from './api-types.js';
import { isRecipeCode } from './schemas.js';
import type {
  ActualBrewParams,
  BeanAttributes,
  BeanAttrsSource,
  BeanFlavorCategory,
  BrewMethod,
  Confidence,
  DripperClass,
  DripperPortability,
  DripperTarget,
  FeedbackRatings,
  FeedbackSource,
  GrindShift,
  GrindSource,
  GrindSpec,
  GrindTarget,
  PerGrinderGrind,
  PourShift,
  QuickFeedbackTag,
  RecipeParams,
  RecipeParamsPatch,
  RecipeStep
} from './types.js';
import { BEAN_ATTRS_SOURCES, BEAN_FLAVOR_CATEGORIES, QUICK_FEEDBACK_TAGS, TASTE_TAGS } from './types.js';

export type ValidationResult<T> =
  | { ok: true; value: T; warnings: string[] }
  | { ok: false; errors: string[] };

const POUR_OVER_METHODS: ReadonlySet<BrewMethod> = new Set(['v60', 'kalita', 'aeropress']);

const BREW_METHODS: readonly BrewMethod[] = [
  'v60',
  'espresso',
  'aeropress',
  'kalita',
  'other'
];

const FEEDBACK_SOURCES = ['web', 'coffee_profile', 'api', 'agent', 'mcp'] as const;
const CREATED_BY_VALUES = ['agent', 'manual'] as const;

const RECIPE_PARAM_NUMBER_KEYS = ['doseG', 'waterG', 'tempC', 'targetTimeSec'] as const;
const RECIPE_PARAM_STRING_KEYS = ['ratio', 'grinder', 'brewer'] as const;
// Update path only: a null for one of these keys removes it from the stored params.
const RECIPE_PARAM_NULLABLE_KEYS = new Set<string>([...RECIPE_PARAM_NUMBER_KEYS, ...RECIPE_PARAM_STRING_KEYS, 'grind', 'bypass', 'components']);

const SENSORY_RATING_KEYS = [
  'burnt',
  'bitter',
  'sour',
  'sweetness',
  'body',
  'astringency',
  'clarity'
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function pickString(
  source: Record<string, unknown>,
  key: string,
  errors: string[],
  path: string,
  opts?: { trim?: boolean }
): string | undefined {
  const v = source[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') {
    errors.push(`${path}.${key} must be a string`);
    return undefined;
  }
  // #602/N8: recipe notes are a free-text payload (the xBloom machine tag rides
  // in them), so their whitespace is data and is preserved; every other field
  // keeps the historical trim.
  return opts?.trim === false ? v : v.trim();
}

function validateBeanSnapshot(
  raw: unknown,
  errors: string[]
): CreateRecipeInput['beanSnapshot'] | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    errors.push('beanSnapshot must be an object');
    return undefined;
  }
  const out: NonNullable<CreateRecipeInput['beanSnapshot']> = {};
  const name = pickString(raw, 'name', errors, 'beanSnapshot');
  const roaster = pickString(raw, 'roaster', errors, 'beanSnapshot');
  const roastDate = pickString(raw, 'roastDate', errors, 'beanSnapshot');
  const roastLevel = pickString(raw, 'roastLevel', errors, 'beanSnapshot');
  const origin = pickString(raw, 'origin', errors, 'beanSnapshot');
  const process = pickString(raw, 'process', errors, 'beanSnapshot');
  const notes = pickString(raw, 'notes', errors, 'beanSnapshot');
  if (name !== undefined) out.name = name;
  if (roaster !== undefined) out.roaster = roaster;
  if (roastDate !== undefined) out.roastDate = roastDate;
  if (roastLevel !== undefined) out.roastLevel = roastLevel;
  if (origin !== undefined) out.origin = origin;
  if (process !== undefined) out.process = process;
  if (notes !== undefined) out.notes = notes;
  return out;
}

function validateRecipeParams(
  raw: unknown,
  errors: string[],
  mirrorDrawdown = true
): RecipeParams | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    errors.push('params must be an object');
    return undefined;
  }
  const out: RecipeParams = {};
  for (const key of RECIPE_PARAM_NUMBER_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || Number.isNaN(v)) {
      errors.push(`params.${key} must be a number`);
      continue;
    }
    out[key] = v;
  }
  for (const key of RECIPE_PARAM_STRING_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (typeof v !== 'string') {
      errors.push(`params.${key} must be a string`);
      continue;
    }
    out[key] = v;
  }
  if (raw.bypass !== undefined) {
    if (!isPlainObject(raw.bypass)) {
      errors.push('params.bypass must be an object');
    } else {
      const bypass: NonNullable<RecipeParams['bypass']> = { waterG: 0 };
      if (typeof raw.bypass.waterG !== 'number' || !Number.isFinite(raw.bypass.waterG) || raw.bypass.waterG < 5 || raw.bypass.waterG > 100) {
        errors.push('params.bypass.waterG must be a finite number in 5-100 ml; BrewDial rejects out-of-range values, while the xBloom machine itself clamps values above 100 ml to 100 ml');
      } else bypass.waterG = raw.bypass.waterG;
      if (raw.bypass.tempC !== undefined) {
        if (typeof raw.bypass.tempC !== 'number' || !Number.isFinite(raw.bypass.tempC) || raw.bypass.tempC < 0 || raw.bypass.tempC > 100) {
          errors.push('params.bypass.tempC must be between 0 and 100');
        } else bypass.tempC = raw.bypass.tempC;
      }
      if (bypass.waterG >= 5 && bypass.waterG <= 100) out.bypass = bypass;
    }
  }
  if (raw.components !== undefined) {
    if (!Array.isArray(raw.components) || raw.components.length < 1 || raw.components.length > 4) {
      errors.push('params.components must contain 1 to 4 items');
    } else {
      const components: NonNullable<RecipeParams['components']> = [];
      raw.components.forEach((item: unknown, index: number) => {
        if (!isPlainObject(item)) { errors.push(`params.components[${index}] must be an object`); return; }
        const name = typeof item.name === 'string' ? item.name.trim() : '';
        if (name.length < 1 || name.length > 80) errors.push(`params.components[${index}].name must be 1 to 80 characters`);
        let beanId: string | undefined;
        if (item.beanId !== undefined) {
          if (typeof item.beanId !== 'string' || !item.beanId.trim()) errors.push(`params.components[${index}].beanId must be a non-empty string`);
          else beanId = item.beanId;
        }
        if (typeof item.grams !== 'number' || !Number.isFinite(item.grams) || item.grams <= 0) errors.push(`params.components[${index}].grams must be a positive number`);
        if (name.length >= 1 && name.length <= 80 && typeof item.grams === 'number' && Number.isFinite(item.grams) && item.grams > 0) {
          components.push({ name, ...(beanId !== undefined ? { beanId } : {}), grams: item.grams });
        }
      });
      if (components.length === raw.components.length) out.components = components;
    }
  }
  // ROB-611: grind is string (legacy free text) | GrindSpec (structured).
  const g = raw.grind;
  if (g !== undefined) {
    if (typeof g === 'string') {
      out.grind = g; // legacy, preserved verbatim
    } else if (isPlainObject(g)) {
      const spec = validateGrindSpec(g, errors);
      if (spec) {
        out.grind = spec;
        // Mirror the cross-grinder invariant into the canonical drawdown field so
        // dedup (ROB-610) stays field-correct with no future params rewrite.
        if (mirrorDrawdown && spec.target.targetDrawdownSec !== undefined && out.targetTimeSec === undefined) {
          out.targetTimeSec = spec.target.targetDrawdownSec;
        }
      }
    } else {
      errors.push('params.grind must be a string or a GrindSpec object');
    }
  }
  return out;
}

// Update path (partial PATCH): null on a known param key means "remove this key" on merge.
// The nulls are split off before the strict create validator runs, so create still rejects them.
function validateRecipeParamsPatch(
  raw: unknown,
  errors: string[]
): RecipeParamsPatch | undefined {
  if (!isPlainObject(raw)) return validateRecipeParams(raw, errors, false);
  const present: Record<string, unknown> = {};
  const removals: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (value === null && RECIPE_PARAM_NULLABLE_KEYS.has(key)) removals.push(key);
    else present[key] = value;
  }
  const out: RecipeParamsPatch = { ...validateRecipeParams(present, errors, false) };
  for (const key of removals) Object.assign(out, { [key]: null });
  return out;
}

function validateGrindSpec(
  raw: Record<string, unknown>,
  errors: string[]
): GrindSpec | undefined {
  const target = raw.target;
  if (!isPlainObject(target)) {
    errors.push('params.grind.target must be an object');
    return undefined;
  }
  const t: GrindTarget = {};
  if (target.microns !== undefined) {
    if (typeof target.microns !== 'number' || Number.isNaN(target.microns)) {
      errors.push('params.grind.target.microns must be a number');
    } else {
      t.microns = target.microns;
    }
  }
  if (target.brewMethodPosition !== undefined) {
    if (typeof target.brewMethodPosition !== 'string') {
      errors.push('params.grind.target.brewMethodPosition must be a string');
    } else {
      t.brewMethodPosition = target.brewMethodPosition;
    }
  }
  if (target.targetDrawdownSec !== undefined) {
    if (typeof target.targetDrawdownSec !== 'number' || !Number.isFinite(target.targetDrawdownSec)) {
      errors.push('params.grind.target.targetDrawdownSec must be a finite number');
    } else {
      t.targetDrawdownSec = target.targetDrawdownSec;
    }
  }
  // 611 trust order: absolute microns are unreliable; require a robust anchor.
  if (t.brewMethodPosition === undefined && t.targetDrawdownSec === undefined) {
    errors.push('params.grind.target must include brewMethodPosition or targetDrawdownSec');
    return undefined;
  }
  const spec: GrindSpec = { target: t };
  if (raw.perGrinder !== undefined) {
    if (!Array.isArray(raw.perGrinder)) {
      errors.push('params.grind.perGrinder must be an array');
    } else if (raw.perGrinder.length > 10) {
      errors.push('params.grind.perGrinder must have at most 10 entries');
    } else {
      const pg: PerGrinderGrind[] = [];
      raw.perGrinder.forEach((item, i) => {
        if (!isPlainObject(item)) {
          errors.push(`params.grind.perGrinder[${i}] must be an object`);
          return;
        }
        if (typeof item.grinder !== 'string' || item.grinder.trim().length === 0) {
          errors.push(`params.grind.perGrinder[${i}].grinder must be a non-empty string`);
          return;
        }
        if (typeof item.clicks !== 'number' && typeof item.clicks !== 'string') {
          errors.push(`params.grind.perGrinder[${i}].clicks must be a number or string`);
          return;
        }
        if (item.source !== 'measured' && item.source !== 'dial-in-start') {
          errors.push(`params.grind.perGrinder[${i}].source must be 'measured' or 'dial-in-start'`);
          return;
        }
        const entry: PerGrinderGrind = {
          grinder: item.grinder,
          clicks: item.clicks,
          source: item.source as GrindSource
        };
        if (typeof item.grinderId === 'string') entry.grinderId = item.grinderId;
        if (typeof item.stepless === 'boolean') entry.stepless = item.stepless;
        if (entry.stepless && typeof item.clicks !== 'string') {
          errors.push(`params.grind.perGrinder[${i}].clicks must be a string for a stepless grinder`);
        }
        pg.push(entry);
      });
      if (pg.length > 0) spec.perGrinder = pg;
    }
  }
  if (raw.legacyText !== undefined) {
    if (typeof raw.legacyText !== 'string') {
      errors.push('params.grind.legacyText must be a string');
    } else {
      spec.legacyText = raw.legacyText;
    }
  }
  return spec;
}

const DRIPPER_CLASSES = ['bed_restricted', 'dripper_restricted', 'hybrid', 'immersion'] as const;
const SIZE_MATCHES = ['ok', 'undersized', 'oversized'] as const;
const BED_DEPTH_SHIFTS = ['shallower', 'deeper', 'similar'] as const;
const GRIND_SHIFTS = ['coarser', 'finer', 'none'] as const;
const POUR_SHIFTS = ['gentler', 'more_agitation', 'fewer_pours', 'more_pours', 'none'] as const;
const CONFIDENCES = ['high', 'medium', 'low'] as const;

// ROB-612: validate the dripper-portability layer (anchors + class + size match +
// adjustment directions). Whitelist-copy; lives outside params.
function validateDripperPortability(
  raw: Record<string, unknown>,
  errors: string[]
): DripperPortability | undefined {
  const origin = raw.origin;
  if (!isPlainObject(origin) || typeof origin.dripper !== 'string' || origin.dripper.trim() === '') {
    errors.push('dripperPortability.origin.dripper is required');
    return undefined;
  }
  const out: DripperPortability = { origin: { dripper: origin.dripper }, anchors: {} };
  if (typeof origin.dripperId === 'string') out.origin.dripperId = origin.dripperId;
  if (typeof origin.sizeModel === 'string') out.origin.sizeModel = origin.sizeModel;

  const anchors = raw.anchors;
  if (anchors !== undefined) {
    if (!isPlainObject(anchors)) {
      errors.push('dripperPortability.anchors must be an object');
    } else {
      if (typeof anchors.ratio === 'string') out.anchors.ratio = anchors.ratio;
      if (typeof anchors.tempC === 'number') out.anchors.tempC = anchors.tempC;
      if (typeof anchors.targetDrawdownSec === 'number') {
        out.anchors.targetDrawdownSec = anchors.targetDrawdownSec;
      }
    }
  }

  if (raw.classNote !== undefined) {
    if (typeof raw.classNote !== 'string') errors.push('dripperPortability.classNote must be a string');
    else out.classNote = raw.classNote;
  }

  if (raw.targets !== undefined) {
    if (!Array.isArray(raw.targets)) {
      errors.push('dripperPortability.targets must be an array');
    } else if (raw.targets.length > 30) {
      errors.push('dripperPortability.targets must have at most 30 entries');
    } else {
      const targets: DripperTarget[] = [];
      raw.targets.forEach((t, i) => {
        const p = `dripperPortability.targets[${i}]`;
        if (!isPlainObject(t)) {
          errors.push(`${p} must be an object`);
          return;
        }
        if (typeof t.dripper !== 'string' || t.dripper.trim() === '') {
          errors.push(`${p}.dripper must be a non-empty string`);
          return;
        }
        if (!(DRIPPER_CLASSES as readonly string[]).includes(t.class as string)) {
          errors.push(`${p}.class must be one of ${DRIPPER_CLASSES.join(', ')}`);
          return;
        }
        if (!(SIZE_MATCHES as readonly string[]).includes(t.sizeMatch as string)) {
          errors.push(`${p}.sizeMatch must be one of ${SIZE_MATCHES.join(', ')}`);
          return;
        }
        if (!(GRIND_SHIFTS as readonly string[]).includes(t.grindShift as string)) {
          errors.push(`${p}.grindShift must be one of ${GRIND_SHIFTS.join(', ')}`);
          return;
        }
        if (!(POUR_SHIFTS as readonly string[]).includes(t.pourShift as string)) {
          errors.push(`${p}.pourShift must be one of ${POUR_SHIFTS.join(', ')}`);
          return;
        }
        if (!(CONFIDENCES as readonly string[]).includes(t.confidence as string)) {
          errors.push(`${p}.confidence must be one of ${CONFIDENCES.join(', ')}`);
          return;
        }
        const entry: DripperTarget = {
          dripper: t.dripper,
          class: t.class as DripperClass,
          sizeMatch: t.sizeMatch as DripperTarget['sizeMatch'],
          grindShift: t.grindShift as GrindShift,
          pourShift: t.pourShift as PourShift,
          confidence: t.confidence as Confidence
        };
        if (typeof t.dripperId === 'string') entry.dripperId = t.dripperId;
        if ((BED_DEPTH_SHIFTS as readonly string[]).includes(t.bedDepthShift as string)) {
          entry.bedDepthShift = t.bedDepthShift as DripperTarget['bedDepthShift'];
        }
        if (typeof t.bedOverflow === 'boolean') entry.bedOverflow = t.bedOverflow;
        if (t.warn !== undefined) {
          if (typeof t.warn !== 'string') errors.push(`${p}.warn must be a string`);
          else if (t.warn.length > 280) errors.push(`${p}.warn must be at most 280 characters`);
          else entry.warn = t.warn;
        }
        if (typeof t.note === 'string') entry.note = t.note;
        targets.push(entry);
      });
      if (targets.length > 0) out.targets = targets;
    }
  }

  return out;
}

function validateRecipeSteps(
  raw: unknown,
  errors: string[]
): RecipeStep[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    errors.push('steps must be an array');
    return undefined;
  }
  const out: RecipeStep[] = [];
  raw.forEach((step, i) => {
    if (!isPlainObject(step)) {
      errors.push(`steps[${i}] must be an object`);
      return;
    }
    const note = step.note;
    if (typeof note !== 'string' || note.trim().length === 0) {
      errors.push(`steps[${i}].note must be a non-empty string`);
      return;
    }
    const built: RecipeStep = { note };
    if (step.atSec !== undefined) {
      if (typeof step.atSec !== 'number' || !Number.isFinite(step.atSec)) {
        errors.push(`steps[${i}].atSec must be a finite number`);
      } else {
        built.atSec = step.atSec;
      }
    }
    if (step.waterG !== undefined) {
      if (typeof step.waterG !== 'number' || !Number.isFinite(step.waterG)) {
        errors.push(`steps[${i}].waterG must be a finite number`);
      } else {
        built.waterG = step.waterG;
      }
    }
    if (step.endSec !== undefined) {
      if (
        typeof step.endSec !== 'number' ||
        !Number.isFinite(step.endSec) ||
        step.endSec < 0
      ) {
        errors.push(`steps[${i}].endSec must be a non-negative finite number`);
      } else if (typeof step.atSec === 'number' && step.endSec <= step.atSec) {
        errors.push(`steps[${i}].endSec must be greater than atSec`);
      } else {
        built.endSec = step.endSec;
      }
    }
    if (step.pourRateGPerSec !== undefined) {
      if (
        typeof step.pourRateGPerSec !== 'number' ||
        !Number.isFinite(step.pourRateGPerSec) ||
        step.pourRateGPerSec <= 0
      ) {
        errors.push(`steps[${i}].pourRateGPerSec must be a positive finite number`);
      } else {
        built.pourRateGPerSec = step.pourRateGPerSec;
      }
    }
    if (step.pattern !== undefined) {
      if (step.pattern !== 'center' && step.pattern !== 'spiral' && step.pattern !== 'ring') errors.push(`steps[${i}].pattern must be one of center|spiral|ring`);
      else built.pattern = step.pattern;
    }
    if (step.rpm !== undefined) {
      if (!isInt(step.rpm) || !(step.rpm === 0 || (step.rpm >= 60 && step.rpm <= 120 && step.rpm % 10 === 0))) errors.push(`steps[${i}].rpm must be 0 or a multiple of 10 in 60-120`);
      else built.rpm = step.rpm;
    }
    for (const key of ['vibrationBefore', 'vibrationAfter'] as const) {
      if (step[key] !== undefined) {
        if (typeof step[key] !== 'boolean') errors.push(`steps[${i}].${key} must be a boolean`);
        else built[key] = step[key];
      }
    }
    if (step.pauseSec !== undefined) {
      if (!isInt(step.pauseSec) || step.pauseSec < 0 || step.pauseSec > 127) errors.push(`steps[${i}].pauseSec must be an integer in 0-127 (xBloom machine limit)`);
      else built.pauseSec = step.pauseSec;
    }
    if (step.tempC !== undefined) {
      if (typeof step.tempC !== 'number' || !Number.isFinite(step.tempC) || step.tempC < 40 || step.tempC > 95) errors.push(`steps[${i}].tempC must be between 40 and 95`);
      else built.tempC = step.tempC;
    }
    out.push(built);
  });
  for (let i = 0; i < out.length - 1; i += 1) {
    const step = out[i];
    const next = out[i + 1];
    if (step.pauseSec !== undefined && step.endSec !== undefined && next.atSec !== undefined && Math.abs(next.atSec - step.endSec - step.pauseSec) > 1e-9) {
      errors.push(`steps[${i}].pauseSec must equal steps[${i + 1}].atSec - steps[${i}].endSec`);
    }
  }
  return out;
}

function validateFirstPourTempC(
  params: RecipeParams | RecipeParamsPatch | undefined,
  steps: RecipeStep[] | undefined,
  errors: string[]
): void {
  const paramsTempC = params?.tempC;
  const firstStepTempC = steps?.[0]?.tempC;
  if (paramsTempC !== undefined && paramsTempC !== null && firstStepTempC !== undefined && paramsTempC !== firstStepTempC) {
    errors.push('params.tempC must match steps[0].tempC when both are provided');
  }
}

// ROB-608: cross-field arithmetic + range checks. Clear contradictions go to
// `errors` (reject); convention deviations to `warnings` (soft). `method:'other'`
// (instant sticks etc.) is exempt; espresso skips the pour-over water schedule.
function validateRecipeCrossFields(
  value: CreateRecipeInput,
  errors: string[],
  warnings: string[]
): void {
  const { method } = value;
  const rpmWarning = xBloomRpmWarning(value.steps);
  if (rpmWarning) warnings.push(rpmWarning);
  if (method === 'other') return;

  const params = value.params ?? {};
  const steps = value.steps ?? [];
  const { doseG, waterG, tempC, ratio, targetTimeSec } = params;
  const isPourOver = POUR_OVER_METHODS.has(method);

  if (doseG !== undefined && doseG <= 0) errors.push('params.doseG must be greater than 0');
  if (waterG !== undefined && waterG <= 0) errors.push('params.waterG must be greater than 0');
  if (tempC !== undefined) {
    if (tempC <= 0 || tempC > 100) errors.push('params.tempC must be between 0 and 100');
    else if (tempC < 80) warnings.push(`params.tempC ${tempC}°C is unusually low for hot brewing`);
  }
  if (targetTimeSec !== undefined && targetTimeSec <= 0) {
    errors.push('params.targetTimeSec must be greater than 0');
  }

  if (ratio !== undefined && doseG && waterG) {
    const m = /^\s*1\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(ratio);
    if (m) {
      const declared = Number(m[1]);
      const actual = waterG / doseG;
      if (Number.isFinite(declared) && Math.abs(declared - actual) > 0.3) {
        warnings.push(`ratio ${ratio} disagrees with waterG/doseG (≈1:${actual.toFixed(1)})`);
      }
    }
  }

  const timed = steps
    .filter((s): s is RecipeStep & { atSec: number } => typeof s.atSec === 'number')
    .slice()
    .sort((a, b) => a.atSec - b.atSec);

  for (let i = 1; i < timed.length; i += 1) {
    const prev = timed[i - 1];
    const cur = timed[i];
    if (typeof prev.endSec === 'number' && cur.atSec < prev.endSec) {
      errors.push(
        `steps overlap: a step starts at ${cur.atSec}s before the previous step ends (${prev.endSec}s)`
      );
    }
  }
  if (timed.some((s) => s.endSec === undefined)) {
    warnings.push('a timed step has no endSec; pour timing cannot be fully verified');
  }

  if (isPourOver) {
    const weighted = timed.filter(
      (s): s is RecipeStep & { atSec: number; waterG: number } => typeof s.waterG === 'number'
    );
    for (let i = 1; i < weighted.length; i += 1) {
      if (weighted[i].waterG < weighted[i - 1].waterG) {
        errors.push(
          `cumulative step waterG decreases (${weighted[i - 1].waterG}g → ${weighted[i].waterG}g)`
        );
      }
    }
    if (waterG !== undefined) {
      for (const s of weighted) {
        if (s.waterG > waterG) {
          errors.push(`a step waterG (${s.waterG}g) exceeds total params.waterG (${waterG}g)`);
        }
      }
      const finalG = weighted.at(-1)?.waterG;
      if (finalG !== undefined && Math.abs(finalG - waterG) > 1) {
        warnings.push(`final step waterG (${finalG}g) does not reach params.waterG (${waterG}g)`);
      }
    }
  }

  if (targetTimeSec !== undefined && timed.length > 0) {
    const lastEnd = Math.max(
      ...timed.map((s) => (typeof s.endSec === 'number' ? s.endSec : s.atSec))
    );
    if (targetTimeSec < lastEnd) {
      errors.push(
        `params.targetTimeSec (${targetTimeSec}s) is before the last pour ends (${lastEnd}s)`
      );
    } else if (targetTimeSec - lastEnd > 75) {
      warnings.push(
        `unrealistic drawdown: targetTimeSec (${targetTimeSec}s) is ${targetTimeSec - lastEnd}s after the last pour ends`
      );
    }
    if (isPourOver && (targetTimeSec < 60 || targetTimeSec > 600)) {
      warnings.push(`params.targetTimeSec (${targetTimeSec}s) is outside the typical 60–600s range`);
    }
  }
}

function xBloomRpmWarning(steps: RecipeStep[] | undefined): string | undefined {
  const rpms = new Set(
    (steps ?? [])
      .map((step) => step.rpm)
      .filter((rpm): rpm is number => typeof rpm === 'number' && rpm !== 0)
  );
  return rpms.size > 1 ? 'xBloom 기기는 첫 붓기의 rpm을 전체 추출에 적용합니다.' : undefined;
}

export function validateCreateRecipeInput(
  input: unknown
): ValidationResult<CreateRecipeInput> {
  const errors: string[] = [];
  if (!isPlainObject(input)) {
    return { ok: false, errors: ['input must be an object'] };
  }

  const method = input.method;
  if (typeof method !== 'string' || !BREW_METHODS.includes(method as BrewMethod)) {
    errors.push(`method must be one of ${BREW_METHODS.join(', ')}`);
  }

  if (!isNonEmptyString(input.title)) {
    errors.push('title is required and must be a non-empty string');
  }

  const beanId = pickString(input, 'beanId', errors, 'input');
  const beanSnapshot = validateBeanSnapshot(input.beanSnapshot, errors);
  const params = validateRecipeParams(input.params, errors);
  let parentCode: `COF-${string}` | undefined;
  if (input.parentCode !== undefined) {
    if (typeof input.parentCode !== 'string' || !isRecipeCode(input.parentCode)) errors.push('parentCode must be a recipe code (COF-NNNN)');
    else parentCode = input.parentCode;
  }
  const steps = validateRecipeSteps(input.steps, errors);
  validateFirstPourTempC(params, steps, errors);

  let dripperPortability: DripperPortability | undefined;
  if (input.dripperPortability !== undefined) {
    if (!isPlainObject(input.dripperPortability)) {
      errors.push('dripperPortability must be an object');
    } else {
      dripperPortability = validateDripperPortability(input.dripperPortability, errors);
    }
  }

  let intent: string[] | undefined;
  if (input.intent !== undefined) {
    if (!isStringArray(input.intent)) errors.push('intent must be a string array');
    else intent = input.intent;
  }

  const notes = pickString(input, 'notes', errors, 'input', { trim: false });

  const adjustmentFromPrevious = pickString(
    input,
    'adjustmentFromPrevious',
    errors,
    'input'
  );

  let createdBy: 'agent' | 'manual' | undefined;
  if (input.createdBy !== undefined) {
    if (
      typeof input.createdBy !== 'string' ||
      !CREATED_BY_VALUES.includes(input.createdBy as 'agent' | 'manual')
    ) {
      errors.push(`createdBy must be one of ${CREATED_BY_VALUES.join(', ')}`);
    } else {
      createdBy = input.createdBy as 'agent' | 'manual';
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  const value: CreateRecipeInput = {
    method: method as BrewMethod,
    title: (input.title as string).trim()
  };
  if (beanId !== undefined) value.beanId = beanId;
  if (beanSnapshot !== undefined) value.beanSnapshot = beanSnapshot;
  if (params !== undefined) value.params = params;
  if (steps !== undefined) value.steps = steps;
  if (intent !== undefined) value.intent = intent;
  if (notes !== undefined) value.notes = notes;
  if (adjustmentFromPrevious !== undefined) value.adjustmentFromPrevious = adjustmentFromPrevious;
  if (createdBy !== undefined) value.createdBy = createdBy;
  if (dripperPortability !== undefined) value.dripperPortability = dripperPortability;
  if (parentCode !== undefined) value.parentCode = parentCode;

  const warnings: string[] = [];
  validateRecipeCrossFields(value, errors, warnings);
  if (params?.components && params.doseG !== undefined) {
    const grams = params.components.reduce((sum, component) => sum + component.grams, 0);
    if (Math.abs(grams - params.doseG) - 0.05 > Number.EPSILON * Math.max(1, grams, params.doseG)) errors.push(`params.components grams sum (${grams} g) must match params.doseG (${params.doseG} g) within 0.05 g`);
  }
  if (errors.length > 0) return { ok: false, errors };

  return { ok: true, value, warnings };
}

// ROB-605/611/612: validate a partial recipe UPDATE. Only present fields are
// validated (no required method/title), through the SAME validators as create so
// agent-supplied params/grind/steps/beanSnapshot/dripperPortability cannot reach
// the DB unchecked on the update path.
export interface UpdateRecipeControls {
  expectedVersion?: number;
  dryRun?: boolean;
}

export interface UpdateRecipeValue extends Omit<Partial<CreateRecipeInput>, 'params'> {
  params?: RecipeParamsPatch;
  expectedVersion?: number;
  dryRun?: boolean;
}

// Concurrency and preview controls for PATCH /agent/recipes/:code and MCP update_recipe.
// expectedVersion: the stored version the caller last read (mismatch → 409 version_conflict).
// dryRun: return before/after/changed and write nothing.
export function validateUpdateRecipeControls(
  input: Record<string, unknown>
): ValidationResult<UpdateRecipeControls> {
  const errors: string[] = [];
  const value: UpdateRecipeControls = {};
  if (input.expectedVersion !== undefined) {
    const v = input.expectedVersion;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) errors.push('expectedVersion must be an integer >= 1');
    else value.expectedVersion = v;
  }
  if (input.dryRun !== undefined) {
    if (typeof input.dryRun !== 'boolean') errors.push('dryRun must be a boolean');
    else value.dryRun = input.dryRun;
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value, warnings: [] };
}

export function validateUpdateRecipeInput(
  input: unknown
): ValidationResult<UpdateRecipeValue> {
  const errors: string[] = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['input must be an object'] };

  const value: UpdateRecipeValue = {};
  const controls = validateUpdateRecipeControls(input);
  if (controls.ok) {
    if (controls.value.expectedVersion !== undefined) value.expectedVersion = controls.value.expectedVersion;
    if (controls.value.dryRun !== undefined) value.dryRun = controls.value.dryRun;
  } else {
    errors.push(...controls.errors);
  }
  if (input.title !== undefined) {
    if (!isNonEmptyString(input.title)) errors.push('title must be a non-empty string');
    else value.title = (input.title as string).trim();
  }
  if (input.params !== undefined) {
    const p = validateRecipeParamsPatch(input.params, errors);
    if (p !== undefined) value.params = p;
  }
  if (input.steps !== undefined) {
    const s = validateRecipeSteps(input.steps, errors);
    if (s !== undefined) value.steps = s;
  }
  validateFirstPourTempC(value.params, value.steps, errors);
  if (value.params?.components && typeof value.params.doseG === 'number') {
    const grams = value.params.components.reduce((sum, component) => sum + component.grams, 0);
    if (Math.abs(grams - value.params.doseG) - 0.05 > Number.EPSILON * Math.max(1, grams, value.params.doseG)) errors.push(`params.components grams sum (${grams} g) must match params.doseG (${value.params.doseG} g) within 0.05 g`);
  }
  if (input.notes !== undefined) {
    const n = pickString(input, 'notes', errors, 'input', { trim: false });
    if (n !== undefined) value.notes = n;
  }
  if (input.intent !== undefined) {
    if (!isStringArray(input.intent)) errors.push('intent must be a string array');
    else value.intent = input.intent;
  }
  if (input.beanSnapshot !== undefined) {
    const b = validateBeanSnapshot(input.beanSnapshot, errors);
    if (b !== undefined) value.beanSnapshot = b;
  }
  if (input.adjustmentFromPrevious !== undefined) {
    const a = pickString(input, 'adjustmentFromPrevious', errors, 'input');
    if (a !== undefined) value.adjustmentFromPrevious = a;
  }
  if (input.dripperPortability !== undefined) {
    if (!isPlainObject(input.dripperPortability)) {
      errors.push('dripperPortability must be an object');
    } else {
      const d = validateDripperPortability(input.dripperPortability, errors);
      if (d !== undefined) value.dripperPortability = d;
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  const rpmWarning = xBloomRpmWarning(value.steps);
  const warnings = rpmWarning ? [rpmWarning] : [];
  return { ok: true, value, warnings };
}

function validateRatings(
  raw: unknown,
  errors: string[]
): FeedbackRatings | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    errors.push('ratings must be an object');
    return undefined;
  }
  const out: FeedbackRatings = {};
  if (raw.overall !== undefined) {
    if (!isInt(raw.overall) || raw.overall < 1 || raw.overall > 5) {
      errors.push('ratings.overall must be an integer 1-5');
    } else {
      out.overall = raw.overall as FeedbackRatings['overall'];
    }
  }
  for (const key of SENSORY_RATING_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (!isInt(v) || v < 0 || v > 4) {
      errors.push(`ratings.${key} must be an integer 0-4`);
      continue;
    }
    out[key] = v as FeedbackRatings[typeof key];
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export function validateActualBrewParams(
  raw: unknown,
  errors: string[]
): ActualBrewParams | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    errors.push('actual must be an object');
    return undefined;
  }
  const out: ActualBrewParams = {};
  const actualKeys = new Set(['tempC', 'grind', 'timeSec', 'doseG', 'waterG', 'blend']);
  for (const key of Object.keys(raw)) if (!actualKeys.has(key)) errors.push(`actual.${key} is not allowed`);
  if (raw.tempC !== undefined) {
    if (typeof raw.tempC !== 'number') errors.push('actual.tempC must be a number');
    else out.tempC = raw.tempC;
  }
  if (raw.grind !== undefined) {
    if (typeof raw.grind !== 'string') errors.push('actual.grind must be a string');
    else out.grind = raw.grind;
  }
  if (raw.timeSec !== undefined) {
    if (typeof raw.timeSec !== 'number') errors.push('actual.timeSec must be a number');
    else out.timeSec = raw.timeSec;
  }
  for (const key of ['doseG', 'waterG'] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'number' || !Number.isFinite(raw[key]) || raw[key] <= 0) errors.push(`actual.${key} must be a positive finite number`);
      else out[key] = raw[key];
    }
  }
  if (raw.blend !== undefined) {
    if (!Array.isArray(raw.blend) || raw.blend.length < 1 || raw.blend.length > 5) errors.push('actual.blend must contain 1-5 parts');
    else {
      const blend: NonNullable<ActualBrewParams['blend']> = [];
      raw.blend.forEach((part, i) => {
        if (!isPlainObject(part)) { errors.push(`actual.blend[${i}] must be an object`); return; }
        for (const key of Object.keys(part)) if (!['beanId', 'name', 'grams'].includes(key)) errors.push(`actual.blend[${i}].${key} is not allowed`);
        const beanId = part.beanId;
        const name = part.name;
        const grams = part.grams;
        if (beanId !== undefined && !isNonEmptyString(beanId)) errors.push(`actual.blend[${i}].beanId must be a non-empty string`);
        if (name !== undefined && !isNonEmptyString(name)) errors.push(`actual.blend[${i}].name must be a non-empty string`);
        if ((typeof beanId !== 'string' || !beanId.trim()) && (typeof name !== 'string' || !name.trim())) errors.push(`actual.blend[${i}] requires beanId or name`);
        if (typeof grams !== 'number' || !Number.isFinite(grams) || grams <= 0) errors.push(`actual.blend[${i}].grams must be a positive finite number`);
        if ((beanId === undefined || isNonEmptyString(beanId)) && (name === undefined || isNonEmptyString(name)) && typeof grams === 'number' && Number.isFinite(grams) && grams > 0) {
          blend.push({ ...(typeof beanId === 'string' ? { beanId: beanId.trim() } : {}), ...(typeof name === 'string' ? { name: name.trim() } : {}), grams });
        }
      });
      if (blend.length === raw.blend.length) out.blend = blend;
    }
  }
  return out;
}

const validateActual = validateActualBrewParams;

export function validateUpdateFeedbackInput(input: unknown): ValidationResult<UpdateFeedbackInput> {
  const errors: string[] = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['input must be an object'] };
  const id = input.id;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) errors.push('id must be a UUID');
  const value: UpdateFeedbackInput = { id: typeof id === 'string' ? id : '' };
  if (input.ratings !== undefined) {
    if (!isPlainObject(input.ratings)) errors.push('ratings must be an object');
    else {
      const allowed = new Set(['overall', ...SENSORY_RATING_KEYS]);
      const ratings: Record<string, number | null> = {};
      for (const [key, v] of Object.entries(input.ratings)) {
        if (!allowed.has(key)) { errors.push(`ratings.${key} is not allowed`); continue; }
        if (v === null) { ratings[key] = null; continue; }
        if (!isInt(v) || v < (key === 'overall' ? 1 : 0) || v > (key === 'overall' ? 5 : 4)) errors.push(`ratings.${key} has an invalid rating`);
        else ratings[key] = v;
      }
      value.ratings = ratings as UpdateFeedbackInput['ratings'];
    }
  }
  if (input.actual !== undefined) {
    if (!isPlainObject(input.actual)) errors.push('actual must be an object');
    else {
      const clean: Record<string, unknown> = {};
      const removals: string[] = [];
      for (const [key, v] of Object.entries(input.actual)) {
        if (v === null) {
          if (!['tempC', 'grind', 'timeSec', 'doseG', 'waterG', 'blend'].includes(key)) errors.push(`actual.${key} is not allowed`);
          else removals.push(key);
          continue;
        }
        clean[key] = v;
      }
      const actual = validateActual(clean, errors);
      if (actual) value.actual = { ...actual, ...Object.fromEntries(removals.map((key) => [key, null])) } as UpdateFeedbackInput['actual'];
    }
  }
  for (const key of ['rawComment', 'comment'] as const) if (input[key] !== undefined) {
    if (input[key] !== null && typeof input[key] !== 'string') errors.push(`${key} must be a string or null`);
    else if (typeof input[key] === 'string' && input[key].length > 2000) errors.push(`${key} must be at most 2000 characters`);
    else value[key] = input[key] as string | null;
  }
  for (const key of ['quickTags', 'desiredDirection', 'nextHint'] as const) if (input[key] !== undefined) {
    if (input[key] !== null && !isStringArray(input[key])) errors.push(`${key} must be a string array or null`);
    else if (key === 'quickTags' && Array.isArray(input[key]) && input[key].length > 20) errors.push('quickTags must contain at most 20 items');
    else if (key === 'quickTags' && Array.isArray(input[key])) {
      const invalid = input[key].filter((tag) => !QUICK_FEEDBACK_TAGS.includes(tag as QuickFeedbackTag));
      if (invalid.length) errors.push(`quickTags contains unknown values: ${invalid.join(', ')}`);
      else value.quickTags = input[key] as QuickFeedbackTag[];
    } else if (key !== 'quickTags') value[key] = input[key] as string[] | null;
    else value.quickTags = input[key] as null;
  }
  if (input.expectedUpdatedAt !== undefined) {
    if (typeof input.expectedUpdatedAt !== 'string' || !input.expectedUpdatedAt || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) errors.push('expectedUpdatedAt must be a valid timestamp string');
    else value.expectedUpdatedAt = input.expectedUpdatedAt;
  }
  if (input.dryRun !== undefined) {
    if (typeof input.dryRun !== 'boolean') errors.push('dryRun must be a boolean');
    else value.dryRun = input.dryRun;
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value, warnings: [] };
}

export function validateCreateFeedbackInput(
  input: unknown
): ValidationResult<CreateFeedbackInput> {
  const errors: string[] = [];
  if (!isPlainObject(input)) {
    return { ok: false, errors: ['input must be an object'] };
  }

  const recipeCode = input.recipeCode;
  if (typeof recipeCode !== 'string' || !isRecipeCode(recipeCode)) {
    errors.push('recipeCode must match COF-NNNN');
  }

  const ratings = validateRatings(input.ratings, errors);
  const actual = validateActual(input.actual, errors);

  const rawComment = pickString(input, 'rawComment', errors, 'input');
  const comment = pickString(input, 'comment', errors, 'input');

  let quickTags: QuickFeedbackTag[] | undefined;
  if (input.quickTags !== undefined) {
    if (!isStringArray(input.quickTags)) {
      errors.push('quickTags must be a string array');
    } else {
      const allowed = new Set<string>(QUICK_FEEDBACK_TAGS);
      const invalid = input.quickTags.filter((t) => !allowed.has(t));
      if (invalid.length > 0) {
        errors.push(`quickTags contains unknown values: ${invalid.join(', ')}`);
      } else if (input.quickTags.length > 0) {
        quickTags = input.quickTags as QuickFeedbackTag[];
      }
    }
  }

  let desiredDirection: string[] | undefined;
  if (input.desiredDirection !== undefined) {
    if (!isStringArray(input.desiredDirection))
      errors.push('desiredDirection must be a string array');
    else desiredDirection = input.desiredDirection;
  }

  let nextHint: string[] | undefined;
  if (input.nextHint !== undefined) {
    if (!isStringArray(input.nextHint)) errors.push('nextHint must be a string array');
    else nextHint = input.nextHint;
  }

  let source: FeedbackSource | undefined;
  if (input.source !== undefined) {
    if (
      typeof input.source !== 'string' ||
      !FEEDBACK_SOURCES.includes(input.source as (typeof FEEDBACK_SOURCES)[number])
    ) {
      errors.push(`source must be one of ${FEEDBACK_SOURCES.join(', ')}`);
    } else {
      source = input.source as FeedbackSource;
    }
  }

  const hasContent =
    (ratings !== undefined && Object.keys(ratings).length > 0) ||
    (typeof rawComment === 'string' && rawComment.length > 0) ||
    (quickTags !== undefined && quickTags.length > 0);
  if (!hasContent) {
    errors.push('feedback must include at least one of rawComment, ratings, or quickTags');
  }

  if (errors.length > 0) return { ok: false, errors };

  const value: CreateFeedbackInput = {
    recipeCode: recipeCode as `COF-${string}`
  };
  if (ratings !== undefined) value.ratings = ratings;
  if (rawComment !== undefined && rawComment.length > 0) value.rawComment = rawComment;
  if (quickTags !== undefined) value.quickTags = quickTags;
  if (actual !== undefined) value.actual = actual;
  if (comment !== undefined) value.comment = comment;
  if (desiredDirection !== undefined) value.desiredDirection = desiredDirection;
  if (nextHint !== undefined) value.nextHint = nextHint;
  if (source !== undefined) value.source = source;

  return { ok: true, value, warnings: [] };
}

// ── ROB-654: bean attribute writes (agent PATCH + MCP tool). At least one field
// required. The DB CHECK constraints are the backstop; this returns clean 400s.
export function validateUpdateBeanAttributesInput(
  input: unknown
): ValidationResult<BeanAttributes> {
  const errors: string[] = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['input must be an object'] };

  const value: BeanAttributes = {};

  if (input.roastLevelOrd !== undefined) {
    if (!isInt(input.roastLevelOrd) || input.roastLevelOrd < 1 || input.roastLevelOrd > 5) {
      errors.push('roastLevelOrd must be an integer 1-5');
    } else value.roastLevelOrd = input.roastLevelOrd;
  }
  if (input.acidity !== undefined) {
    if (!isInt(input.acidity) || input.acidity < 1 || input.acidity > 5) {
      errors.push('acidity must be an integer 1-5');
    } else value.acidity = input.acidity;
  }
  if (input.body !== undefined) {
    if (!isInt(input.body) || input.body < 1 || input.body > 5) {
      errors.push('body must be an integer 1-5');
    } else value.body = input.body;
  }
  if (input.agtronMin !== undefined) {
    if (!isInt(input.agtronMin) || input.agtronMin < 0 || input.agtronMin > 150) {
      errors.push('agtronMin must be an integer 0-150');
    } else value.agtronMin = input.agtronMin;
  }
  if (input.agtronMax !== undefined) {
    if (!isInt(input.agtronMax) || input.agtronMax < 0 || input.agtronMax > 150) {
      errors.push('agtronMax must be an integer 0-150');
    } else value.agtronMax = input.agtronMax;
  }
  if (
    value.agtronMin !== undefined &&
    value.agtronMax !== undefined &&
    value.agtronMax < value.agtronMin
  ) {
    errors.push('agtronMax must be >= agtronMin');
  }
  if (input.decaf !== undefined) {
    if (typeof input.decaf !== 'boolean') errors.push('decaf must be a boolean');
    else value.decaf = input.decaf;
  }
  if (input.flavorCategories !== undefined) {
    if (!isStringArray(input.flavorCategories)) {
      errors.push('flavorCategories must be a string array');
    } else {
      const allowed = new Set<string>(BEAN_FLAVOR_CATEGORIES);
      const invalid = input.flavorCategories.filter((t) => !allowed.has(t));
      if (invalid.length > 0) {
        errors.push(
          `flavorCategories contains unknown values: ${invalid.join(', ')} (allowed: ${BEAN_FLAVOR_CATEGORIES.join(', ')})`
        );
      } else {
        value.flavorCategories = input.flavorCategories as BeanFlavorCategory[];
      }
    }
  }
  if (input.attrsSource !== undefined) {
    if (
      typeof input.attrsSource !== 'string' ||
      !BEAN_ATTRS_SOURCES.includes(input.attrsSource as BeanAttrsSource)
    ) {
      errors.push(`attrsSource must be one of ${BEAN_ATTRS_SOURCES.join(', ')}`);
    } else {
      value.attrsSource = input.attrsSource as BeanAttrsSource;
    }
  }
  const sourceUrl = pickString(input, 'sourceUrl', errors, 'input');
  if (sourceUrl !== undefined && sourceUrl.length > 0) value.sourceUrl = sourceUrl;
  const attrsNotes = pickString(input, 'attrsNotes', errors, 'input');
  if (attrsNotes !== undefined && attrsNotes.length > 0) value.attrsNotes = attrsNotes;

  if (errors.length === 0 && Object.keys(value).length === 0) {
    errors.push('at least one bean attribute is required');
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value, warnings: [] };
}

// ── bean purchase links (agent write) ────────────────────────────────────────
// Mirrors the bean_purchase_links CHECK constraints (001_core_schema) so callers
// get a clean 400 instead of a raw 23514.

export const BEAN_LINK_CATEGORIES = [
  'product',
  'lowest_price',
  'coupon',
  'generic'
] as const;
export type BeanLinkCategory = (typeof BEAN_LINK_CATEGORIES)[number];

export interface CreateBeanPurchaseLinkInput {
  vendor: string;
  url: string;
  linkCategory?: BeanLinkCategory;
  priceKrw?: number;
  isAffiliate?: boolean;
  sortOrder?: number;
}

export function validateCreateBeanPurchaseLinkInput(
  input: unknown
): ValidationResult<CreateBeanPurchaseLinkInput> {
  const errors: string[] = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['input must be an object'] };

  const vendor = pickString(input, 'vendor', errors, 'input');
  if (vendor === undefined || vendor.length === 0) {
    errors.push('vendor is required');
  } else if (vendor.length > 60) {
    errors.push('vendor must be 60 characters or fewer');
  }

  const url = pickString(input, 'url', errors, 'input');
  if (url === undefined || url.length === 0) {
    errors.push('url is required');
  } else if (!url.startsWith('https://')) {
    // bean_purchase_links_url_https — https only, no http/protocol-relative.
    errors.push('url must start with https://');
  } else if (url.length > 2048) {
    errors.push('url must be 2048 characters or fewer');
  }

  let linkCategory: BeanLinkCategory | undefined;
  if (input.linkCategory !== undefined) {
    if (
      typeof input.linkCategory !== 'string' ||
      !BEAN_LINK_CATEGORIES.includes(input.linkCategory as BeanLinkCategory)
    ) {
      errors.push(`linkCategory must be one of ${BEAN_LINK_CATEGORIES.join(', ')}`);
    } else {
      linkCategory = input.linkCategory as BeanLinkCategory;
    }
  }

  let priceKrw: number | undefined;
  if (input.priceKrw !== undefined) {
    if (!isInt(input.priceKrw) || input.priceKrw < 0) {
      errors.push('priceKrw must be a non-negative integer');
    } else priceKrw = input.priceKrw;
  }

  let isAffiliate: boolean | undefined;
  if (input.isAffiliate !== undefined) {
    if (typeof input.isAffiliate !== 'boolean') errors.push('isAffiliate must be a boolean');
    else isAffiliate = input.isAffiliate;
  }

  let sortOrder: number | undefined;
  if (input.sortOrder !== undefined) {
    if (!isInt(input.sortOrder)) errors.push('sortOrder must be an integer');
    else sortOrder = input.sortOrder;
  }

  if (errors.length > 0) return { ok: false, errors };

  const value: CreateBeanPurchaseLinkInput = { vendor: vendor as string, url: url as string };
  if (linkCategory !== undefined) value.linkCategory = linkCategory;
  if (priceKrw !== undefined) value.priceKrw = priceKrw;
  if (isAffiliate !== undefined) value.isAffiliate = isAffiliate;
  if (sortOrder !== undefined) value.sortOrder = sortOrder;

  return { ok: true, value, warnings: [] };
}

export interface UpdatePreferencesInput {
  likes: string[];
  dislikes: string[];
}

// ROB-654 v2 S1: validate taste preference edits (global singleton write).
export function validateUpdatePreferencesInput(
  input: unknown
): ValidationResult<UpdatePreferencesInput> {
  const errors: string[] = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['input must be an object'] };

  const allowed = new Set<string>(TASTE_TAGS);
  const clean = (raw: unknown, field: string): string[] => {
    if (raw === undefined) return [];
    if (!isStringArray(raw)) { errors.push(`${field} must be a string array`); return []; }
    const bad = raw.filter((t) => !allowed.has(t));
    if (bad.length > 0) errors.push(`${field} contains unknown taste tag(s): ${bad.join(', ')}`);
    return [...new Set(raw.filter((t) => allowed.has(t)))];
  };
  const likes = clean(input.likes, 'likes');
  const dislikes = clean(input.dislikes, 'dislikes');

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { likes, dislikes }, warnings: [] };
}
