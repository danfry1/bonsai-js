# Reddit Launch Post — r/javascript

## Submit as: Link post

**URL:** https://github.com/danfry1/bonsai-js

**Title:** bonsai-js — a safe, zero-dependency expression language for JS (30M ops/sec)

---

## First comment (paste immediately after posting):

I kept hitting the same problem: users need to define rules, filters, or template logic, but giving them unconstrained code execution isn't an option. Existing expression evaluators like Jexl paved the way here, but I wanted something with modern syntax and better performance for hot paths.

So I built bonsai-js — a sandboxed expression evaluator built for modern JS.

```ts
import { bonsai } from 'bonsai-js'
import { strings, arrays, math } from 'bonsai-js/stdlib'

const expr = bonsai().use(strings).use(arrays).use(math)

// Business rules
expr.evaluateSync('user.age >= 18 && user.plan == "pro"', {
  user: { age: 25, plan: "pro" },
}) // true

// Pipe operator + transforms
expr.evaluateSync('name |> trim |> upper', {
  name: '  dan  ',
}) // 'DAN'

// Chained data transforms
expr.evaluateSync('users |> filter(.age >= 18) |> map(.name)', {
  users: [
    { name: 'Alice', age: 25 },
    { name: 'Bob', age: 15 },
  ],
}) // ['Alice']
```

**Modern syntax:** Optional chaining (`user?.profile?.name`), nullish coalescing (`value ?? "default"`), template literals, spread, and lambdas in array methods (`.filter(.age >= 18)`).

**Fast:** 30M ops/sec on cached expressions. Pratt parser, compiler with constant folding and dead branch elimination, and LRU caching. I wrote up the [full optimization story](https://github.com/danfry1/bonsai-js/blob/main/docs/performance-optimization.md) if you're into that kind of thing.

**Secure by default:**

- `__proto__`, `constructor`, `prototype` blocked at every access level
- Max depth, max array length, cooperative timeouts
- Property allowlists/denylists
- Object literals created with null prototypes
- Typed errors with source locations and "did you mean?" suggestions

**What it's for:**

- Formula fields and computed columns
- Admin-defined business rules
- User-facing filter/condition builders
- Template logic without a template engine
- Product configuration expressions

Zero dependencies. TypeScript. Node 20+ and Bun. Sync and async paths. Pluggable transforms and functions.

Early (v0.1.2) but the API is stable and well-tested. Would love feedback — especially from anyone who's been looking for something in this space.

`npm install bonsai-js`
