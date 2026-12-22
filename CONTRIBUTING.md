# Contributing to Bonsai

Thanks for your interest in contributing. This guide covers the development setup, workflow, and quality expectations.

## Setup

```bash
git clone https://github.com/danfry1/bonsai-js.git
cd bonsai-js
bun install
```

Requires [Bun](https://bun.sh/) and Node.js 24+.

## Development Commands

| Command | What it does |
|---------|-------------|
| `bun run test` | Run all tests |
| `bun run test:watch` | Run tests in watch mode |
| `bun run test:coverage` | Run tests with coverage and enforce thresholds (also runs in CI) |
| `bun run lint` | Lint with oxlint |
| `bun run format` | Format with oxfmt |
| `bun run format:check` | Check formatting without writing |
| `bun run typecheck` | Type-check with tsc |
| `bun run knip` | Check for dead files, exports, and dependencies |
| `bun run build` | Build with tsdown |
| `bun run bench` | Run benchmarks |
| `bun run bench:gate` | Run the absolute-floor performance gate |
| `bun run bench:compare [ref]` | Compare throughput against a base ref (default `origin/main`) and fail on a relative drop |
| `bun run fuzz` | Run the continuous parser/runtime/checker fuzz harness |
| `bun run cross-fuzz [--seconds N] [--seed S]` | Check that every view of a generated expression agrees: check, evaluate, explain, print, partial, SQL (SQLite and PGlite), MongoDB (mingo), and the language service (also runs in CI) |
| `bun run check:package` | Build and smoke-test the packed npm artifact |
| `bun run check:release` | Run the complete offline release gate |

## Making Changes

1. Fork and create a branch from `main`.
2. Write or update tests for your change.
3. Run the full quality suite before pushing:
   ```bash
   bun run check:release
   ```
4. Open a pull request against `main`.

## Code Style

- **TypeScript, ESM-only.** All source is in `src/`, tests in `tests/`.
- **Linting:** [oxlint](https://oxc.rs/) with strict rules. Run `bun run lint` and fix all errors.
- **Formatting:** [oxfmt](https://oxc.rs/) for consistent formatting. Run `bun run format` before committing (CI runs `bun run format:check`).
- **No runtime dependencies.** Do not add `dependencies` to package.json.

## Testing

We use [Vitest](https://vitest.dev/) with `bun run test`.

- Every bug fix needs a regression test.
- Every new feature needs tests covering the happy path and error cases.
- Tests live in `tests/` and mirror the source structure.

## Performance

CI runs two performance checks: `bench:gate` (loose absolute floors that
survive slow runners) and, on pull requests, `bench:compare` against the base
branch on the same runner, which fails if any case retains less than 75% of the
base throughput. If your change touches the evaluator hot path:

- Run `bun run bench` to check impact.
- Run `bun run bench:compare` locally before opening the PR; it is the check
  that actually sees a 2x slowdown.

## Pull Request Guidelines

- Keep PRs focused. One feature or fix per PR.
- Write a clear title and description explaining what and why.
- Ensure CI passes (lint, typecheck, test, build, perf gate).

### Bump files

Releases are driven by [bumpy](https://github.com/dmno-dev/bumpy). A PR that changes published output (anything under `src/`, the build config, or release-affecting `package.json` fields) must include a **bump file** declaring its version impact and changelog entry. CI enforces this with `bumpy check --strict`; dependency-only and docs PRs are exempt.

Add one with the lockfile-pinned CLI (not `bunx`, which can fetch a newer version):

```bash
bun run bump
# non-interactive:
bun run bump -- --packages "bonsai-js:minor" --message "Describe the change" --name "my-change"
```

Pick the level by impact: `major` (breaking), `minor` (new feature), `patch` (fix). The bump file's body becomes the CHANGELOG entry, so write it as user-facing release notes. Keep it in sync as the PR evolves.

## Releasing

See [RELEASING.md](RELEASING.md).

## Project Structure

See [ARCHITECTURE.md](./ARCHITECTURE.md) for how the pieces fit together (the
lexer to parser to compiler to evaluator pipeline, the deliberate sync/async
split, caching, and the security model). A quick file map:

```
src/
  index.ts              # Public API exports
  environment.ts        # bonsai(), fn(), environments, programs, caching
  types.ts              # Static types, the t builders, Infer
  errors.ts             # Error classes, codes, diagnostics, code frames
  syntax/               # lexer, parser, syntax tree
  check/checker.ts      # Implicit-lambda binding, type inference, overload resolution
  compile/compiler.ts   # Closure compiler (sync and async-where-needed)
  runtime/              # Value semantics, per-run state and limits, time zones
  functions/            # Function/overload model and the built-in library
  builtins/index.ts     # bonsai-js/builtins: one export per built-in
  service/              # Language service: completions, hover, diagnostics
tests/                  # Test files (conformance.test.ts pins the language)
docs/language.md        # The language reference
```

### Adding a built-in function

Each built-in is its own export so bundles keep only the ones they use. A new one needs:

1. `export const name: FunctionDef = /* @__PURE__ */ define('name', [...])` in
   `src/functions/builtins.ts`, with `/* @__PURE__ */` on every call in its
   arguments that runs when it is defined (not inside its functions), and no
   spread (`...`) in its overload list. Add it to the `BUILTINS` list.
2. Its description in `src/functions/descriptions.ts`, at the same position.
3. Its export in `src/builtins/index.ts`.

`tests/descriptions.test.ts` and `tests/runtime-core.test.ts` fail if 2 or 3 is
missing, and the "one built-in only" size budget fails if a definition is not
pure.

## Stability Policy

See [the stability policy](./website/guide/stability.md) for what is public
API and what may change in minor releases. Any change to the language must
update [docs/language.md](./docs/language.md) and `tests/conformance.test.ts`.
