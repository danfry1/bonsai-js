---
'bonsai-js': minor
---

Literals in a list or map from the source keep their literal types while checking, so they meet an enum or literal parameter wherever they flow: `["a", "b"].map(plan(.))`, `let ks = ["a"]; pick(ks)` and `{k: "a"}.k` now check against `t.enum('a', 'b')`, as the same literals passed inline already did. Rows of one shape join (`[{tier: "a"}, {tier: "b"}]` holds `{ tier: "a" | "b" }`); more than 8 rows of different shapes widen their literals, as before. A program's `type`, `typeOf`, hover and completions still report them as their kinds. Because such data is constant, comparisons it decides now warn, as for other constants: `let cfg = {debug: false}; cfg.debug == true` is `ALWAYS_FALSE`. Diagnostic messages may name the literals.
