import { bonsai, formatBonsaiError, type ValidationResult } from 'bonsai-js'
import { arrays } from 'bonsai-js/stdlib'
import { getTier, type User } from './db.js'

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
  references: ValidationResult['references']
  enrichment: EnrichEntry[]
  error?: { type: string; message: string; formatted?: string }
}

const EMPTY_REFS: ValidationResult['references'] = {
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
  allowedProperties: [
    'user', 'id', 'plan', 'country', 'purchases', 'amount', 'signupDays', 'tickets',
    // Array methods used in rules
    'some', 'every', 'filter', 'find', 'map', 'length',
    // stdlib transform names (used via pipe)
    'count',
  ],
}).use(arrays)

// Async, context-aware: mirrors a real "enrich from the DB" lookup and records the call
// onto the live context so the UI can show what fired.
expr.addContextFunction('lookupTier', async (ctx, userId) => {
  const tier = getTier(String(userId))
  ctx._enrichLog.push({ fn: 'lookupTier', input: userId, output: tier })
  return tier
})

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
