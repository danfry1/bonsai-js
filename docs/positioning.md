# What is bonsai-js?

## One-liner

A safe, fast expression language and evaluation engine for JavaScript.

## The problem

There's a gap between hardcoded logic and full JavaScript execution.

Applications regularly need users, admins, or config files to define logic — business rules, formula fields, filters, conditions, templates. The options today are:

- **Hardcode it.** Doesn't scale. Every new rule is a code change and a deploy.
- **Unconstrained code execution.** Arbitrary code, blocked by CSP, a security nightmare.
- **Sandboxed JS runtimes** (quickjs-wasm, Cloudflare Workers, iframes). Real isolation, but heavyweight. You have to serialize everything in and out. Overkill when all you need is `user.age >= 18`.
- **Existing expression languages** (Jexl, filtrex, expr-eval). Solved this years ago, but haven't kept up — limited syntax, no optional chaining, no pipes, and slow on hot paths.

## What bonsai-js is

Bonsai is two things:

**1. A language.** A constrained, JS-flavored expression syntax. It feels familiar to anyone who writes JavaScript, but it's not JavaScript — it's a deliberately limited subset with additions:

- Arithmetic, comparison, logical operators
- Optional chaining (`?.`), nullish coalescing (`??`)
- Template literals with interpolation
- Pipe operator (`|>`) for functional composition
- Lambda shorthand (`.age >= 18`) in array methods
- Spread operator, array/object literals
- No assignments, no loops, no function declarations, no imports — by design

**2. An engine.** A parser, optimizing compiler, and evaluator that runs that language safely and fast:

- **Parser:** Pratt-based recursive descent, max depth protection
- **Compiler:** Constant folding, dead branch elimination
- **Evaluator:** Sync and async paths, LRU caching, 30M ops/sec
- **Security:** Prototype access blocked, depth/timeout/array limits, property allowlists
- **Extensions:** Pluggable transforms, functions, and plugins
- **Errors:** Typed error classes with source locations and "did you mean?" suggestions

## What bonsai-js is NOT

- **Not a JavaScript runtime.** It doesn't execute JS. It evaluates expressions in its own language.
- **Not a sandbox.** It constrains the expression language, not your host code. Custom transforms/functions run as normal JS.
- **Not a template engine.** It evaluates expressions that return values, not strings with embedded logic.
- **Not a query language.** It's closer to a formula language than SQL.

## Who it's for

Any application where users or configuration need to define logic:

- **SaaS platforms** — admin-defined business rules, user-facing filters
- **Form builders** — computed fields, conditional visibility
- **Workflow engines** — rule evaluation, condition branching
- **Internal tools** — formula columns, dynamic config
- **APIs** — server-side expression evaluation from stored rules

## The positioning spectrum

```
Hardcoded logic → bonsai-js → Sandboxed JS → Full code execution
(inflexible)      (safe, fast,   (isolated but    (unsafe)
                   constrained)   heavyweight)
```

Bonsai lives in the sweet spot: flexible enough to express real logic, constrained enough to be safe, fast enough to run inline on hot paths.
