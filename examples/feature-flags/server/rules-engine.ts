import { bonsai, formatBonsaiError, type ExpressionReferences, type ValidationResult } from 'bonsai-js'
import { getTier, type User } from './db.js'
import { ALLOWED_PROPERTIES } from '../shared/policy.js'

export interface EnrichEntry {
  fn: string
  input: unknown
  output: unknown
}

interface EvalContext {
  user: User
  _enrichLog: EnrichEntry[]
}

export interface EvalResult {
  matched: boolean | null
  ms: number
  references: ExpressionReferences
  enrichment: EnrichEntry[]
  error?: { type: string; message: string; formatted?: string }
}

const EMPTY_REFS: ExpressionReferences = {
  identifiers: [],
  transforms: [],
  functions: [],
}

// One shared, long-lived instance: the compile cache below stays warm across requests,
// demonstrating the "reuse the instance + compile() the hot path" guidance.
const expr = bonsai<EvalContext>({
  timeout: 50,
  maxDepth: 50,
  maxArrayLength: 10_000,
  allowedProperties: [...ALLOWED_PROPERTIES],
})

// Register the one pipe transform our rules use. We register it directly instead of
// `use(arrays)` so the same transforms are guaranteed present on the browser instance
// too (see web/bonsai.ts), keeping client-side autocomplete/validation in exact sync
// with what the server can evaluate.
expr.addTransform('count', (value) => (Array.isArray(value) ? value.length : 0))

// Async, context-aware: mirrors a real "enrich from the DB" lookup and records the call
// onto the live context so the UI can show what fired.
expr.addContextFunction('lookupTier', async (ctx, userId) => {
  const tier = getTier(String(userId))
  ctx._enrichLog.push({ fn: 'lookupTier', input: userId, output: tier })
  return tier
})

// Compile once per distinct rule string and reuse. A production engine with an
// unbounded set of rules would bound this with an LRU; the rule set here is small.
const compiledCache = new Map<string, ReturnType<typeof expr.compile>>()

function getCompiled(rule: string): ReturnType<typeof expr.compile> {
  let compiled = compiledCache.get(rule)
  if (!compiled) {
    compiled = expr.compile(rule)
    compiledCache.set(rule, compiled)
  }
  return compiled
}

function toErrorInfo(err: unknown): EvalResult['error'] {
  if (err instanceof Error) {
    return {
      type: err.constructor.name,
      message: err.message,
      formatted: formatBonsaiError(err),
    }
  }
  return { type: 'Error', message: String(err) }
}

export function validateRule(rule: string): ValidationResult {
  return expr.validate(rule)
}

export async function evaluateRule(rule: string, user: User): Promise<EvalResult> {
  const validation = expr.validate(rule)
  if (!validation.valid) {
    return {
      matched: null,
      ms: 0,
      references: EMPTY_REFS,
      enrichment: [],
      error: {
        type: 'ExpressionError',
        message: validation.errors[0]?.message ?? 'invalid expression',
        formatted: validation.errors[0]?.formatted,
      },
    }
  }

  const ctx: EvalContext = { user, _enrichLog: [] }
  const start = performance.now()
  try {
    const matched = await getCompiled(rule).evaluate(ctx)
    return {
      matched: Boolean(matched),
      ms: performance.now() - start,
      references: validation.references,
      enrichment: ctx._enrichLog,
    }
  } catch (err) {
    return {
      matched: null,
      ms: performance.now() - start,
      references: validation.references,
      enrichment: ctx._enrichLog,
      error: toErrorInfo(err),
    }
  }
}
