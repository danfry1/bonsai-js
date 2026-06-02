# bonsai example: feature-flag targeting console

A small but production-shaped app showing how to embed [bonsai](../../README.md) in a
real product. Admins author audience-targeting rules in the UI; a server evaluates
them safely against users. Change a rule and it takes effect on the next request,
with no redeploy.

## What it demonstrates

| bonsai feature | Where |
| --- | --- |
| `validate()` + reference extraction | `web/components/RuleEditor.tsx` (live as you type) |
| `bonsai-js/autocomplete` | same editor, suggestion dropdown |
| `compile()` + per-instance cache | `server/rules-engine.ts` |
| `allowedProperties` + limits (untrusted input) | `server/rules-engine.ts`, surfaced by the "Try to break it" panel |
| async `addContextFunction` enrichment | `lookupTier` in `server/rules-engine.ts` |
| pipe transforms + native lambdas | seed rules in `server/db.ts` |
| one allowlist shared by client and server | `shared/policy.ts` |

## Run it

```bash
# from the repo root, once: build the local bonsai package
bun run build

cd examples/feature-flags
bun install
bun run dev          # API on :8787, UI on :5173
```

Open http://localhost:5173. Pick a flag, toggle Before/After, edit the rule (watch
autocomplete and validation), Save, then switch users in the Live tester.

Run the server tests with `bun test server`.

> In-memory only: rules reset to their seed values when the server restarts.
