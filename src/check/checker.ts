import { bindImplicit } from './bind.js'
import { BonsaiLimitError, type DiagnosticCode, type Finding } from '../errors.js'
import { BUILTINS, RESULT_REFINERS } from '../functions/builtins.js'
import { isStackOverflow, tooDeep } from '../runtime/overflow.js'
import { closest, didYouMean } from '../suggest.js'
import { BLOCKED_NAMES } from '../syntax/lexer.js'
import { writtenWithExponent } from '../syntax/parser.js'
import { signatureText, type FunctionDef, type Overload } from '../functions/define.js'
import {
  forEachChild,
  type CallNode,
  type LambdaNode,
  type MemberNode,
  type Node,
} from '../syntax/ast.js'
import {
  chargeTypeWork,
  exactObject,
  freshLiteral,
  fieldOf,
  isAssignable,
  isExact,
  isProvenAssignable,
  isNullable,
  nonNull,
  overlaps,
  sameType,
  t,
  typeHash,
  TypeBudgetExceeded,
  unionMembers,
  unionOf,
  widen,
  widenFresh,
  withFields,
  withTypeBudget,
  typeText,
  type MapType,
  type Type,
} from '../types.js'

/** What the checker needs to know about an environment. */
export interface CheckEnv {
  /** Declared context variables; undefined when none are declared. */
  readonly variables: Readonly<Record<string, Type>> | undefined
  /** Unknown variables are errors (otherwise they have type `any`). */
  readonly strict: boolean
  lookup: (name: string) => FunctionDef | undefined
  functionNames: () => Iterable<string>
}

/** How the compiler should invoke a call. */
export interface CallPlan {
  readonly def: FunctionDef
  /** Candidate overload indices, in declaration order. */
  readonly candidates: readonly number[]
  /**
   * An argument was accepted gradually: an open object that may hold an
   * optional key of the parameter with another type. Checked at run time.
   */
  readonly gradual?: boolean
}

export interface Analysis {
  /** The tree with implicit lambdas made explicit. */
  readonly root: Node
  readonly type: Type
  readonly diagnostics: readonly Finding[]
  readonly calls: ReadonlyMap<CallNode, CallPlan>
  readonly types: ReadonlyMap<Node, Type>
  /** Whether evaluation may call an async host function. */
  readonly async: boolean
  /**
   * The checker could not prove the result matches the expected type (part of
   * it is `any`, or an open object may hold an unlisted key): check the result
   * at run time.
   */
  readonly checkResult: boolean
  readonly references: {
    readonly variables: readonly string[]
    readonly functions: readonly string[]
  }
  /** The scope at the probe variable, when one was requested and reached. */
  readonly probeScope?: ProbeScope | undefined
  /** For `object.probe`: what reading each field the object lists gives there. */
  readonly probeMembers?: ReadonlyMap<string, Type> | undefined
}

export interface CheckOptions {
  readonly expected?: Type | undefined
  /** Tooling: a variable name whose lexical scope should be recorded. */
  readonly probe?: string | undefined
}

/** The lexical scope at a probed position (for completions). */
export interface ProbeScope {
  readonly locals: ReadonlyMap<string, Type>
  readonly it: Type | undefined
}

/**
 * Paths (see pathKey) known to be non-null, as a chain of frames so entering a
 * condition adds only its own facts (a long `&&` chain stays linear).
 */
interface Facts {
  readonly keys: ReadonlySet<string>
  readonly parent: Facts | undefined
  /** Facts about `.` from enclosing frames do not reach a new implicit lambda. */
  readonly hidesIt: boolean
}

function hasFact(facts: Facts | undefined, key: string): boolean {
  const aboutIt = key === 'it' || key.startsWith('it.') || key.startsWith('it[')
  for (let frame = facts; frame !== undefined; frame = frame.parent) {
    if (frame.keys.has(key)) return true
    if (frame.hidesIt && aboutIt) return false
  }
  return false
}

interface Scope {
  readonly locals: ReadonlyMap<string, Type>
  /** Type of the implicit parameter `.` in the innermost implicit lambda. */
  readonly it: Type | undefined
  /** Paths known to be non-null here, from enclosing conditions. */
  readonly nonNull?: Facts | undefined
}

/**
 * Type work allowed per analysis: generous for the largest sources the parse
 * limits admit, small enough that a pathological one fails fast.
 */
const CHECK_BUDGET = 500_000

/** Whether a type explicitly admits null (unlike `any`, which admits everything). */
function mayBeNull(type: Type): boolean {
  return type.kind === 'null' || (type.kind === 'union' && type.types.some(mayBeNull))
}

/**
 * How to say what a number or string means as a condition, for a non-boolean
 * operand of logic. Null reads as false, so a nullable one is tested against
 * null (`x != 0` would turn null true). A literal operand, an enum (`x != ""`
 * would always hold), or any other type gets no hint.
 */
function comparisonHint(type: Type, at: Node): string {
  if (
    at.type === 'Literal' ||
    !unionMembers(type).every(
      (m) => m.kind === 'number' || m.kind === 'string' || m.kind === 'null',
    )
  )
    return ''
  return mayBeNull(type)
    ? '; to test it is set, write x != null'
    : '; compare explicitly, e.g. x != 0 or x != ""'
}

/** The node whose value is the result (the body of lets, the last expression). */
function resultSpan(node: Node): Node {
  return node.type === 'Let' ? resultSpan(node.body) : node
}

/** Why `actual` does not satisfy `expected`, naming missing and unexpected fields. */
function expectationProblem(actual: Type, expected: Type): string | undefined {
  if (expected.kind === 'map' && actual.kind === 'map') {
    const missing = Object.keys(expected.fields).filter(
      (key) =>
        !Object.hasOwn(actual.fields, key) &&
        actual.rest === undefined &&
        !isNullable(expected.fields[key]),
    )
    const wrong = Object.keys(expected.fields).filter((key) => {
      const field = fieldOf(actual, key)
      return field !== undefined && !isAssignable(field, expected.fields[key])
    })
    const rest = expected.rest
    const wrongRest =
      rest === undefined
        ? []
        : Object.keys(actual.fields).filter(
            (key) =>
              !Object.hasOwn(expected.fields, key) && !isAssignable(actual.fields[key], rest),
          )
    const parts: string[] = []
    if (missing.length > 0) parts.push(`missing ${missing.map((k) => `"${k}"`).join(', ')}`)
    for (const key of wrong) {
      parts.push(
        `"${key}" should be ${typeText(expected.fields[key])} but is ${typeText(fieldOf(actual, key) as Type)}`,
      )
    }
    for (const key of wrongRest) {
      parts.push(
        `"${key}" should be ${typeText(rest as Type)} but is ${typeText(actual.fields[key])}`,
      )
    }
    if (parts.length > 0)
      return `The result does not match ${typeText(expected)}: ${parts.join('; ')}`
    if (isAssignable(actual, expected)) return undefined
  }
  if (isAssignable(actual, expected)) return undefined
  return `Expected the expression to produce ${typeText(expected)} but it produces ${typeText(actual)}`
}

/**
 * Fields a map literal adds beyond an expected object type. An expected type
 * means "has at least these fields", so they are allowed (and kept in the
 * result), but often a misspelling: a warning, not an error.
 */
function unexpectedFields(actual: Type, expected: Type): string | undefined {
  if (expected.kind !== 'map' || actual.kind !== 'map') return undefined
  if (expected.rest !== undefined || !isExact(actual)) return undefined
  const extra = Object.keys(actual.fields).filter((key) => !Object.hasOwn(expected.fields, key))
  if (extra.length === 0) return undefined
  const names = extra.map((k) => `"${k}"`).join(', ')
  const them = extra.length === 1 ? 'it' : 'them'
  return `unexpected ${names} for ${typeText(expected)}; the result keeps ${them}${suggestAll(extra, Object.keys(expected.fields))}`
}

/**
 * Where `name` is written in a member read: the name after `.`, or the text
 * inside the quotes of `x["name"]`. Undefined when the source does not spell
 * it out (an escaped key, a computed one), so no quick-fix is offered.
 */
function nameSpan(at: Node, name: string): { start: number; end: number } | undefined {
  if (at.type === 'Member') {
    if (at.nameStart === undefined || at.nameEnd === undefined) return undefined
    return at.nameEnd - at.nameStart === name.length
      ? { start: at.nameStart, end: at.nameEnd }
      : undefined
  }
  if (at.type === 'Index' && at.index.type === 'Literal' && typeof at.index.value === 'string') {
    // The literal's source is the name between two quotes only when nothing is escaped.
    const { start, end } = at.index
    return end - start - 2 === name.length ? { start: start + 1, end: end - 1 } : undefined
  }
  return undefined
}

function suggestAll(names: readonly string[], candidates: readonly string[]): string {
  return names.map((name) => didYouMean(suggest(name, () => candidates))).join('')
}

const pathKeys = new WeakMap<Node, string | null>()

/**
 * A stable key for a readable path, or undefined. `m.a` and `m["a"]` share a
 * key: segments are `."name"` (JSON-quoted, so no two paths collide) or `[n]`.
 */
function pathKey(node: Node): string | undefined {
  const cached = pathKeys.get(node)
  if (cached !== undefined) return cached ?? undefined
  const key = computePathKey(node)
  pathKeys.set(node, key ?? null)
  return key
}

function computePathKey(node: Node): string | undefined {
  switch (node.type) {
    case 'Variable':
      return `v:${node.name}`
    case 'Local':
      return `l:${node.name}`
    case 'It':
      return 'it'
    case 'Member': {
      const base = pathKey(node.object)
      return base === undefined ? undefined : `${base}.${JSON.stringify(node.name)}`
    }
    case 'Index': {
      const base = pathKey(node.object)
      if (base === undefined || node.index.type !== 'Literal') return undefined
      const { value } = node.index
      if (typeof value === 'string') return `${base}.${JSON.stringify(value)}`
      return typeof value === 'number' ? `${base}[${value}]` : undefined
    }
    case 'Binary':
    case 'Call':
    case 'Conditional':
    case 'Has':
    case 'Lambda':
    case 'Let':
    case 'List':
    case 'Literal':
    case 'Map':
    case 'Template':
    case 'Try':
    case 'Unary':
    default:
      return undefined
  }
}

const factMemo = [
  new WeakMap<Node, ReadonlySet<string>>(),
  new WeakMap<Node, ReadonlySet<string>>(),
]

/** Paths that are non-null whenever `condition` evaluates to `positive`. */
function nonNullFacts(condition: Node, positive: boolean): ReadonlySet<string> {
  const memo = factMemo[positive ? 1 : 0]
  let facts = memo.get(condition)
  if (facts === undefined) {
    facts = computeFacts(condition, positive)
    memo.set(condition, facts)
  }
  return facts
}

function computeFacts(condition: Node, positive: boolean): ReadonlySet<string> {
  const out = new Set<string>()
  switch (condition.type) {
    case 'Unary':
      return condition.operator === '!' ? nonNullFacts(condition.operand, !positive) : out
    case 'Binary': {
      const { operator, left, right } = condition
      if (operator === '&&' || operator === '||') {
        const a = nonNullFacts(left, positive)
        const b = nonNullFacts(right, positive)
        // a && b true (or a || b false): both hold. Otherwise only common facts.
        if ((operator === '&&') === positive) {
          if (a.size === 0) return b
          if (b.size === 0) return a
          return new Set([...a, ...b])
        }
        return new Set([...a].filter((key) => b.has(key)))
      }
      if (operator === '!=' || operator === '==') {
        const holds = (operator === '!=') === positive
        if (!holds) return out
        let subject: Node | undefined
        if (right.type === 'Literal' && right.value === null) subject = left
        else if (left.type === 'Literal' && left.value === null) subject = right
        const key = subject === undefined ? undefined : pathKey(subject)
        if (key !== undefined) out.add(key)
        return out
      }
      if (positive && ['<', '<=', '>', '>='].includes(operator)) {
        // An ordering comparison is only true when both sides are non-null.
        for (const side of [left, right]) {
          const key = pathKey(side)
          if (key !== undefined) out.add(key)
        }
      }
      return out
    }
    case 'Has': {
      // has(a.b.c) is true only when a.b is a map (so a and a.b are not null);
      // the value at a.b.c itself may be null.
      if (!positive) return out
      for (let node: Node = condition.target.object; ;) {
        const key = pathKey(node)
        if (key !== undefined) out.add(key)
        if (node.type !== 'Member' && node.type !== 'Index') break
        node = node.object
      }
      return out
    }
    case 'Call':
    case 'Conditional':
    case 'Index':
    case 'It':
    case 'Lambda':
    case 'Let':
    case 'List':
    case 'Literal':
    case 'Local':
    case 'Map':
    case 'Member':
    case 'Template':
    case 'Try':
    case 'Variable':
    default: {
      // A path used as a condition is non-null when it is true.
      const key = positive ? pathKey(condition) : undefined
      if (key !== undefined) out.add(key)
      return out
    }
  }
}

function withFacts(scope: Scope, facts: ReadonlySet<string>): Scope {
  if (facts.size === 0) return scope
  return { ...scope, nonNull: { keys: facts, parent: scope.nonNull, hidesIt: false } }
}

/** The field names of a path key suffix (`."a"."b"`), or undefined at an index. */
function pathSegments(suffix: string): string[] | undefined {
  const out: string[] = []
  const segment = /^\.(?<name>"(?:[^"\\]|\\.)*")/u
  let rest = suffix
  while (rest !== '') {
    const match = segment.exec(rest)
    if (match === null) return undefined
    out.push(JSON.parse(match.groups?.name ?? '""') as string)
    rest = rest.slice(match[0].length)
  }
  return out
}

/** Marks the value at `path` (segments after the root) as non-null inside `type`. */
function refinePath(type: Type, path: readonly string[]): Type {
  if (path.length === 0) return nonNull(type)
  if (type.kind === 'union') return unionOf(type.types.map((member) => refinePath(member, path)))
  if (type.kind !== 'map') return type
  const [head, ...rest] = path as [string, ...string[]]
  const field = fieldOf(type, head) ?? type.rest
  if (field === undefined) return type
  return withFields(type, { ...type.fields, [head]: refinePath(field, rest) })
}

const ANY = t.any()
const NUMBER = t.number()
const STRING = t.string()
const BOOLEAN = t.boolean()
const NULL = t.null()
const OPTIONAL_BOOLEAN = t.optional(BOOLEAN)
const NUMBER_OR_DURATION = t.union(NUMBER, t.duration())
/** Re-checks of a lambda whose parameter types depend on its own result. */
const MAX_LAMBDA_ROUNDS = 4

/** The element type of a list, or of a union of lists; undefined for anything else. */
function elementOf(type: Type | undefined): Type | undefined {
  if (type === undefined) return undefined
  if (type.kind === 'any' || type.kind === 'var') return ANY
  if (type.kind === 'list') return type.element
  if (type.kind !== 'union') return undefined
  const elements: Type[] = []
  for (const member of type.types) {
    const element = elementOf(member)
    if (element === undefined) return undefined
    elements.push(element)
  }
  return unionOf(elements)
}

/**
 * A map type, or a union of map types merged into one: keys every member has
 * keep their (joined) types, keys only some members have move to `rest`.
 */
const mapOfMemo = new WeakMap<Type, MapType | null>()

function mapOf(type: Type): MapType | undefined {
  if (type.kind === 'map') return type
  if (type.kind !== 'union') return undefined
  const memo = mapOfMemo.get(type)
  if (memo !== undefined) return memo ?? undefined
  const merged = mergeMaps(type)
  mapOfMemo.set(type, merged ?? null)
  return merged
}

const ORDERING: ReadonlySet<string> = new Set(['<', '<=', '>', '>='])

/** The text of a constant key: "a" or `a` (a template without substitutions). */
function constantText(node: Node): string | undefined {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : undefined
  if (node.type !== 'Template') return undefined
  let text = ''
  for (const part of node.parts) {
    if (typeof part !== 'string') return undefined
    text += part
  }
  return text
}

/**
 * The element type of a list literal: its rows joined where they differ only in
 * their source literals, so a table of literal rows is one member
 * (`[{tier: "a"}, {tier: "b"}]` holds `{ tier: "a" | "b" }`), not one per row,
 * which every later call would walk. Rows of different shapes once widened
 * (`{a: 1, b: "x"}` next to `{a: "s", b: true}`, or tagged rows) stay apart, as
 * they did when rows widened: so the element type only narrows what widening
 * gave, never loses which fields go together.
 */
function joinRows(items: readonly Type[], collapse = true): Type {
  const out: Type[] = []
  // Rows by the shape they widen to: lists and exact maps.
  const buckets = new Map<number, { shape: Type; rows: Type[] }[]>()
  for (const item of items) {
    for (const member of unionMembers(item)) {
      const joinable =
        member.kind === 'list' ||
        (member.kind === 'map' && member.rest === undefined && isExact(member))
      if (!joinable) {
        out.push(member)
        continue
      }
      const shape = widenFresh(member)
      const hash = typeHash(shape)
      let bucket = buckets.get(hash)
      if (bucket === undefined) buckets.set(hash, (bucket = []))
      const group = bucket.find((candidate) => sameType(candidate.shape, shape))
      if (group === undefined) bucket.push({ shape, rows: [member] })
      else group.rows.push(member)
    }
  }
  for (const bucket of buckets.values()) {
    for (const { rows } of bucket) {
      const first = rows[0]
      if (rows.length === 1) out.push(first)
      else if (first.kind === 'list')
        out.push(
          t.list(
            joinRows(
              rows.map((row) => (row as typeof first).element),
              collapse,
            ),
          ),
        )
      else if (first.kind === 'map') {
        const fields: Record<string, Type> = {}
        for (const key of Object.keys(first.fields))
          fields[key] = joinRows(
            rows.map((row) => (row as typeof first).fields[key]),
            collapse,
          )
        out.push(exactObject(fields))
      }
    }
  }
  return unionOf(out, collapse)
}

/** The map a union of maps reads as: fields every member has, the rest optional. */
function mergeMaps(type: Type & { kind: 'union' }): MapType | undefined {
  const members = unionMembers(type)
  chargeTypeWork(members.length)
  if (!members.every((m): m is MapType => m.kind === 'map')) return undefined
  const fields: Record<string, Type> = {}
  const partial: Type[] = []
  const keys = new Set(members.flatMap((m) => Object.keys(m.fields)))
  // Every key is looked up in every member.
  chargeTypeWork(keys.size * members.length)
  for (const key of keys) {
    const found = members.map((m) => fieldOf(m, key) ?? m.rest)
    const present = found.filter((f): f is Type => f !== undefined)
    if (present.length < members.length) partial.push(...present)
    // A member that has the key only through `rest` may not hold it at all.
    else if (members.some((m) => fieldOf(m, key) === undefined))
      fields[key] = t.optional(unionOf(present))
    else fields[key] = unionOf(present)
  }
  for (const m of members) if (m.rest !== undefined) partial.push(m.rest)
  if (partial.length > 0) {
    // A declared object may hold any other key, with any value.
    if (members.some((m) => m.rest === undefined && !isExact(m))) partial.push(ANY)
    return { kind: 'map', fields, rest: unionOf(partial) }
  }
  return members.every(isExact) ? exactObject(fields) : t.object(fields)
}

/**
 * Checks a parsed expression. Checking time is bounded: a source that would
 * need too much type work fails with a TOO_COMPLEX limit error.
 */
export function analyze(root: Node, env: CheckEnv, options: CheckOptions = {}): Analysis {
  const outerSuggestions = suggestionsLeft
  suggestionsLeft = MAX_SUGGESTIONS
  try {
    return withTypeBudget(CHECK_BUDGET, () => analyzeWithin(root, env, options), widenFresh)
  } catch (error) {
    if (isStackOverflow(error)) throw tooDeep(undefined, error)
    if (!(error instanceof TypeBudgetExceeded)) throw error
    throw new BonsaiLimitError('TOO_COMPLEX', 'Expression is too complex to check', {
      span: { start: root.start, end: root.end },
    })
  } finally {
    suggestionsLeft = outerSuggestions
  }
}

function analyzeWithin(root: Node, env: CheckEnv, options: CheckOptions): Analysis {
  const diagnostics: Finding[] = []
  const calls = new Map<CallNode, CallPlan>()
  const types = new Map<Node, Type>()
  const asyncNodes = new Set<Node>()
  // Ordering comparisons whose false (from a null side) becomes a verdict, not a skip.
  const verdicts = new WeakSet<Node>()
  // The verdict passes through the parts whose value becomes the outer value.
  const nullFalseMatters = (node: Node): void => {
    if (node.type === 'Conditional') {
      nullFalseMatters(node.then)
      nullFalseMatters(node.otherwise)
    } else if (node.type === 'Let') nullFalseMatters(node.body)
    else if (node.type === 'Try') {
      nullFalseMatters(node.body)
      nullFalseMatters(node.fallback)
    }
    if (node.type !== 'Binary') return
    if (node.operator === '&&' || node.operator === '||') {
      nullFalseMatters(node.left)
      nullFalseMatters(node.right)
    } else if (ORDERING.has(node.operator)) verdicts.add(node)
    else if (node.operator === '==' || node.operator === '!=') {
      // x == true and x != false keep x's own value.
      const keeps = (n: Node): boolean =>
        n.type === 'Literal' && n.value === (node.operator === '==')
      if (keeps(node.right)) nullFalseMatters(node.left)
      else if (keeps(node.left)) nullFalseMatters(node.right)
    }
  }
  const variables = new Set<string>()
  const functions = new Set<string>()
  let probeScope: ProbeScope | undefined
  let probeMembers: ReadonlyMap<string, Type> | undefined

  /**
   * Each `a || b` written as a default, the JavaScript way, and already
   * reported (see checkDefault), so a chain (`a || b || c`) is one problem.
   */
  const defaults = new Set<Node>()
  /** Values used as conditions (of `!`, `?:`, `&&`, a predicate's lambda), where an `a || b` is a test, not a default. */
  const tests = new WeakSet<Node>()
  const asTest = (n: Node): void => {
    tests.add(n)
    if (n.type === 'Binary' && n.operator === '||') {
      asTest(n.left)
      asTest(n.right)
    }
  }
  const reported = new Set<string>()
  const report = (
    code: DiagnosticCode,
    message: string,
    at: { start: number; end: number },
    severity: 'error' | 'warning' = 'error',
    suggestion?: string,
  ): void => {
    const key = `${at.start}:${at.end}:${code}:${message}`
    if (reported.has(key)) return
    reported.add(key)
    diagnostics.push(
      suggestion === undefined
        ? { code, message, severity, start: at.start, end: at.end }
        : { code, message, severity, start: at.start, end: at.end, suggestion },
    )
  }
  /** Drops diagnostics after `mark` (a re-check or a speculative check). */
  const truncate = (mark: number): void => {
    for (let i = mark; i < diagnostics.length; i++) {
      const d = diagnostics[i]
      reported.delete(`${d.start}:${d.end}:${d.code}:${d.message}`)
    }
    diagnostics.length = mark
  }

  /**
   * The last result of each call that takes a lambda, by the types of the
   * outer locals it reads. Re-checking an outer lambda (reduce's accumulator)
   * then reuses inner calls that do not depend on what changed, instead of
   * redoing their own re-checks (which would multiply with nesting depth).
   * One entry per node keeps `types` and `calls` consistent: only computing
   * this node writes the entries for its subtree.
   */
  const callMemo = new WeakMap<
    CallNode,
    {
      expected: Type | undefined
      inputs: readonly Type[]
      type: Type
      diagnostics: readonly Finding[]
    }
  >()

  // === pass 1: bind the implicit parameter ===

  const binding = bindImplicit(root, (name) => env.lookup(name))
  for (const problem of binding.problems) report('INVALID_LAMBDA', problem.message, problem.at)
  const boundRoot = binding.root

  // === pass 2: types ===

  const rootScope: Scope = { locals: new Map(), it: undefined }
  const raw = check(boundRoot, rootScope, options.expected)
  // The expectation sees literal types (a plan enum accepts "pro"); the result shows base kinds.
  let checkResult = false
  if (options.expected !== undefined) {
    const problem = expectationProblem(raw, options.expected)
    if (problem !== undefined) report('EXPECTED_TYPE', problem, resultSpan(boundRoot))
    const extra = unexpectedFields(raw, options.expected)
    if (extra !== undefined) report('EXPECTED_TYPE', extra, resultSpan(boundRoot), 'warning')
    checkResult = containsAny(raw) || !isProvenAssignable(raw, options.expected)
  }
  // Literals from the source stay literal while checking, so `["a"].map(f(.))` can meet
  // an enum parameter. The program's type reports them as their kinds, unless the
  // expected type needs them (`["free"]` for a list of plans stays `"free"[]`).
  const widened = widen(widenFresh(raw))
  const type =
    options.expected !== undefined &&
    !isAssignable(widened, options.expected) &&
    isAssignable(raw, options.expected)
      ? widen(raw)
      : widened

  /**
   * The type of `node`. `expected` is the type the context wants. Literals keep
   * their literal types in lists and maps (values never change, so `["pro"]`
   * can meet a list of plans later); a call's result widens them (see widenFresh).
   */
  function check(node: Node, scope: Scope, expected?: Type): Type {
    chargeTypeWork(1)
    let result = checkNode(node, scope, expected)
    if (scope.nonNull !== undefined) {
      const key = pathKey(node)
      if (key !== undefined && hasFact(scope.nonNull, key)) result = nonNull(result)
    }
    types.set(node, result)
    return result
  }

  /**
   * What `object.name` reads as here, for each field the object's maps list:
   * the type check() would give that read, narrowing included (for completions).
   */
  function readsOf(probe: MemberNode, objectType: Type, scope: Scope): Map<string, Type> {
    const names = new Set<string>()
    for (const member of unionMembers(nonNull(objectType))) {
      if (member.kind === 'map') for (const name of Object.keys(member.fields)) names.add(name)
    }
    chargeTypeWork(names.size)
    const reads = new Map<string, Type>()
    const mark = diagnostics.length
    for (const name of names) {
      const read: MemberNode = { ...probe, name }
      let readType = memberType(objectType, name, read)
      const key = scope.nonNull === undefined ? undefined : pathKey(read)
      if (key !== undefined && hasFact(scope.nonNull, key)) readType = nonNull(readType)
      reads.set(name, readType)
    }
    // Reading a candidate is not a finding about the source.
    truncate(mark)
    return reads
  }

  function markAsync(node: Node, child: Node): void {
    if (asyncNodes.has(child)) asyncNodes.add(node)
  }

  function checkNode(node: Node, scope: Scope, expected: Type | undefined): Type {
    switch (node.type) {
      case 'Literal':
        if (
          typeof node.value === 'number' &&
          Number.isInteger(node.value) &&
          Math.abs(node.value) > Number.MAX_SAFE_INTEGER &&
          !writtenWithExponent(node)
        ) {
          report(
            'UNSAFE_INTEGER',
            'This number is past 2^53, where neighbouring integers are not all distinct (9007199254740993 reads as ...992)',
            node,
            'warning',
          )
        }
        return node.value === null ? NULL : freshLiteral(node.value)
      case 'Template':
        for (const part of node.parts) {
          if (typeof part === 'string') continue
          const partType = check(part, scope)
          markAsync(node, part)
          if (
            !isAssignable(
              partType,
              t.union(STRING, NUMBER, BOOLEAN, NULL, t.timestamp(), t.duration()),
            )
          ) {
            report('TYPE_ERROR', `Cannot render ${typeText(partType)} in a template`, part)
          }
        }
        // `a` with nothing substituted is the constant "a".
        const text = constantText(node)
        return text === undefined ? STRING : freshLiteral(text)
      case 'Variable': {
        if (node.name === options.probe) {
          probeScope = { locals: scope.locals, it: scope.it }
          return ANY
        }
        variables.add(node.name)
        const declared =
          env.variables !== undefined && Object.hasOwn(env.variables, node.name)
            ? env.variables[node.name]
            : undefined
        if (declared !== undefined) return declared
        if (env.strict) {
          const suggestion = suggest(node.name, () => Object.keys(env.variables ?? {}))
          report(
            'UNKNOWN_VARIABLE',
            `Unknown variable "${node.name}"${didYouMean(suggestion)}`,
            node,
            'error',
            suggestion,
          )
        } else if (env.variables !== undefined) {
          // Undeclared names read the context, but one edit from a declared
          // name is most likely a typo of it.
          const suggestion = suggest(node.name, () => Object.keys(env.variables ?? {}))
          if (suggestion !== undefined && withinOneEdit(node.name, suggestion)) {
            report(
              'UNKNOWN_VARIABLE',
              `"${node.name}" is not declared and reads the context as any${didYouMean(suggestion)}`,
              node,
              'warning',
              suggestion,
            )
          }
        }
        return ANY
      }
      case 'Local':
        return scope.locals.get(node.name) ?? ANY
      case 'It':
        return scope.it ?? ANY
      case 'Member': {
        const objectType = check(node.object, scope)
        markAsync(node, node.object)
        if (node.name === options.probe) probeMembers = readsOf(node, objectType, scope)
        return memberType(objectType, node.name, node)
      }
      case 'Index': {
        const objectType = check(node.object, scope)
        const indexType = check(node.index, scope)
        markAsync(node, node.object)
        markAsync(node, node.index)
        return indexedType(objectType, indexType, node)
      }
      case 'Call':
        return checkCall(node, scope, expected)
      case 'Unary': {
        if (node.operator === '!') {
          nullFalseMatters(node.operand)
          asTest(node.operand)
        }
        const operand = check(node.operand, scope)
        markAsync(node, node.operand)
        if (node.operator === '!') {
          expectLogic(operand, node.operand, '!')
          return BOOLEAN
        }
        // An unknown operand gives an unknown result, checked when it runs (as
        // x - 1 does): typing it number | duration would reject round(-x).
        if (operand.kind === 'any' || operand.kind === 'var') return ANY
        if (operand.kind === 'never') return operand
        if (isAssignable(operand, NUMBER)) return NUMBER
        if (isAssignable(operand, t.duration())) return t.duration()
        if (isAssignable(operand, NUMBER_OR_DURATION)) return widen(operand)
        report('TYPE_ERROR', `Cannot negate ${typeText(operand)}`, node)
        return ANY
      }
      case 'Binary':
        return checkBinary(node, scope, expected)
      case 'Conditional': {
        nullFalseMatters(node.test)
        asTest(node.test)
        const test = check(node.test, scope)
        expectLogic(test, node.test, 'A condition')
        const a = check(node.then, withFacts(scope, nonNullFacts(node.test, true)), expected)
        const b = check(node.otherwise, withFacts(scope, nonNullFacts(node.test, false)), expected)
        markAsync(node, node.test)
        markAsync(node, node.then)
        markAsync(node, node.otherwise)
        return unionOf([a, b])
      }
      case 'List': {
        const expectedItem = elementOf(expected)
        const elements: Type[] = []
        for (const item of node.items) {
          if (item.type === 'Spread') {
            const spread = check(item.argument, scope)
            markAsync(node, item.argument)
            const element = elementOf(nonNull(spread))
            if (element !== undefined) elements.push(element)
            else if (nonNull(spread).kind !== 'never')
              report(
                'TYPE_ERROR',
                `Only a list can be spread into a list, not ${typeText(spread)}`,
                item,
              )
          } else {
            elements.push(check(item, scope, expectedItem))
            markAsync(node, item)
          }
        }
        if (elements.length === 0) return t.list(t.never())
        // Items that all fit the expected item type (an allow-list of a large
        // enum) keep their literals rather than collapsing to the base kind.
        const fits =
          expectedItem !== undefined &&
          expectedItem.kind !== 'any' &&
          elements.every((element) => isAssignable(element, expectedItem))
        // An expected item type checks each row against it (a list of tagged
        // objects), so rows are only joined when nothing expects them.
        return t.list(
          expectedItem === undefined || expectedItem.kind === 'any'
            ? joinRows(elements)
            : unionOf(elements, !fits),
        )
      }
      case 'Map': {
        const expectedMap = expected === undefined ? undefined : mapOf(nonNull(expected))
        const fields: Record<string, Type> = {}
        let rest: Type | undefined
        // A literal holds exactly its keys, unless a spread may add unknown ones.
        let exact = true
        for (const entry of node.entries) {
          if (entry.type === 'Spread') {
            const spread = check(entry.argument, scope)
            markAsync(node, entry.argument)
            const mapped = mapOf(nonNull(spread))
            if (mapped !== undefined) {
              // A spread may overwrite any earlier field it does not declare,
              // unless it is exact (a literal) and lists every key it has.
              const spreadExact = isExact(mapped)
              if (!spreadExact || mapped.rest !== undefined) {
                const keys = Object.keys(fields)
                chargeTypeWork(keys.length)
                for (const key of keys) {
                  if (!Object.hasOwn(mapped.fields, key)) {
                    if (mapped.rest !== undefined) fields[key] = unionOf([fields[key], mapped.rest])
                    else fields[key] = ANY
                  }
                }
              }
              chargeTypeWork(Object.keys(mapped.fields).length)
              // What a key not listed so far may already hold: the computed and
              // record entries' values, or anything after an open declared object.
              const unlisted = exact ? rest : ANY
              if (mayBeNull(spread)) {
                // A null spread adds nothing: its keys may be absent.
                for (const [key, field] of Object.entries(mapped.fields)) {
                  fields[key] = Object.hasOwn(fields, key)
                    ? unionOf([fields[key], field])
                    : t.optional(unlisted === undefined ? field : unionOf([unlisted, field]))
                }
              } else {
                for (const [key, field] of Object.entries(mapped.fields)) {
                  // An optional field of a declared object may be absent and leave
                  // an earlier value in place; a literal's keys are always there.
                  const earlier = Object.hasOwn(fields, key) ? fields[key] : unlisted
                  fields[key] =
                    earlier !== undefined && !spreadExact && mayBeNull(field)
                      ? unionOf([earlier, field])
                      : field
                }
              }
              if (mapped.rest !== undefined)
                rest = rest === undefined ? mapped.rest : unionOf([rest, mapped.rest])
              else if (!spreadExact) exact = false
            } else if (nonNull(spread).kind === 'any') {
              // An unknown map may overwrite every earlier field.
              const keys = Object.keys(fields)
              chargeTypeWork(keys.length)
              for (const key of keys) fields[key] = ANY
              rest = ANY
            } else if (nonNull(spread).kind === 'never') continue
            else
              report(
                'TYPE_ERROR',
                `Only a map can be spread into a map, not ${typeText(spread)}`,
                entry,
              )
            continue
          }
          const expectedField =
            expectedMap === undefined || typeof entry.key !== 'string'
              ? undefined
              : (fieldOf(expectedMap, entry.key) ?? expectedMap.rest)
          const valueType = check(entry.value, scope, expectedField)
          markAsync(node, entry.value)
          const constant = typeof entry.key === 'string' ? entry.key : constantText(entry.key)
          if (typeof entry.key === 'string') fields[entry.key] = valueType
          else if (constant !== undefined) {
            // ["a"] or [`a`]: a constant key is a static one. A blocked one fails at run time.
            check(entry.key, scope)
            if (BLOCKED_NAMES.has(constant)) {
              report('BLOCKED_PROPERTY', `"${constant}" cannot be used as a key`, entry.key)
            } else fields[constant] = valueType
          } else {
            const keyType = check(entry.key, scope)
            markAsync(node, entry.key)
            if (!isAssignable(keyType, t.union(STRING, NUMBER))) {
              report(
                'TYPE_ERROR',
                `A map key must be a string, not ${typeText(keyType)}`,
                entry.key,
              )
            } else reportBlockedKey(keyType, entry.key)
            // A computed key may overwrite any earlier field.
            const keys = Object.keys(fields)
            chargeTypeWork(keys.length)
            for (const key of keys) fields[key] = unionOf([fields[key], valueType])
            rest = rest === undefined ? valueType : unionOf([rest, valueType])
          }
        }
        // A spread declared object may hold any other key, with any value.
        if (rest !== undefined) return { kind: 'map', fields, rest: exact ? rest : ANY }
        return exact ? exactObject(fields) : t.object(fields)
      }
      case 'Lambda':
        report('INVALID_LAMBDA', 'A lambda can only be passed to a function that takes one', node)
        return ANY
      case 'Let': {
        const valueType = check(node.value, scope)
        markAsync(node, node.value)
        chargeTypeWork(scope.locals.size)
        const locals = new Map(scope.locals)
        locals.set(node.name, valueType)
        const bodyType = check(node.body, { ...scope, locals }, expected)
        markAsync(node, node.body)
        return bodyType
      }
      case 'Has': {
        // has() may probe a key a declared object does not list: it can still exist.
        const target = node.target
        if (target.type === 'Member') {
          const objectType = check(target.object, scope)
          markAsync(node, target.object)
          if (target.name === options.probe) probeMembers = readsOf(target, objectType, scope)
          types.set(target, memberType(objectType, target.name, target, true))
        } else check(target, scope)
        markAsync(node, node.target)
        return BOOLEAN
      }
      case 'Try': {
        const a = check(node.body, scope, expected)
        const b = check(node.fallback, scope, expected)
        markAsync(node, node.body)
        markAsync(node, node.fallback)
        return unionOf([a, b])
      }
    }
    throw new Error('unreachable')
  }

  /** A key whose every possible value is a blocked name fails whenever it runs. */
  function reportBlockedKey(keyType: Type, at: Node): void {
    const members = keyType.kind === 'union' ? keyType.types : [keyType]
    const blocked = members.every(
      (m) => m.kind === 'literal' && typeof m.value === 'string' && BLOCKED_NAMES.has(m.value),
    )
    if (blocked && members.length > 0) {
      const names = members.map((m) => (m.kind === 'literal' ? `"${String(m.value)}"` : ''))
      report('BLOCKED_PROPERTY', `${names.join(' or ')} cannot be used as a key`, at)
    }
  }

  /**
   * Checks `a || b` as a default written the JavaScript way: `b` is not a
   * boolean and `a` may be missing (null, nullable, or untyped). One problem,
   * pointing to `??`, on the side that is not a boolean; the result takes the
   * type `??` would give, so the rest of the expression is checked as the
   * author meant it. Not a default where a boolean is wanted (a condition,
   * `!`, `&&`, an expected boolean): there `??` would not fix it. Undefined
   * when it is an ordinary `||`, checked operand by operand.
   */
  function checkDefault(
    node: Extract<Node, { type: 'Binary' }>,
    left: Type,
    right: Type,
    expected: Type | undefined,
  ): Type | undefined {
    const leftLogic = isAssignable(left, OPTIONAL_BOOLEAN)
    // A boolean fallback makes the left a test; an untyped one (user.nick || x) is
    // still a default, but only when the left is the side that is not a boolean.
    if (
      tests.has(node) ||
      (expected !== undefined && nonNull(expected).kind === 'boolean') ||
      (isAssignable(right, OPTIONAL_BOOLEAN) && (leftLogic || right.kind !== 'any'))
    )
      return undefined
    const missing = left.kind === 'any' || mayBeNull(left)
    // In a chain (a || b || c, or a || (b || c) after a value that may be missing)
    // the default inside was already reported.
    const chain = defaults.has(node.left) || (missing && defaults.has(node.right))
    if (!chain && !missing) return undefined
    if (!chain)
      expectLogic(
        leftLogic ? right : left,
        leftLogic ? node.right : node.left,
        '"||"',
        '; for a default, use ?? for each ||',
      )
    defaults.add(node)
    return unionOf([nonNull(left), right])
  }

  /** Checks an operand of a condition, `!`, `&&` or `||`; a non-boolean one is told how to compare it. */
  function expectLogic(
    actual: Type,
    at: Node,
    what: string,
    hint = comparisonHint(actual, at),
  ): void {
    if (!isAssignable(actual, OPTIONAL_BOOLEAN)) {
      report('TYPE_ERROR', `${what} expects a boolean but got ${typeText(actual)}${hint}`, at)
    } else if (mayBeNull(actual)) {
      // Null counts as false here, which ! turns into true: say which one is meant.
      report(
        'MAYBE_NULL',
        `This value may be null, and ${what === 'A condition' ? 'a condition' : what} treats null as false; write x == true or x == false to say what null means`,
        at,
        'warning',
      )
    }
  }

  /**
   * The type of `object.name`. A key a declared object does not list may still
   * exist with any value (declared objects are open); `quiet` (for has()) and
   * unions where another member has the key read it as unknown instead of failing.
   */
  function memberType(objectType: Type, name: string, at: Node, quiet = false): Type {
    if (objectType.kind === 'any' || objectType.kind === 'var') return ANY
    if (objectType.kind === 'never') return t.never()
    if (objectType.kind === 'null') return NULL
    if (objectType.kind === 'union') {
      // Another member has the key (null has none: a?.x on a missing key still fails).
      const somewhere = objectType.types.some(
        (member) =>
          member.kind !== 'null' &&
          member.kind !== 'never' &&
          (member.kind !== 'map' ||
            fieldOf(member, name) !== undefined ||
            member.rest !== undefined),
      )
      return unionOf(
        objectType.types.map((member) => memberType(member, name, at, quiet || somewhere)),
      )
    }
    if (objectType.kind === 'map') {
      // __proto__, constructor, and prototype read as null whatever the object declares.
      if (BLOCKED_NAMES.has(name)) return NULL
      const field = fieldOf(objectType, name)
      if (field !== undefined) return field
      if (objectType.rest !== undefined) return t.optional(objectType.rest)
      // A map literal holds no other keys; a declared object may.
      if (quiet) return isExact(objectType) ? NULL : ANY
      const suggestion = suggest(name, () => Object.keys(objectType.fields))
      // The span is the name itself, so a quick-fix can replace it with the suggestion.
      const span = nameSpan(at, name)
      const receiver = at.type === 'Member' || at.type === 'Index' ? pathText(at.object) : undefined
      report(
        'UNKNOWN_PROPERTY',
        `Property "${name}" does not exist on ${receiver ?? typeText(objectType)}${didYouMean(suggestion)}`,
        span ?? at,
        'error',
        span === undefined ? undefined : suggestion,
      )
      return ANY
    }
    if (
      (objectType.kind === 'list' ||
        objectType.kind === 'string' ||
        (objectType.kind === 'literal' && typeof objectType.value === 'string')) &&
      name === 'length'
    ) {
      return NUMBER
    }
    const fn = env.lookup(name)
    // `1.e3` reads "e3" of 1: a number does not end in ".", so say how to write the exponent.
    const exponent =
      objectType.kind === 'literal' &&
      typeof objectType.value === 'number' &&
      /^[eE]\d+$/u.test(name)
    report(
      'TYPE_ERROR',
      `Cannot read property "${name}" of ${typeText(objectType)}${fn === undefined ? '' : `; did you mean to call ${name}()?`}${exponent ? `; for an exponent write ${String(objectType.value)}${name} or ${String(objectType.value)}.0${name}` : ''}`,
      at,
    )
    return ANY
  }

  function indexedType(objectType: Type, indexType: Type, at: Node): Type {
    if (objectType.kind === 'any' || objectType.kind === 'var') return ANY
    if (objectType.kind === 'never') return t.never()
    if (objectType.kind === 'null') return NULL
    if (objectType.kind === 'union') {
      // A literal key reads like a member: m["b"] on a union is m.b.
      if (indexType.kind === 'literal' && typeof indexType.value === 'string')
        return memberType(objectType, indexType.value, at)
      return unionOf(objectType.types.map((member) => indexedType(member, indexType, at)))
    }
    if (
      objectType.kind === 'list' ||
      objectType.kind === 'string' ||
      (objectType.kind === 'literal' && typeof objectType.value === 'string')
    ) {
      if (!isAssignable(indexType, NUMBER))
        report('TYPE_ERROR', `An index must be a number, not ${typeText(indexType)}`, at)
      return t.optional(objectType.kind === 'list' ? objectType.element : STRING)
    }
    if (objectType.kind === 'map') {
      if (!isAssignable(indexType, t.union(STRING, NUMBER))) {
        report('TYPE_ERROR', `A map key must be a string, not ${typeText(indexType)}`, at)
        return ANY
      }
      if (indexType.kind === 'literal') return memberType(objectType, String(indexType.value), at)
      // Any key may exist on a declared object, with any value.
      if (objectType.rest === undefined && !isExact(objectType)) return ANY
      const members = Object.values(objectType.fields)
      if (objectType.rest !== undefined) members.push(objectType.rest)
      return t.optional(unionOf(members))
    }
    report('TYPE_ERROR', `Cannot index ${typeText(objectType)}`, at)
    return ANY
  }

  function checkBinary(
    node: Extract<Node, { type: 'Binary' }>,
    scope: Scope,
    expected: Type | undefined,
  ): Type {
    const nullish = node.operator === '??'
    if (node.operator === '&&') {
      asTest(node.left)
      asTest(node.right)
    }
    // x == false (or != true) reads a null comparison's false as a verdict.
    if (node.operator === '==' || node.operator === '!=') {
      const negates = node.operator === '!='
      const negating = (n: Node): boolean => n.type === 'Literal' && n.value === negates
      if (negating(node.right)) nullFalseMatters(node.left)
      else if (negating(node.left)) nullFalseMatters(node.right)
    }
    // Joining lists: an expected list type (or the other operand's) is the
    // context for list literals, so plans + ["free"] stays a list of plans.
    const listContext =
      node.operator === '+' && expected !== undefined && elementOf(nonNull(expected)) !== undefined
        ? expected
        : undefined
    let leftExpected = listContext
    if (nullish && expected !== undefined) leftExpected = t.optional(expected)
    const left = check(node.left, scope, leftExpected)
    let rightScope = scope
    if (node.operator === '&&') rightScope = withFacts(scope, nonNullFacts(node.left, true))
    else if (node.operator === '||') rightScope = withFacts(scope, nonNullFacts(node.left, false))
    let rightExpected: Type | undefined = nullish ? expected : undefined
    if (node.operator === '+')
      rightExpected = listContext ?? (left.kind === 'list' ? left : undefined)
    const right = check(node.right, rightScope, rightExpected)
    markAsync(node, node.left)
    markAsync(node, node.right)
    const op = node.operator
    switch (op) {
      case '&&':
      case '||': {
        const fallback = op === '||' ? checkDefault(node, left, right, expected) : undefined
        if (fallback) return fallback
        expectLogic(left, node.left, `"${op}"`)
        expectLogic(right, node.right, `"${op}"`)
        return BOOLEAN
      }
      case '??':
        // The right side runs only when the left is null, so without null it adds nothing.
        if (!isNullable(left)) {
          report(
            'NEVER_NULL',
            'The left side of "??" is never null, so the right side is never used',
            node.left,
            'warning',
          )
          return left
        }
        return unionOf([nonNull(left), right])
      case '==':
      case '!=':
        if (!overlaps(left, right)) {
          report(
            op === '==' ? 'ALWAYS_FALSE' : 'ALWAYS_TRUE',
            `This comparison is always ${op === '==' ? 'false' : 'true'}: ${typeText(left)} and ${typeText(right)} have no values in common`,
            node,
            'warning',
          )
        }
        return BOOLEAN
      case '<':
      case '<=':
      case '>':
      case '>=': {
        // Ordering with null is false whatever the other side is (the spec).
        if (left.kind === 'null' || right.kind === 'null') {
          report(
            'ALWAYS_FALSE',
            'This comparison is always false: an ordering with null is false',
            node,
            'warning',
          )
          return BOOLEAN
        }
        // A side that may be null is not a warning where false means "skip"
        // (`users.filter(.age >= 18)`), only where false becomes a verdict:
        // `user.age < 18 ? "deny" : "allow"` allows a user with no age.
        if (verdicts.has(node)) {
          for (const [side, sideType] of [
            [node.left, left],
            [node.right, right],
          ] as const) {
            if (mayBeNull(sideType)) {
              report(
                'MAYBE_NULL',
                'This value may be null, and a comparison with null is false; check it first (x != null && ...) or use ??',
                side,
                'warning',
              )
            }
          }
        }
        const a = widen(nonNull(left))
        const b = widen(nonNull(right))
        const comparable = ['number', 'string', 'timestamp', 'duration']
        const ok = (x: Type): boolean =>
          x.kind === 'any' || x.kind === 'var' || x.kind === 'never' || comparable.includes(x.kind)
        if (
          !ok(a) ||
          !ok(b) ||
          (a.kind !== b.kind &&
            a.kind !== 'any' &&
            b.kind !== 'any' &&
            a.kind !== 'never' &&
            b.kind !== 'never')
        ) {
          report(
            'TYPE_ERROR',
            `Cannot compare ${typeText(left)} with ${typeText(right)}${mixedKinds(a, 'left') ?? mixedKinds(b, 'right') ?? ''}`,
            node,
          )
        }
        return BOOLEAN
      }
      case 'in':
      case 'not in': {
        // A list literal's items keep their literal types: `plan in ["gold"]` can be always false.
        const literalItems =
          node.right.type === 'List' && node.right.items.every((item) => item.type !== 'Spread')
            ? node.right.items.map((item) => types.get(item) ?? ANY)
            : undefined
        const containers =
          literalItems === undefined
            ? nonNull(right)
            : t.list(literalItems.length === 0 ? t.never() : unionOf(literalItems))
        for (const container of containers.kind === 'union' ? containers.types : [containers]) {
          checkMembership(container, left, right, node)
        }
        return BOOLEAN
      }
      case '%':
      case '*':
      case '**':
      case '+':
      case '-':
      case '/':
      default:
        return arithmetic(op, left, right, node)
    }
  }

  function checkMembership(
    container: Type,
    left: Type,
    right: Type,
    node: Extract<Node, { type: 'Binary' }>,
  ): void {
    if (
      container.kind === 'string' ||
      (container.kind === 'literal' && typeof container.value === 'string')
    ) {
      if (!isAssignable(left, STRING))
        report(
          'TYPE_ERROR',
          `"in" on text needs text on the left, not ${typeText(left)}`,
          node.left,
        )
    } else if (container.kind === 'map') {
      if (!isAssignable(left, t.union(STRING, NUMBER)))
        report('TYPE_ERROR', `"in" on a map needs a string key, not ${typeText(left)}`, node.left)
    } else if (container.kind === 'list') {
      if (!overlaps(left, container.element) && container.element.kind !== 'never') {
        const negated = node.operator === 'not in'
        report(
          negated ? 'ALWAYS_TRUE' : 'ALWAYS_FALSE',
          `${typeText(left)} can never be in ${typeText(container)}, so this is always ${negated ? 'true' : 'false'}`,
          node,
          'warning',
        )
      }
    } else if (container.kind !== 'any' && container.kind !== 'never' && container.kind !== 'var') {
      report(
        'TYPE_ERROR',
        `"in" needs a list, text, or map on the right, not ${typeText(right)}`,
        node.right,
      )
    }
  }

  function arithmetic(op: string, left: Type, right: Type, node: Node): Type {
    const a = widen(left)
    const b = widen(right)
    // `never` (e.g. an item of []) has no values, so no operation on it can fail.
    if (a.kind === 'never' || b.kind === 'never') return t.never()
    if (a.kind === 'any' || b.kind === 'any' || a.kind === 'var' || b.kind === 'var') {
      if (op === '+' && (a.kind === 'string' || b.kind === 'string')) return STRING
      return op === '+' || op === '-' || op === '*' || op === '/' ? ANY : NUMBER
    }
    const kinds = `${a.kind} ${op} ${b.kind}`
    const table: Record<string, Type> = {
      'number + number': NUMBER,
      'string + string': STRING,
      'duration + duration': t.duration(),
      'timestamp + duration': t.timestamp(),
      'duration + timestamp': t.timestamp(),
      'number - number': NUMBER,
      'timestamp - timestamp': t.duration(),
      'timestamp - duration': t.timestamp(),
      'duration - duration': t.duration(),
      'number * number': NUMBER,
      'duration * number': t.duration(),
      'number * duration': t.duration(),
      'number / number': NUMBER,
      'duration / number': t.duration(),
      'duration / duration': NUMBER,
      'number % number': NUMBER,
      'number ** number': NUMBER,
    }
    const known = table[kinds]
    if (known !== undefined) return known
    if (op === '+') {
      // Lists (or unions of lists) concatenate.
      const x = a.kind === 'list' || a.kind === 'union' ? elementOf(a) : undefined
      const y = b.kind === 'list' || b.kind === 'union' ? elementOf(b) : undefined
      if (x !== undefined && y !== undefined) return t.list(unionOf([x, y]))
    }
    if (a.kind === 'union' || b.kind === 'union') {
      // Each combination of members must be valid; the result joins them.
      const results: Type[] = []
      for (const x of a.kind === 'union' ? a.types : [a]) {
        for (const y of b.kind === 'union' ? b.types : [b]) {
          const r = x.kind === 'null' || y.kind === 'null' ? undefined : arithmeticQuiet(op, x, y)
          if (r === undefined) {
            results.length = 0
            break
          }
          results.push(r)
        }
        if (results.length === 0) break
      }
      if (results.length > 0) return unionOf(results)
    }
    const nullable = isNullable(a) || isNullable(b)
    if (nullable) {
      const retry = arithmeticQuiet(op, nonNull(a), nonNull(b))
      if (retry !== undefined) {
        // Underline the operand that may be null, not the whole expression.
        let culprit: Node = node
        if (node.type === 'Binary') culprit = isNullable(a) ? node.left : node.right
        report(
          'TYPE_ERROR',
          `An operand of "${op}" may be null; use ?? to supply a default`,
          culprit,
        )
        return retry
      }
    }
    let hint = ''
    if (op === '+' && (a.kind === 'string' || b.kind === 'string'))
      hint = '; use a template to build text'
    else if (
      (a.kind === 'timestamp' || b.kind === 'timestamp') &&
      (a.kind === 'number' || b.kind === 'number')
    )
      hint = '; use a duration such as days(30)'
    report(
      'TYPE_ERROR',
      `Cannot apply "${op}" to ${typeText(left)} and ${typeText(right)}${hint}`,
      node,
    )
    return ANY
  }

  function arithmeticQuiet(op: string, a: Type, b: Type): Type | undefined {
    const saved = diagnostics.length
    const result = arithmetic(op, a, b, { type: 'Literal', value: null, start: 0, end: 0 })
    const failed = diagnostics.length > saved
    truncate(saved)
    return failed ? undefined : result
  }

  // === calls ===

  function checkCall(node: CallNode, scope: Scope, expected?: Type): Type {
    if (!node.args.some((arg) => arg.type === 'Lambda')) return checkCallNow(node, scope, expected)
    const free = freeLocals(node)
    const inputs = free.names.map((name) => scope.locals.get(name) ?? ANY)
    if (free.it) inputs.push(scope.it ?? ANY)
    const last = callMemo.get(node)
    if (
      last !== undefined &&
      last.expected === expected &&
      last.inputs.length === inputs.length &&
      last.inputs.every((input, i) => sameType(input, inputs[i] ?? ANY))
    ) {
      for (const d of last.diagnostics) report(d.code, d.message, d, d.severity, d.suggestion)
      return last.type
    }
    const mark = diagnostics.length
    const result = checkCallNow(node, scope, expected)
    // groupBy makes its keys map keys, so a key that is always blocked fails.
    if (node.name === 'groupBy' && env.lookup(node.name)?.host !== true) {
      const lambda = node.args.find((arg) => arg.type === 'Lambda')
      const keyType = lambda?.type === 'Lambda' ? types.get(lambda.body) : undefined
      if (lambda?.type === 'Lambda' && keyType !== undefined) reportBlockedKey(keyType, lambda.body)
    }
    callMemo.set(node, { expected, inputs, type: result, diagnostics: diagnostics.slice(mark) })
    return result
  }

  function checkCallNow(node: CallNode, scope: Scope, expected?: Type): Type {
    functions.add(node.name)
    const receiver = node.args[0]
    // Math.max(...) and friends. In an open environment the context may really
    // hold a variable with that name, so the hint is a warning there.
    if (
      node.style === 'method' &&
      receiver?.type === 'Variable' &&
      Object.hasOwn(JS_GLOBALS, receiver.name) &&
      (env.variables === undefined || !Object.hasOwn(env.variables, receiver.name))
    ) {
      const open = !env.strict && env.variables === undefined
      report(
        'UNKNOWN_VARIABLE',
        `There is no ${receiver.name} object; ${JS_GLOBALS[receiver.name] ?? ''}`,
        receiver,
        open ? 'warning' : 'error',
      )
      if (!open) return ANY
    }
    const def = env.lookup(node.name)
    // every() and none() turn an item a null comparison skips into a verdict.
    if (def?.host !== true && (node.name === 'every' || node.name === 'none')) {
      for (const arg of node.args) if (arg.type === 'Lambda') nullFalseMatters(arg.body)
    }
    // With one signature, a parameter type is the context for its argument, so
    // setPlans(["pro"]) keeps the literal a plan enum needs.
    const only = def?.overloads.length === 1 ? def.overloads[0] : undefined
    const contextFor = (index: number): Type | undefined => {
      const param = only?.params[index] ?? only?.rest
      return param === undefined || param.kind === 'function' || hasVar(param) ? undefined : param
    }
    // Argument types, except lambdas (checked once parameter types are known).
    const argTypes: (Type | undefined)[] = node.args.map((arg, index) => {
      if (arg.type === 'Lambda') return undefined
      if (arg.type === 'Spread') {
        const spread = check(arg.argument, scope)
        markAsync(node, arg.argument)
        if (elementOf(nonNull(spread)) === undefined && nonNull(spread).kind !== 'never') {
          report(
            'TYPE_ERROR',
            `Only a list can be spread into arguments, not ${typeText(spread)}`,
            arg,
          )
        }
        return spread
      }
      const argType = check(arg, scope, contextFor(index))
      markAsync(node, arg)
      return argType
    })
    if (def === undefined) {
      // A built-in the environment's `builtins` option leaves out.
      const excluded = BUILTINS.has(node.name)
      let alias =
        !excluded && Object.hasOwn(FUNCTION_ALIASES, node.name)
          ? FUNCTION_ALIASES[node.name]
          : undefined
      // An alias hint names its replacement in quotes ('did you mean "includes"?'),
      // which must itself be available.
      const replacement =
        alias === undefined ? undefined : /"(?<name>[^"]+)"/u.exec(alias)?.groups?.name
      // A replacement left out by `builtins` is named as such, without a quick-fix.
      let leftOut: string | undefined
      if (replacement !== undefined && env.lookup(replacement) === undefined) {
        alias = undefined
        if (BUILTINS.has(replacement)) leftOut = replacement
      }
      let suggestion: string | undefined
      let hint: string
      if (excluded) {
        hint = `; ${node.name} is a built-in this environment does not include (add it to builtins)`
      } else if (leftOut !== undefined) {
        hint = `; the built-in for this is ${leftOut}, which this environment does not include (add it to builtins)`
      } else if (alias === undefined) {
        suggestion = suggest(node.name, () => env.functionNames())
        hint = didYouMean(suggestion)
      } else {
        suggestion = replacement
        hint = `; ${alias}`
      }
      report(
        'UNKNOWN_FUNCTION',
        `Unknown function "${node.name}"${hint}`,
        { start: node.nameStart ?? node.start, end: node.nameEnd ?? node.end },
        'error',
        suggestion,
      )
      for (const arg of node.args) if (arg.type === 'Lambda') checkLambda(arg, [], scope)
      return ANY
    }
    if (def.async === true) asyncNodes.add(node)

    let receiverNull = false
    if (node.optional && argTypes[0] !== undefined) {
      receiverNull = isNullable(argTypes[0])
      argTypes[0] = nonNull(argTypes[0])
      if (argTypes[0].kind === 'never') {
        // The receiver is always null, so the call never runs.
        for (const arg of node.args) if (arg.type === 'Lambda') checkLambda(arg, [], scope)
        calls.set(node, {
          def,
          candidates: def.overloads.map((_, i) => i),
        })
        return NULL
      }
    }

    const hasSpread = node.args.some((arg) => arg.type === 'Spread')
    if (hasSpread && def.overloads.some((o) => o.params.some((p) => p.kind === 'function'))) {
      report(
        'INVALID_LAMBDA',
        `Spread arguments cannot be used with ${node.name}(), which takes a lambda`,
        node,
      )
    }
    const candidates: number[] = []
    const bindings: Map<string, Type>[] = []
    def.overloads.forEach((candidate, index) => {
      const b = new Map<string, Type>()
      if (matchOverload(candidate, node, argTypes, b, hasSpread)) {
        candidates.push(index)
        bindings.push(b)
      }
    })

    if (candidates.length === 0 && !node.args.some((arg) => arg.type === 'Lambda')) {
      // A union argument (number | duration) is fine when every member has an
      // overload: the call dispatches on the value at run time.
      const distributed = distribute(def, node, argTypes, hasSpread)
      if (distributed !== undefined) {
        calls.set(node, {
          def,
          candidates: distributed.candidates,
        })
        return receiverNull ? t.optional(distributed.result) : distributed.result
      }
    }

    if (candidates.length === 0) {
      reportNoOverload(node, def, argTypes, hasSpread)
      recoverLambdas(def, node, argTypes, scope)
      calls.set(node, {
        def,
        candidates: def.overloads.map((_, i) => i),
      })
      return ANY
    }

    // Check lambda bodies against the first candidate's parameter types.
    const first = def.overloads[candidates[0]]
    const firstBindings = bindings[0]
    let asyncLambda = false
    node.args.forEach((arg, index) => {
      if (arg.type !== 'Lambda') return
      const param = first.params[index]
      if (param?.kind !== 'function') {
        report(
          'INVALID_LAMBDA',
          `${node.name}() does not take a lambda as argument ${index + 1}`,
          arg,
        )
        checkLambda(arg, [], scope)
        return
      }
      let paramTypes = param.params.map((p) => substitute(p, firstBindings))
      const mark = diagnostics.length
      // What the call is expected to produce tells the lambda what to return:
      // `map` returns list<U> of the lambda's U, `reduce` returns its U.
      const bodyExpected = lambdaExpected(first.result, param.result, expected)
      // A predicate's body (filter, some, every, ...) is a condition.
      if (param.result.kind === 'boolean') asTest(arg.body)
      let bodyType = checkLambda(arg, paramTypes, scope, bodyExpected)
      unify(param.result, bodyType, firstBindings)
      // A parameter that takes the lambda's own result (reduce's accumulator)
      // widens with it: re-check until the parameter types are stable.
      for (let round = 1; ; round++) {
        // An error stands: its recovery type (`any`) would make the next round
        // clean and hide it.
        if (diagnostics.slice(mark).some((d) => d.severity === 'error')) break
        let next = param.params.map((p) => substitute(p, firstBindings))
        const changed = changedAt(next, paramTypes)
        if (changed.length === 0) break
        const last = round >= MAX_LAMBDA_ROUNDS
        if (last) next = next.map((p, i) => (changed.includes(i) ? ANY : p))
        truncate(mark)
        paramTypes = next
        bodyType = checkLambda(arg, paramTypes, scope, bodyExpected)
        unify(param.result, bodyType, firstBindings)
        if (last) {
          // Still growing: what the lambda returns (and so the call's result) is
          // unknown, and checked at run time where it matters.
          for (const name of varNames(param.result)) firstBindings.set(name, ANY)
          break
        }
      }
      if (asyncNodes.has(arg.body)) asyncLambda = true
      if (
        !hasVar(param.result) &&
        param.result.kind !== 'any' &&
        !isAssignable(bodyType, param.result)
      ) {
        const required = substitute(param.result, firstBindings)
        const onlyNull = required.kind === 'boolean' && isAssignable(bodyType, OPTIONAL_BOOLEAN)
        report(
          onlyNull ? 'MAYBE_NULL' : 'TYPE_ERROR',
          `The lambda for ${node.name}() must return ${typeText(required)} but returns ${typeText(bodyType)}`,
          arg.body,
          onlyNull ? 'warning' : 'error',
        )
      }
    })
    if (asyncLambda) asyncNodes.add(node)
    if (first.literals !== undefined) {
      const values = node.args.map((arg) => (arg.type === 'Literal' ? arg.value : undefined))
      const problem = first.literals(values)
      if (problem !== undefined) report('INVALID_ARGUMENT', problem, node)
    }
    if (def.host !== true && (def.name === 'filter' || def.name === 'find')) {
      const lambda = node.args[1]
      const element = firstBindings.get('T')
      if (lambda?.type === 'Lambda' && element !== undefined) {
        let itemPath: string | undefined
        if (lambda.implicit) itemPath = 'it'
        else if (lambda.params[0] !== undefined) itemPath = `l:${lambda.params[0]}`
        let refined = element
        for (const key of nonNullFacts(lambda.body, true)) {
          if (itemPath === undefined || (key !== itemPath && !key.startsWith(`${itemPath}.`)))
            continue
          const path = pathSegments(key.slice(itemPath.length))
          if (path !== undefined) refined = refinePath(refined, path)
        }
        firstBindings.set('T', refined)
      }
    }
    for (const name of first.ordered ?? []) {
      const boundType = firstBindings.get(name)
      if (boundType !== undefined && !orderable(boundType)) {
        report(
          'TYPE_ERROR',
          `${node.name}() can only order numbers, text, timestamps, or durations (one kind at a time), not ${typeText(boundType)}`,
          node,
        )
      }
    }

    const results = candidates.map((index, i) => {
      const candidate = def.overloads[index]
      const refined =
        def.host === true || !Object.hasOwn(RESULT_REFINERS, def.name)
          ? undefined
          : refine(
              RESULT_REFINERS[def.name],
              argTypes.map((a) => a ?? ANY),
            )
      if (refined !== undefined) return refined
      const exact = substitute(candidate.result, bindings[i])
      return expected !== undefined &&
        expected.kind !== 'any' &&
        expected.kind !== 'var' &&
        isAssignable(exact, expected)
        ? exact
        : widenFresh(exact)
    })
    const gradual =
      candidates.length === 1 &&
      argTypes.some((argType, index) => {
        const param = first.params[index] ?? first.rest
        return (
          argType !== undefined &&
          param !== undefined &&
          !containsAny(argType) &&
          !isProvenAssignable(argType, param)
        )
      })
    calls.set(node, { def, candidates, ...(gradual ? { gradual } : {}) })
    // xs.includes(v) is `v in xs`: warn the same way when it can never hold.
    if (def.host !== true && def.name === 'includes' && node.args.length === 2) {
      const list = argTypes[0]
      const item = argTypes[1]
      if (
        list?.kind === 'list' &&
        item !== undefined &&
        list.element.kind !== 'never' &&
        !overlaps(item, list.element)
      ) {
        report(
          'ALWAYS_FALSE',
          `${typeText(item)} can never be in ${typeText(list)}`,
          node,
          'warning',
        )
      }
    }
    // Several overloads can only match when argument types are unknown; the
    // result is then unknown too, unless every candidate agrees.
    const merged = unionOf(results)
    const known = argTypes.every((argType) => argType === undefined || !containsAny(argType))
    let result = merged
    if (candidates.length > 1 && merged.kind === 'union') result = known ? results[0] : ANY
    return receiverNull ? t.optional(result) : result
  }

  /**
   * After a failed match, checks lambdas with the parameter types of the first
   * overload their other arguments fit, so an unfinished call being edited
   * (`reduce(lines, (acc, l) => l.`) still types `l` for completions and hover.
   */
  function recoverLambdas(
    def: FunctionDef,
    node: CallNode,
    argTypes: readonly (Type | undefined)[],
    scope: Scope,
  ): void {
    let params: readonly (readonly Type[])[] | undefined
    for (const candidate of def.overloads) {
      const b = new Map<string, Type>()
      const fits = node.args.every((arg, index) => {
        const param = candidate.params[index]
        const argType = argTypes[index]
        if (arg.type === 'Lambda') return param?.kind === 'function'
        return param === undefined || argType === undefined || unify(param, argType, b)
      })
      if (!fits) continue
      params = node.args.map((_, index) => {
        const param = candidate.params[index]
        return param?.kind === 'function' ? param.params.map((p) => substitute(p, b)) : []
      })
      break
    }
    node.args.forEach((arg, index) => {
      if (arg.type === 'Lambda') checkLambda(arg, params?.[index] ?? [], scope)
    })
  }

  function checkLambda(
    node: LambdaNode,
    params: readonly Type[],
    scope: Scope,
    expected?: Type,
  ): Type {
    let inner: Scope
    // Facts about an outer item do not apply to the new item.
    const outer: Facts | undefined =
      scope.nonNull === undefined
        ? undefined
        : { keys: new Set(), parent: scope.nonNull, hidesIt: true }
    if (node.implicit) {
      inner = { locals: scope.locals, it: params[0] ?? ANY, nonNull: outer }
    } else {
      chargeTypeWork(scope.locals.size)
      const locals = new Map(scope.locals)
      node.params.forEach((name, index) => {
        locals.set(name, params[index] ?? ANY)
      })
      inner = { locals, it: undefined, nonNull: outer }
    }
    const bodyType = check(node.body, inner, expected)
    types.set(node, bodyType)
    return bodyType
  }

  function matchOverload(
    candidate: Overload,
    node: CallNode,
    argTypes: readonly (Type | undefined)[],
    b: Map<string, Type>,
    hasSpread: boolean,
  ): boolean {
    const count = node.args.length
    const required = candidate.required ?? candidate.params.length
    // Spreading an empty list (`...[]`) passes no arguments at all.
    const isEmptySpread = (i: number): boolean =>
      node.args[i].type === 'Spread' && elementOf(nonNull(argTypes[i] ?? ANY))?.kind === 'never'
    let passed = count
    let otherSpread = false
    for (let i = 0; i < count; i++) {
      if (isEmptySpread(i)) passed--
      else if (node.args[i].type === 'Spread') otherSpread = true
    }
    if (!hasSpread || !otherSpread) {
      if (passed < required) return false
      if (passed > candidate.params.length && candidate.rest === undefined) return false
    }
    for (let i = 0; i < count; i++) {
      const arg = node.args[i]
      const param = candidate.params[i] ?? candidate.rest
      if (param === undefined) return hasSpread
      if (arg.type === 'Spread') {
        // Its items may fill this and every later position (how many is only
        // known at run time), so each must fit all of them.
        const element = elementOf(nonNull(argTypes[i] ?? ANY)) ?? ANY
        if (element.kind === 'never') continue
        const positions = [...candidate.params.slice(i), candidate.rest]
        for (const position of positions) {
          if (position !== undefined && !unify(position, element, b)) return false
        }
        continue
      }
      if (arg.type === 'Lambda') {
        if (param.kind !== 'function') return false
        continue
      }
      if (param.kind === 'function') return false
      let argType = argTypes[i] as Type
      if (!hasSpread && i >= required && i < candidate.params.length) {
        // A null optional argument is omitted: the default is used.
        argType = nonNull(argType)
        if (argType.kind === 'never') continue
      }
      if (!unify(param, argType, b)) return false
    }
    return true
  }

  /** Overloads per member of the first union argument; undefined unless every member has one. */
  function distribute(
    def: FunctionDef,
    node: CallNode,
    argTypes: readonly (Type | undefined)[],
    hasSpread: boolean,
  ): { candidates: number[]; result: Type } | undefined {
    const index = argTypes.findIndex(
      (argType, i) =>
        argType !== undefined &&
        node.args[i]?.type !== 'Spread' &&
        !mayBeNull(argType) &&
        widen(argType).kind === 'union',
    )
    if (index < 0) return undefined
    const members = (widen(argTypes[index] as Type) as Extract<Type, { kind: 'union' }>).types
    const chosen = new Set<number>()
    const results: Type[] = []
    for (const member of members) {
      const args = argTypes.map((argType, i) => (i === index ? member : argType))
      let matched = false
      def.overloads.forEach((candidate, i) => {
        const b = new Map<string, Type>()
        if (
          matchOverload(candidate, node, args, b, hasSpread) &&
          (candidate.ordered ?? []).every((name) => orderable(b.get(name) ?? ANY))
        ) {
          matched = true
          chosen.add(i)
          results.push(widenFresh(substitute(candidate.result, b)))
        }
      })
      if (!matched) return undefined
    }
    return { candidates: [...chosen].sort((a, b) => a - b), result: unionOf(results) }
  }

  function reportNoOverload(
    node: CallNode,
    def: FunctionDef,
    argTypes: readonly (Type | undefined)[],
    hasSpread: boolean,
  ): void {
    // Would the call type-check if nullable arguments were non-null?
    const relaxed = argTypes.map((a) => (a === undefined ? a : nonNull(a)))
    const nullableFix = def.overloads.some((candidate) =>
      matchOverload(candidate, node, relaxed, new Map(), hasSpread),
    )
    if (nullableFix) {
      // `any` could be anything, not specifically null: blame an argument that may be null.
      const receiverIsNullable =
        node.style === 'method' && argTypes[0] !== undefined && mayBeNull(argTypes[0])
      const nullableIndex = argTypes.findIndex(
        (argType) => argType !== undefined && mayBeNull(argType),
      )
      const culprit = node.args[receiverIsNullable ? 0 : Math.max(nullableIndex, 0)]
      report(
        'NULLABLE_RECEIVER',
        receiverIsNullable
          ? `The value before .${node.name}() may be null; use ?.${node.name}() or ?? to supply a default`
          : `An argument of ${node.name}() may be null; use ?? to supply a default`,
        culprit ?? node,
      )
      return
    }
    const shown = node.args
      .map((arg, i) => (arg.type === 'Lambda' ? 'lambda' : typeText(argTypes[i] ?? ANY)))
      .join(', ')
    const signatures = def.overloads
      .map((candidate) => signatureText(def.name, candidate))
      .join('; ')
    report(
      'NO_OVERLOAD',
      `${node.name}(${shown}) does not match ${def.overloads.length > 1 ? 'any of ' : ''}${signatures}`,
      node,
    )
  }

  return {
    root: boundRoot,
    type,
    diagnostics,
    calls,
    types,
    async: asyncNodes.has(boundRoot),
    checkResult,
    references: { variables: [...variables], functions: [...functions] },
    probeScope,
    probeMembers,
  }
}

// === helpers ===

/** Whether values of a type can be ordered (one kind: numbers, text, timestamps, durations). */
function orderable(type: Type): boolean {
  const kind = widen(nonNull(type)).kind
  return ['any', 'never', 'var', 'number', 'string', 'timestamp', 'duration'].includes(kind)
}

/** A result refiner, applied per member when the first argument is a union (flat() of `a[] | b[]`). */
function refine(
  refiner: ((args: readonly Type[]) => Type | undefined) | undefined,
  args: readonly Type[],
): Type | undefined {
  if (refiner === undefined) return undefined
  const direct = refiner(args)
  const first = args[0]
  if (direct !== undefined || first?.kind !== 'union') return direct
  const results: Type[] = []
  for (const member of first.types) {
    const result = refiner([member, ...args.slice(1)])
    if (result === undefined) return undefined
    results.push(result)
  }
  return unionOf(results)
}

const freeMemo = new WeakMap<Node, { names: readonly string[]; it: boolean }>()

/** The outer locals (and whether the outer `.`) a node reads. */
function freeLocals(root: Node): { names: readonly string[]; it: boolean } {
  const cached = freeMemo.get(root)
  if (cached !== undefined) return cached
  const names = new Set<string>()
  let it = false
  const visit = (node: Node, bound: ReadonlySet<string>, itBound: boolean): void => {
    switch (node.type) {
      case 'Local':
        if (!bound.has(node.name)) names.add(node.name)
        return
      case 'It':
        if (!itBound) it = true
        return
      case 'Lambda':
        if (node.implicit) visit(node.body, bound, true)
        else visit(node.body, new Set([...bound, ...node.params]), itBound)
        return
      case 'Let':
        visit(node.value, bound, itBound)
        visit(node.body, new Set([...bound, node.name]), itBound)
        return
      case 'Binary':
      case 'Call':
      case 'Conditional':
      case 'Has':
      case 'Index':
      case 'List':
      case 'Literal':
      case 'Map':
      case 'Member':
      case 'Template':
      case 'Try':
      case 'Unary':
      case 'Variable':
      default:
        forEachChild(node, (child) => {
          visit(child, bound, itBound)
        })
    }
  }
  visit(root, new Set(), false)
  const result = { names: [...names].sort(), it }
  freeMemo.set(root, result)
  return result
}

/** Indices where two parameter-type lists differ. */
function changedAt(next: readonly Type[], previous: readonly Type[]): number[] {
  const out: number[] = []
  next.forEach((type, i) => {
    if (!sameType(type, previous[i] ?? ANY)) out.push(i)
  })
  return out
}

const containsAnyMemo = new WeakMap<Type, boolean>()

/** Whether a type is only partly known statically (`any` somewhere inside). */
function containsAny(type: Type): boolean {
  if (type.kind !== 'list' && type.kind !== 'map' && type.kind !== 'union')
    return type.kind === 'any' || type.kind === 'var'
  let result = containsAnyMemo.get(type)
  if (result === undefined) {
    result = computeContainsAny(type)
    containsAnyMemo.set(type, result)
  }
  return result
}

function computeContainsAny(type: Type): boolean {
  switch (type.kind) {
    case 'any':
    case 'var':
      return true
    case 'list':
      return containsAny(type.element)
    case 'map':
      return (
        (type.rest !== undefined && containsAny(type.rest)) ||
        Object.values(type.fields).some(containsAny)
      )
    case 'union':
      return type.types.some(containsAny)
    case 'boolean':
    case 'duration':
    case 'function':
    case 'literal':
    case 'never':
    case 'null':
    case 'number':
    case 'opaque':
    case 'string':
    case 'timestamp':
    default:
      return false
  }
}

/** Whether a value of type `arg` can be passed for parameter `param` (tooling). */
export function acceptsArgument(param: Type, arg: Type): boolean {
  return unify(param, arg, new Map())
}

/** Binds type variables in `param` from `arg`; false when they cannot match. */
/** The type a lambda should return for its call to produce `expected`, when the signature says. */
function lambdaExpected(
  result: Type,
  lambdaResult: Type,
  expected: Type | undefined,
): Type | undefined {
  if (expected === undefined || expected.kind === 'any' || lambdaResult.kind !== 'var')
    return undefined
  if (result.kind === 'var' && result.name === lambdaResult.name) return expected
  if (
    result.kind === 'list' &&
    result.element.kind === 'var' &&
    result.element.name === lambdaResult.name &&
    expected.kind === 'list'
  )
    return expected.element
  return undefined
}

function unify(param: Type, arg: Type, b: Map<string, Type>): boolean {
  if (arg.kind === 'any') {
    // Anything may flow into every type variable here: `any` absorbs them, so
    // e.g. reduce's result is not typed from its lambda alone when the initial
    // value is unknown.
    for (const name of varNames(param)) b.set(name, ANY)
    return true
  }
  if (arg.kind === 'never') {
    bindNever(param, b)
    return true
  }
  switch (param.kind) {
    case 'var': {
      // Bound as given: a declared enum, or the literals of a list or map from
      // the source, stays literal through first(), sort(), reduce().
      const existing = b.get(param.name)
      if (existing?.kind === 'any') return true
      if (existing === undefined || existing.kind === 'never') {
        b.set(param.name, arg)
        return true
      }
      if (isAssignable(arg, existing)) return true
      if (isAssignable(existing, arg)) {
        b.set(param.name, arg)
        return true
      }
      b.set(param.name, unionOf([existing, arg]))
      return true
    }
    case 'list':
      if (arg.kind === 'list') return unify(param.element, arg.element, b)
      if (arg.kind === 'union') return arg.types.every((member) => unify(param, member, b))
      return false
    case 'map': {
      if (arg.kind === 'union') return arg.types.every((member) => unify(param, member, b))
      if (arg.kind !== 'map') return false
      if (!hasVar(param)) return isAssignable(arg, param)
      if (param.rest !== undefined && Object.keys(param.fields).length === 0) {
        const members = Object.values(arg.fields)
        if (arg.rest !== undefined) members.push(arg.rest)
        // A declared object may hold unlisted keys, of any type.
        else if (!isExact(arg)) members.push(ANY)
        return members.length === 0 || unify(param.rest, unionOf(members), b)
      }
      return isAssignable(arg, param)
    }
    case 'union': {
      if (!hasVar(param)) return isAssignable(arg, param)
      // e.g. `list<U> | U` (flatMap): each member of the argument binds on its
      // own, so lists give their elements and other values (null too) bind U.
      const members = param.types
      const listMember = members.find((m) => m.kind === 'list')
      const variable = members.find((m) => m.kind === 'var')
      const concrete = members.filter((m) => !hasVar(m))
      for (const member of arg.kind === 'union' ? arg.types : [arg]) {
        if (listMember !== undefined && member.kind === 'list') {
          if (!unify(listMember, member, b)) return false
        } else if (!concrete.some((m) => isAssignable(member, m))) {
          if (variable === undefined || !unify(variable, member, b)) return false
        }
      }
      return true
    }
    case 'any':
    case 'boolean':
    case 'duration':
    case 'function':
    case 'literal':
    case 'never':
    case 'null':
    case 'number':
    case 'opaque':
    case 'string':
    case 'timestamp':
    default:
      return isAssignable(arg, param)
  }
}

/** A `never` argument (e.g. the element of `[]`) binds every free variable to never. */
function bindNever(param: Type, b: Map<string, Type>): void {
  switch (param.kind) {
    case 'var':
      if (!b.has(param.name)) b.set(param.name, t.never())
      return
    case 'list':
      bindNever(param.element, b)
      return
    case 'map':
      if (param.rest !== undefined) bindNever(param.rest, b)
      for (const field of Object.values(param.fields)) bindNever(field, b)
      return
    case 'union':
      for (const member of param.types) bindNever(member, b)
      break
    case 'any':
    case 'boolean':
    case 'duration':
    case 'function':
    case 'literal':
    case 'never':
    case 'null':
    case 'number':
    case 'opaque':
    case 'string':
    case 'timestamp':
      break
  }
}

/** The names of the type variables in a type. */
function varNames(type: Type): string[] {
  switch (type.kind) {
    case 'var':
      return [type.name]
    case 'list':
      return varNames(type.element)
    case 'map':
      return [
        ...Object.values(type.fields).flatMap(varNames),
        ...(type.rest === undefined ? [] : varNames(type.rest)),
      ]
    case 'union':
      return type.types.flatMap(varNames)
    case 'function':
      return [...type.params.flatMap(varNames), ...varNames(type.result)]
    case 'any':
    case 'boolean':
    case 'duration':
    case 'literal':
    case 'never':
    case 'null':
    case 'number':
    case 'opaque':
    case 'string':
    case 'timestamp':
    default:
      return []
  }
}

function hasVar(type: Type): boolean {
  switch (type.kind) {
    case 'var':
      return true
    case 'list':
      return hasVar(type.element)
    case 'map':
      return (
        (type.rest !== undefined && hasVar(type.rest)) || Object.values(type.fields).some(hasVar)
      )
    case 'union':
      return type.types.some(hasVar)
    case 'function':
      return type.params.some(hasVar) || hasVar(type.result)
    case 'any':
    case 'boolean':
    case 'duration':
    case 'literal':
    case 'never':
    case 'null':
    case 'number':
    case 'opaque':
    case 'string':
    case 'timestamp':
    default:
      return false
  }
}

function substitute(type: Type, b: ReadonlyMap<string, Type>): Type {
  switch (type.kind) {
    case 'var':
      return b.get(type.name) ?? ANY
    case 'list':
      return t.list(substitute(type.element, b))
    case 'map': {
      const fields: Record<string, Type> = {}
      for (const [key, value] of Object.entries(type.fields)) fields[key] = substitute(value, b)
      const mapped: MapType =
        type.rest === undefined
          ? { kind: 'map', fields }
          : { kind: 'map', fields, rest: substitute(type.rest, b) }
      return mapped
    }
    case 'union':
      return unionOf(type.types.map((member) => substitute(member, b)))
    case 'function':
      return {
        kind: 'function',
        params: type.params.map((p) => substitute(p, b)),
        result: substitute(type.result, b),
      }
    case 'any':
    case 'boolean':
    case 'duration':
    case 'literal':
    case 'never':
    case 'null':
    case 'number':
    case 'opaque':
    case 'string':
    case 'timestamp':
    default:
      return type
  }
}

/** Names from other languages, with the Bonsai spelling. */
const FUNCTION_ALIASES: Readonly<Record<string, string>> = {
  length: 'length is a property: write x.length',
  size: 'use the length property: x.length',
  len: 'use the length property: x.length',
  count: 'use count(list) or x.length',
  contains: 'did you mean "includes"?',
  substring: 'did you mean "slice"?',
  substr: 'did you mean "slice"?',
  lower: 'did you mean "toLowerCase"?',
  upper: 'did you mean "toUpperCase"?',
  lowercase: 'did you mean "toLowerCase"?',
  uppercase: 'did you mean "toUpperCase"?',
  test: 'did you mean "matches"?',
  match: 'did you mean "matches"?',
  regex: 'did you mean "matches"?',
  distinct: 'did you mean "unique"?',
  uniq: 'did you mean "unique"?',
  average: 'did you mean "avg"?',
  mean: 'did you mean "avg"?',
  exists: 'did you mean "some"?',
  any: 'did you mean "some"?',
  all: 'did you mean "every"?',
  int: 'did you mean "toNumber" (with trunc to drop decimals)?',
  parseInt: 'did you mean "toNumber"?',
  parseFloat: 'did you mean "toNumber"?',
  Number: 'did you mean "toNumber"?',
  String: 'did you mean "toString"?',
  str: 'did you mean "toString"?',
  concat: 'use + to join lists or strings',
  push: 'use + to append: list + [item]',
  today: 'use startOfDay(now())',
  date: 'did you mean "timestamp"?',
  format: 'use formatDate, formatNumber, or a template',
  isNull: 'compare with == null',
}

/** JavaScript globals people reach for, with what to write instead. */
const JS_GLOBALS: Readonly<Record<string, string>> = {
  Math: 'call the function directly, e.g. max(a, b), round(x), abs(x)',
  Date: 'use now() or timestamp("2026-01-31")',
  JSON: 'expressions work on values directly',
  Object: 'use keys(map), values(map), entries(map)',
  Number: 'use toNumber(x)',
  String: 'use toString(x)',
  Array: 'use a list literal [...]',
}

/** Longest receiver path a diagnostic message names instead of its type. */
const MESSAGE_PATH_TEXT = 60

/**
 * A receiver as the expression reads it (`customer.address`), for messages
 * people who write rules can follow; undefined unless it is a plain path of
 * names that fits in a message.
 */
function pathText(node: Node): string | undefined {
  let suffix = ''
  let current = node
  while (current.type === 'Member') {
    suffix = `${current.optional ? '?.' : '.'}${current.name}${suffix}`
    if (suffix.length > MESSAGE_PATH_TEXT) return undefined
    current = current.object
  }
  if (current.type !== 'Variable' && current.type !== 'Local') return undefined
  const text = `${current.name}${suffix}`
  return text.length > MESSAGE_PATH_TEXT ? undefined : text
}

/**
 * "Did you mean" hints cost an edit distance per candidate, so a source full of
 * typos against a large schema is bounded: hints for the first unknown names
 * only, each against a bounded number of candidates.
 */
const MAX_SUGGESTIONS = 16
let suggestionsLeft = MAX_SUGGESTIONS

/**
 * Why a side that may hold several kinds (`s ?? 0` is a string or a number)
 * cannot be ordered, as a message suffix; undefined for a side of one kind.
 */
function mixedKinds(type: Type, side: 'left' | 'right'): string | undefined {
  if (type.kind !== 'union') return undefined
  const kinds = [...new Set(type.types.map((member) => member.kind))]
  if (kinds.length < 2) return undefined
  return `: the ${side} side may be a ${kinds.join(' or a ')}, and an ordering compares values of one kind`
}

/** Whether one insertion, deletion, or substitution (ignoring case) turns `a` into `b`. */
function withinOneEdit(a: string, b: string): boolean {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  if (Math.abs(x.length - y.length) > 1) return false
  let i = 0
  while (i < x.length && i < y.length && x[i] === y[i]) i++
  // Past the first difference, the rest must match after skipping one character.
  if (x.length === y.length) return x.slice(i + 1) === y.slice(i + 1)
  return x.length < y.length ? x.slice(i) === y.slice(i + 1) : x.slice(i + 1) === y.slice(i)
}

/** The closest candidate by edit distance, if one is close enough, within this check's budget. */
function suggest(name: string, candidatesOf: () => Iterable<string>): string | undefined {
  if (suggestionsLeft <= 0) return undefined
  suggestionsLeft--
  return closest(name, candidatesOf())
}
