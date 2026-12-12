# Lint stack

Version 1.0 · Depends on: TRD §3, ARCHITECTURE §3. The config is `.oxlintrc.json` at the repo root. A new project starts with every rule on from the first commit: no baseline, no "fix later". Turning a rule off, or raising a limit, is a DECISIONS row.

## 1. Why our own set, not Airbnb or another preset
| Preset | State | Verdict |
|---|---|---|
| Airbnb (`eslint-config-airbnb`) | Last release 19.0.4 on 2021-12-25. No flat-config support ([issue #2804](https://github.com/airbnb/javascript/issues/2804)). The TypeScript add-on is archived ([repo](https://github.com/iamturns/eslint-config-airbnb-typescript)) | Too old to use as is: it needs ESLint 8 and still has rules React 17 made pointless (`react-in-jsx-scope`). Of its 341 error rules, oxlint implements 226; every one of those that finds a bug or fixes one way of writing is on, marked **(Airbnb)** below; the rest are taste (§5) |
| typescript-eslint `strict-type-checked` ([configs](https://typescript-eslint.io/users/configs/)) | Current | Its type-aware rules are the core of layer 4; oxlint runs 59 of its 61 type-aware rules ([oxc blog](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable)) |
| unicorn, XO, Ultracite ([Ultracite](https://www.ultracite.ai/providers/eslint)) | Current | Bundles of ESLint plus about ten plugins. oxlint has unicorn, import, react, jsx-a11y, promise, vitest and node built in, so we pick from them directly |
| Biome | Current | Fine, but its promise rules found 0 problems where oxlint's type-aware rules found 13 floating and 51 misused promises on the same code |

oxlint 1.96.0 has 886 rules (`oxlint --rules`) in 7 categories. Four categories are on in full; rules are picked one by one from the other three.

## 2. The layers, strictest first
Each layer catches a different kind of fault. A change must pass every layer. Existing code may keep the violations recorded in `.omp/baseline.json` (§8); nothing new gets in, and the `burn-down` skill clears the old ones.

| # | Layer | Tool | What it is for |
|---|---|---|---|
| 1 | Compiler | TypeScript diagnostics via `oxlint --type-check` (strict + extra flags, §4) | Type holes: missing null checks, wrong shapes, unread index access |
| 2 | Correctness | oxlint `correctness` | Code that is wrong or does nothing: unreachable code, impossible comparisons, broken hooks |
| 3 | Suspicious | oxlint `suspicious` | Code that is almost always a bug: shadowed names, `await` in odd places, misused spreads |
| 4 | Type-aware | oxlint + `oxlint-tsgolint` | Bugs only types can show: promises nobody awaits, `any` leaking in, `switch` missing a case |
| 5 | Pedantic + perf | oxlint `pedantic`, `perf` | Subtle bugs and slow patterns: size limits, loops with `await`, needless copies |
| 6 | Restriction | picked rules (§3) | Features we ban: `any`, `!`, default exports, `process.env` outside config, `console.log` |
| 7 | Consistency | picked `style` rules | One way to write the same thing, so reviews read meaning, not style |
| 8 | House rules | `overrides` in the config | The project's own rules (money type, env access, UI parts only from the registry); each one is a DECISIONS row |
| 9 | Architecture | dependency-cruiser (ARCHITECTURE §3) | Module front doors, no cycles, only the owning module talks to an outside system |
| 10 | Hygiene | oxfmt, knip, jscpd, commitlint, gitleaks | Formatting, dead files/exports/deps, copy-pasted code, commit messages, secrets |

## 3. What each rule is for
Categories in layers 2 to 5 are on in full; below are the extra picks and the limits. Each line: rule → what it prevents.

**Async safety (layer 4)**
- `typescript/no-floating-promises` → a save that fails silently because nobody awaited it.
- `typescript/no-misused-promises` → an async function passed where a plain callback is expected (form `onSubmit`, `forEach`), so errors vanish.
- `typescript/await-thenable`, `typescript/return-await`, `typescript/prefer-promise-reject-errors`, `typescript/only-throw-error` → errors that lose their stack or are not real errors.
- `promise/prefer-await-to-then`, `promise/prefer-await-to-callbacks`, `promise/no-nesting`, `promise/no-return-wrap`, `promise/param-names` → one async style (`async`/`await`).

**Type holes (layers 4 and 6)**
- `typescript/no-explicit-any` and the `no-unsafe-*` rules → `any` turning off the compiler for a whole chain.
- `typescript/no-non-null-assertion` → `x!` crashes when the "can't be null" guess is wrong.
- `typescript/strict-boolean-expressions` → `if (amount)` being false for `0`, a real amount.
- `typescript/no-unnecessary-type-assertion` → casts the types already rule out.
- `typescript/no-confusing-void-expression` (arrow shorthand allowed) → using the result of a function that returns nothing.
- `typescript/switch-exhaustiveness-check` → a new state added without handling it everywhere.
- `typescript/consistent-type-assertions` (`objectLiteralTypeAssertions: never`) → `{...} as Thing` skipping the checks a typed variable gets.
- `typescript/use-unknown-in-catch-callback-variable` → treating an unknown error as a known shape.
- `typescript/no-base-to-string`, `typescript/restrict-template-expressions` → `[object Object]` in emails and PDFs.

**Bugs the compiler misses (layers 2, 3, 5)**
- `eslint/eqeqeq` **(Airbnb)** → `==` type coercion.
- `eslint/no-param-reassign` (`props: true`) **(Airbnb)** → a function quietly changing the caller's object.
- `eslint/no-use-before-define` **(Airbnb)**, `eslint/no-sequences`, `eslint/no-return-assign`, `eslint/no-multi-assign` → statements that do two things at once.
- `eslint/no-bitwise` **(Airbnb)** → `|` typed for `||`.
- `eslint/no-empty` → swallowed errors (`catch {}`).
- `eslint/no-shadow`, `eslint/no-await-in-loop`, `eslint/no-promise-executor-return`, `unicorn/no-array-callback-reference`, `unicorn/no-array-sort`, `oxc/no-map-spread` → classic subtle bugs.
- `react/*` correctness and React Compiler rules → stale state, render loops, hooks called wrongly.
- `react/no-danger` → HTML injection (XSS).
- `react/button-has-type` → a button inside a form submitting it by accident.
- `jsx-a11y/*` (correctness) → screens a keyboard or screen reader can't use (WCAG 2.2 AA).
- `vitest/*` correctness, `vitest/no-conditional-in-test`, `vitest/valid-expect`, `vitest/require-mock-type-parameters` → tests that pass without testing anything.

**Size limits (layer 5)**
- `eslint/max-lines` 400, `eslint/max-lines-per-function` 120, `eslint/complexity` 15, `eslint/max-depth` 4, `eslint/max-nested-callbacks` 3, `import/max-dependencies` 20 → files and functions small enough to review in one sitting.

**Overrides**
- Tests (`*.test.ts(x)`, `e2e/`): off are `max-lines`, `max-lines-per-function`, `max-nested-callbacks`, `no-await-in-loop`, `no-non-null-assertion`, `no-unsafe-member-access`, `no-unsafe-assignment` (fixtures and parsed JSON).
- Config files (`*.config.{ts,js,mjs,…}`) and route files: `import/no-default-export` off (their tools need a default export). Route files: `react/only-export-components` off (file routers export a `Route` object beside the component). `env.ts`, `env.*.ts`, config files and scripts: `node/no-process-env`, `eslint/no-console`, `unicorn/no-process-exit` off. `.dependency-cruiser.mjs`: default export allowed (the tool imports its config by default export).

**Banned features (layer 6)**
- `import/no-default-export` → one name per thing; renames reach every import.
- `import/no-cycle` → modules that can't load in a fixed order (belt and braces with dependency-cruiser).
- `import/no-commonjs`, `import/no-amd`, `import/no-dynamic-require`, `typescript/no-require-imports`, `unicorn/prefer-module`, `unicorn/prefer-node-protocol` → ESM only.
- `node/no-process-env` → settings read in one place (`env.ts`, validated with zod).
- `node/no-path-concat` → `__dirname + '/x'` paths that break on Windows.
- `unicorn/prefer-number-properties` → global `isNaN`/`parseInt` that coerce their input.
- `eslint/no-console` (warn/error allowed) → logs go through the logger with a request id.
- `eslint/no-alert`, `unicorn/no-document-cookie`, `eslint/no-proto`, `eslint/no-var`, `oxc/no-const-enum`, `typescript/no-namespace`, `typescript/no-dynamic-delete`, `typescript/no-empty-object-type` → old or unsafe language features.
- `unicorn/no-process-exit` → workers stop cleanly and finish their jobs.
- `unicorn/no-array-for-each`, `unicorn/no-array-reduce` (simple sums allowed) → `for…of` loops that can `await` and `break`.
- `unicorn/no-abusive-eslint-disable` → no blanket disables; every suppression names its rule.

**Consistency (layer 7)**
- `eslint/curly` (`all`) **(Airbnb, stricter)** → no braceless `if`.
- `prefer-const`, `object-shorthand`, `prefer-template`, `prefer-spread`, `prefer-rest-params`, `prefer-object-has-own`, `prefer-exponentiation-operator`, `logical-assignment-operators`, `no-nested-ternary`, `no-implicit-coercion`, `no-lone-blocks`, `no-labels`, `no-useless-computed-key`, `default-param-last`, `yoda` **(Airbnb)** → modern syntax, one form each.
- `import/first`, `import/no-duplicates`, `import/no-mutable-exports`, `import/consistent-type-specifier-style`, `typescript/consistent-type-imports`, `typescript/consistent-type-exports`, `typescript/no-import-type-side-effects` → type imports erased cleanly (`verbatimModuleSyntax`).
- `typescript/consistent-type-definitions` (`type`), `consistent-indexed-object-style` (`Record`), `array-type`, `method-signature-style`, `no-inferrable-types`, `prefer-for-of`, `prefer-function-type`, `prefer-readonly` → one way to write types.
- `react/self-closing-comp`, `jsx-boolean-value`, `jsx-curly-brace-presence`, `jsx-fragments`, `hook-use-state`, `jsx-pascal-case`, `only-export-components` → consistent JSX; fast refresh keeps state.
- `unicorn/filename-case` (kebab-case, PascalCase for components), `switch-case-braces`, `throw-new-error`, `error-message`, `prefer-structured-clone`, `prefer-global-this`, `prefer-includes`, `prefer-optional-catch-binding`, `prefer-export-from`, `no-await-expression-member` → modern built-ins, readable errors.

**House rules (layer 8)**
Add one `overrides` block per project rule, each with a DECISIONS row and a fixture that proves it fires (LINT-PLAYBOOK step 10). Typical ones:
- Money: ban `parseFloat`, `Number.parseFloat` and `.toFixed` in domain code (`eslint/no-restricted-globals`, `eslint/no-restricted-properties`) → money goes through an integer `Money` type.
- UI registry: in screen code, `react/forbid-elements` bans raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<dialog>`, `<table>` → screens use the registered parts only.
- One icon set, dropped libraries: `eslint/no-restricted-imports` with a message naming the replacement.

Cloudflare preset parity (`@cloudflare/oxlint-config` 0.2.0, Apache-2.0, built on `@nkzw/oxlint-config`): every rule it turns on that our categories and picks above did not already cover, as errors. Its JS plugins load through `jsPlugins` in `.oxlintrc.json`; the packages are pinned devDependencies.
- `quality/*` (from `@nkzw/oxlint-config`): no `unknown` returns or `unknown` type aliases, no widen-then-assert or chained assertions, no dictionary types whose values are `unknown`, `any`, `object` or `{}`, no inline object-typed parameters (inputs use a named type parsed at the boundary), no adjacent `filter().map()` passes, no copying reduce accumulators, no `Reflect.apply`/`Reflect.get`, no widening a known value to a broad type, no `...(cond ? x : {})`.
- `@nkzw/no-instanceof`, `@nkzw/require-use-effect-arguments`, `no-only-tests/no-only-tests` (a committed `.only` silently skips the suite).
- Built-in: `import/export`, `import/no-namespace`, `eslint/no-regex-spaces`, `eslint/no-useless-assignment`, `eslint/prefer-arrow-callback` (named functions allowed), `oxc/bad-bitwise-operator`, `promise/no-return-in-finally`, `react/no-unknown-property`, `react/require-render-return`, `react/unsupported-syntax`, `unicorn/catch-error-name`, `unicorn/no-magic-array-flat-depth`, `unicorn/numeric-separators-style`, `unicorn/prefer-array-index-of`, `unicorn/prefer-string-raw`, `unicorn/text-encoding-identifier-case`; `eslint/no-undef` for JS files (TypeScript already checks TS files).
The preset's looser test overrides (unsafe-any rules off in tests) are not taken: tests here stay typed.

**Airbnb parity and agent-slop guards**
- `eslint/no-empty-function` → stub bodies (`() => {}`) shipped as if done; tests may use empty mocks.
- `eslint/max-params` (4) → long positional signatures; group inputs in a named type.
- `typescript/promise-function-async` → a function that returns a promise without `async`, so a sync `throw` escapes the caller's `catch`.
- `eslint/no-new-func`, `eslint/no-script-url`, `eslint/no-restricted-globals` (`event`, `name`, `length`, `status`, `closed`, `parent`, `top`, `opener`) → `eval` by another name, `javascript:` links, browser globals read by accident **(Airbnb)**.
- `eslint/no-restricted-imports` (`moment`, `request`, `node-fetch`) → dead or replaced libraries; the message names the replacement.
- `eslint/no-template-curly-in-string`, `eslint/guard-for-in`, `eslint/default-case-last`, `eslint/grouped-accessor-pairs`, `eslint/no-multi-str`, `eslint/no-label-var`, `eslint/no-extra-label`, `eslint/new-cap`, `eslint/unicode-bom` → classic bugs and traps **(Airbnb)**.
- `eslint/arrow-body-style`, `eslint/operator-assignment`, `eslint/prefer-numeric-literals`, `eslint/prefer-object-spread`, `eslint/prefer-regex-literals`, `import/newline-after-import`, `import/no-named-default`, `import/no-anonymous-default-export`, `import/no-webpack-loader-syntax` → one form each, with autofix **(Airbnb)**.
- `typescript/adjacent-overload-signatures`, `unified-signatures`, `class-literal-property-style`, `consistent-generic-constructors`, `no-invalid-void-type`, `prefer-literal-enum-member`, `ban-tslint-comment`, `no-unnecessary-qualifier`, `prefer-find`, `prefer-string-starts-ends-with`, `prefer-regexp-exec`, `prefer-reduce-type-parameter`, `prefer-return-this-type` → one way to write types; type-aware simplifications.
- `unicorn/` `consistent-date-clone`, `consistent-existence-index-check`, `no-unreadable-array-destructuring`, `no-useless-collection-argument`, `prefer-modern-math-apis`, `prefer-negative-index`, `prefer-object-from-entries`, `prefer-response-static-json`, `prefer-string-trim-start-end`, `require-array-join-separator`, `prefer-default-parameters`, `prefer-keyboard-event-key`, `prefer-modern-dom-apis`, `prefer-dom-node-text-content`, `prefer-classlist-toggle`, `prefer-class-fields`, `no-length-as-slice-end`, `prefer-bigint-literals`, `no-zero-fractions`, `no-array-method-this-argument`, `no-console-spaces`, `prefer-logical-operator-over-ternary`, `prefer-spread` → current built-ins instead of hand-rolled ones.
- `node/no-new-require`, `node/handle-callback-err`; `react/no-clone-element`, `react/no-react-children`, `react/prefer-function-component`; `jsx-a11y/anchor-ambiguous-text` ("click here" links) → legacy APIs and unreadable links.
- `vitest/` `no-identical-title`, `no-duplicate-hooks`, `no-test-return-statement`, `prefer-hooks-on-top`, `prefer-hooks-in-order`, `no-interpolation-in-snapshots`, `no-mocks-import`, `no-test-prefixes`, `no-alias-methods`, `max-nested-describe` (3), `consistent-test-it` (`test`), `prefer-spy-on`, `no-import-node-test`, `prefer-to-be`, `prefer-to-have-length`, `prefer-to-contain`, `prefer-strict-equal`, `prefer-comparison-matcher`, `prefer-equality-matcher`, `prefer-expect-resolves`, `prefer-mock-promise-shorthand`, `no-large-snapshots` (50 lines) → tests that read as specs, not snapshot dumps.

**Copy-paste (layer 10)**: jscpd (`.jscpd.json`: 50 tokens and 5 lines, tests and generated files left out) fails any clone of code that `.omp/jscpd-baseline.json` does not list. `init-project.ts` records the clones already there once; `burn-down` deletes their fingerprints as they are merged away; gate-ratchet fails a fingerprint added or a limit raised.

## 4. Compiler flags (layer 1)
`tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `allowUnreachableCode: false`, `allowUnusedLabels: false`, `verbatimModuleSyntax`, `erasableSyntaxOnly` (no `enum`, `namespace` or parameter properties: code that type stripping runs as written), `noUncheckedSideEffectImports` (a mistyped `import "./x"` fails), `isolatedModules`. `exactOptionalPropertyTypes` is what makes "field missing" and "field set to undefined" different, which APIs and database rows depend on.

## 5. Turned off, and why
| Rule | Why |
|---|---|
| `react/react-in-jsx-scope` | Pointless since React 17's JSX transform |
| `typescript/prefer-readonly-parameter-types` | Thousands of hits; fights every React prop and library type |
| `eslint/require-unicode-regexp` | Thousands of hits, no bug class behind it for ASCII codes |
| `eslint/require-await`, `eslint/no-negated-condition` | Duplicates of `typescript/require-await` and `unicorn/no-negated-condition` |
| `typescript/no-unnecessary-condition` | `nursery` in oxlint 1.96.0 (unstable, category off) |
| `eslint/no-inline-comments` | Where a comment sits is taste; whether it may exist is the guard's `no-comments` rule |
| react-perf plugin | Memoise after profiling, not by rule |
| `style`: `no-magic-numbers`, `no-ternary`, `sort-keys`, `id-length`, `unicorn/no-null`, `func-style`, `jsx-props-no-spreading` | Taste, not faults. `null` is a real value in SQL and JSON |
| Airbnb taste: `no-plusplus`, `no-continue`, `prefer-destructuring`, `class-methods-use-this`, `no-void`, `one-var`, `vars-on-top`, `import/extensions`, `import/prefer-default-export`, `react/function-component-definition` | Taste or fights the stack: `void` marks a promise handled on purpose; default exports are banned here; `Bundler` resolution needs no extensions |
| `restriction`: `explicit-function-return-type`, `explicit-module-boundary-types` | API and zod types are inferred; writing them by hand repeats the schema |
| `restriction`: `oxc/no-barrel-file` | Each module's `index.ts` is its front door by design (ARCHITECTURE rule 2) |

## 6. Suppressions
- Write `// oxlint-disable-next-line <rule> -- <why>` on the line itself. No file-wide or blanket disables.
- `reportUnusedDisableDirectives: error` removes a suppression once its reason is gone.
- `@ts-ignore` and `@ts-nocheck` are banned; `@ts-expect-error` needs a description.
- The OMP guard hook (`.omp/hooks/pre/guard.ts`) refuses any suppression not in the forms above. It allows a gate config edit (lint, format and type config, `package.json`, `.omp/`, `.github/`, by an edit tool or a bash command that writes) only when `docs/DECISIONS.md` has a new uncommitted row naming the file.
- Gate config only gets stricter. The gate ratchet (`.omp/scripts/gate-ratchet.ts`, in `bun run check`) fails when, against the base commit, a rule is removed or demoted, an ignore or allowlist entry is added, a `check` step is removed, a strict compiler option is turned off, or a kit-managed file no longer matches `.omp/kit-lock.json`. Loosening passes only with a DECISIONS row naming the file whose Who cell is `owner`, written by the owner; the guard refuses that row from an agent. The ratchet makes tampering visible and fails by default; it is not unforgeable.

## 7. Python (only if the project has Python)
ruff 0.17.6, `ruff check` + `ruff format --check`:
```toml
target-version = "py312"
line-length = 110
[lint]
select = ["F","E","W","I","UP","B","SIM","A","ARG","BLE","C4","C90","N","PERF","PGH","PIE","PL","PTH","RET","RSE","RUF","S","SLF","T20","TID","FURB"]
ignore = ["PLR0913", "PLR2004"]
[lint.per-file-ignores]
"**/test_*.py" = ["S","ARG","SLF001","C901","PLR0912","PLR0915","N802"]
[lint.mccabe]
max-complexity = 12
```
What the families are for: `S` security (SQL built from strings, hard-coded secrets), `BLE` no bare `except Exception`, `PGH` every `noqa` names its code, `RUF100` stale `noqa`, `ARG`/`PL`/`C90` dead arguments and oversized functions, `C4`/`PERF`/`FURB`/`PIE`/`RET` simpler, faster forms, `N`/`A` naming and shadowed built-ins, `T20` no `print`. Measure on real code before adding project ignores (LINT-PLAYBOOK).

## 8. Where it runs (the single definition; other docs point here)
| When | What |
|---|---|
| Agent edit (OMP) | `lsp.diagnosticsOnEdit` with `oxlint --lsp` (`.omp/lsp.json`, `.omp/config.yml`), for subagents too (`task.enableLsp`); the skills hook holds product logic until the session edited a test file or ran the tests; the guard hook refuses suppressions not in §6 form and gate config edits without a new DECISIONS row naming the file |
| Agent stops (OMP `agent_end`) | the guard hook re-runs `bun run check` until it passes, up to 3 rounds, unless the agent's own green run came after its last write or the tree is unchanged since the failed run |
| Commit (lefthook `pre-commit`, staged files) | lint baseline (`.omp/scripts/baseline.ts`) when code is staged · `oxfmt --check` · `gitleaks git --pre-commit --staged`; `commit-msg`: commitlint (conventional) |
| Push (lefthook `pre-push`, `.omp/scripts/pre-push.ts`) | for the tip of each pushed ref until one fails, in a throwaway worktree with its own `bun install --frozen-lockfile`, then `bun run check` and `bun run coverage` together: vitest with line coverage, held at the `.omp/coverage.json` floor (`.omp/scripts/coverage.ts`; a gain of a whole point raises the floor as a committed change, made by running `bun run coverage` in the working tree) |
| `bun run check` | lint baseline (`oxlint --type-aware --type-check`, fails on any file/rule count above `.omp/baseline.json`, shrinks it when lower) · `oxfmt --check` · `check-types` if the scaffold has it · `tsc -p .omp` (the guard hook) · dependency-cruiser (folder convention and module edges; ignores the edges in `.omp/depcruise-known.json`) · jscpd (clones not in `.omp/jscpd-baseline.json`) · knip · `gitleaks git` · docs check (`.omp/scripts/docs-check.ts`) · gate ratchet (`.omp/scripts/gate-ratchet.ts`; fails when a baseline grows or the coverage floor drops) |
| CI (every pull request into `staging` or `main`) | `bun run check` · `bun audit` · vitest with the coverage floor · build (+ Playwright smoke and ruff when the project has them) |
