# Lint playbook: how we built our strict lint stack, and how to do it better

Version 1.0 · For colleagues and AI agents. The result is [`templates/docs/LINT.md`](templates/docs/LINT.md) and [`templates/.oxlintrc.json`](templates/.oxlintrc.json); this file is the method, the mistakes made on the way, and the shorter route to take next time.

## 1. What you get at the end
- One config with every rule on from day one, warnings failing the build, and a written reason for every rule that is off.
- A doc that says what each rule is for, so nobody argues about it twice.
- Numbers: how many problems each rule finds on real code, measured, not guessed.
- One check command used by the agent, the commit hook and CI, so they can't drift apart.

## 2. The better route (do it in this order)
| Step | Do | Why (what we learned) |
|---|---|---|
| 0. Scope | Write down which codebase (existing app, new build, or the agent harness), which languages, and whether you are tightening an existing setup or building your own set | A first request ("strict linting in my omp") was read as "tighten the current app"; the real goal was "our own stack". One question up front saves a full round |
| 1. Inventory | Read the manifests, lint configs, tsconfig, CI scripts and git hooks. Note what is installed locally | Ruff and `node_modules` were missing; the global git hooks named in CLAUDE.md did not exist on this machine |
| 2. Baseline | Run the checks that already exist before adding anything | The branch already had 15 `tsc` errors. Report those separately; don't mix them into the new rules' count |
| 3. Catalogue | Get the rule list from the tool itself: `oxlint --rules --format=json`, the `configuration_schema.json` in the package, `ruff rule --all`. Use the website second | The docs site was unreachable here; the tool's own list is versioned and exact. It also showed that `complexity` is a *restriction* rule, not pedantic, which we had assumed wrong |
| 4. Check the presets | For each preset you are told about (Airbnb, typescript-eslint, XO, Ultracite, Biome), read its npm publish date and open issues | Airbnb's last release is 2021 with no flat-config support. Take its good rules, not the package |
| 5. Measure all-on | Turn every category on, run on real code, count per rule (JSON output + `jq group_by`) | Counts show which rules are noise (thousands of hits, no bug class) and which find real bugs (tens of hits) |
| 6. Classify every rule | Put each rule in one bucket: bug, async/type safety, banned feature, consistency, or noise. Write one line on what it prevents | This is the "what is each rule for" the team asks about. Count alone never decides; the bug class does |
| 7. Check intent before banning | Sample the hits of any rule you plan to ban (`rg` a few lines) | An older app had 232 `console.*` calls; they were a deliberate tagged-logging convention, not mistakes |
| 8. Find conflicts and duplicates | Look for the same rule in two plugins, and rules that fight the architecture | `eslint/require-await` = `typescript/require-await`; `no-duplicate-imports` fights separate `import type` lines; `no-barrel-file` fights each module's public `index.ts`; default exports are required by config and route files |
| 9. Write the config | Categories on in full, then picked rules, then `overrides` for tests, config files, scripts and house rules | Overrides keep tests readable without weakening app code |
| 10. Prove house rules | Make a tiny fixture that breaks each house rule and the key type-aware rules; the linter must report each | Our fixture proved the money rule (`parseFloat`, `toFixed`) and `no-floating-promises` fire |
| 11. Cross-check async rules with a second engine | Run the promise rules in two tools | Biome reported 0 floating promises; oxlint type-aware found 13 floating and 51 misused. "Zero hits" can mean "rule not really running" |
| 12. Re-measure | Run the final config and write the numbers into the doc | Numbers in the doc must come from the final config, not a draft |
| 13. Enforce in layers | One command (`bun run check`) run by the agent hook, the push hook and CI; the commit hook runs the staged-file subset (LINT §8) | An older app had two lint commands with different flags (`--error-on-warnings` in one only) |
| 14. Record | One DECISIONS row; pin every new tool version in the stack table; link the doc from the README | Turning a rule off later is a new decision row, never a quiet edit |
| 15. Existing code | New project: everything on, no baseline. Existing project: a generated per-file baseline that may only shrink, and "touch a file, clean it" | Fixing 5,000 hits in one go is not realistic; a baseline that can grow is not strict |

## 3. How to decide on a rule
| Keep it on when | Turn it off when |
|---|---|
| It finds a real bug class (lost promise, `any` leak, missed switch case, XSS, coercion) | It is pure taste (`no-ternary`, `sort-keys`, `no-magic-numbers`) |
| It bans an unsafe or old feature | A newer platform made it pointless (`react-in-jsx-scope` since React 17) |
| It makes one way to write a thing, and has an autofix | It duplicates a rule already on in another plugin |
| Few hits, each a real fix | Thousands of hits with no bug behind them (`prefer-readonly-parameter-types`: 4,964) |
| It encodes a house rule (money, env, logging) | It fights the architecture (barrel files vs module front doors) or the product (`jsx-no-literals` in an English-only app) |

## 4. Commands that worked (Windows Git Bash and Linux)
```bash
# throwaway install, outside the repo (use one fixed folder: /tmp is not the same between calls on Windows)
d="$LOCALAPPDATA/Temp/oxl"; mkdir -p "$d" && cd "$d" && npm init -y >/dev/null
npm i -D oxlint@1.96.0 oxlint-tsgolint@7.0.2009

# the full rule catalogue, with category, plugin and type_aware flag
npx oxlint --rules --format=json > rules.json
jq -r '.[] | [.scope,.category] | @tsv' rules.json | sort | uniq -c

# per-rule counts on real code (oxlint installed outside the project needs the tsgolint path)
export OXLINT_TSGOLINT_PATH="$d/node_modules/@oxlint-tsgolint/win32-x64/tsgolint.exe"
cd <project>; "$d/node_modules/.bin/oxlint" -c <config> --format=json src > "$d/out.json"
jq -r '.diagnostics | group_by(.code) | map([length, .[0].code]) | sort_by(-.[0]) | .[] | @tsv' "$d/out.json"

# Python: throwaway ruff, everything on, counts per rule
python -m pip install --target "$d/ruff" ruff==0.17.6
"$d/ruff/bin/ruff" check . --select ALL --statistics

# extra tsc flags, one at a time (subtract the baseline count)
npx tsc -p tsconfig.json --noEmit --exactOptionalPropertyTypes true | grep -c 'error TS'

# npm facts for a preset: latest version, publish date, peer deps
curl -s https://registry.npmjs.org/eslint-config-airbnb | jq -r '.["dist-tags"].latest as $v | $v, .time[$v]'
```
Delete the throwaway folders at the end.

## 5. Traps we hit
- **`/tmp` on Windows** pointed to a different folder in each shell call; files written there were "missing" next call. Use one fixed folder.
- **Trial config in another folder:** Biome resolves `overrides` globs relative to the config file, so a trial config in a temp folder silently skipped all overrides and inflated counts. Keep trial configs inside the project (git-ignored) or run with `cwd` = config folder.
- **Type-aware oxlint outside the project** fails with "Failed to find type-aware linter executable"; set `OXLINT_TSGOLINT_PATH`.
- **Category assumptions:** check `rules.json` before writing "this comes from pedantic". `complexity` is restriction, so it must be turned on by name.
- **Docs site down:** the tool's own `--rules` output and JSON schema were enough and more exact.
- **Pre-existing errors:** count them first, or every new-rule number is off by that much.
- **omp agent:** language servers are found only by marker files in the folder omp starts in. With `biome.json` and `tsconfig.json` under `frontend/`, omp had no language server at all. Add `.omp/lsp.json` and set `lsp.diagnosticsOnEdit: true`.
- **Git hooks:** setting `core.hooksPath` in the repo replaces a global hooks path (and its pre-push build check). Chain from the existing hook instead.

## 6. Enforcement layers
What runs at each stage (agent edit, agent stop, commit, push, `bun run check`, CI) is defined once in [LINT.md §8](templates/docs/LINT.md#8-where-it-runs-the-single-definition-other-docs-point-here). The OMP guard hook (`templates/.omp/hooks/pre/guard.ts`) re-runs the check when the agent is about to stop until it passes (cap at 3). The gate ratchet fails any change that loosens the config, so a new pack starts strict and only gets stricter.

A project type marked "Partly" in [STACKS.md](STACKS.md) needs this playbook run for its missing language before feature work; the result becomes that type's lint pack.

## 7. Prompt for an OMP agent
Paste this, with the scope filled in:

```
Build a strict lint stack for <repo/path>, languages <TS/React, Python, ...>, goal <own set | tighten existing>.
Follow hi-quality-kit LINT-PLAYBOOK.md steps 0-15 in order. Rules:
- Get the rule catalogue from the tool itself (oxlint --rules --format=json, config schema, ruff rule --all).
- Measure every category on real code and report counts per rule before deciding.
- Every rule kept gets one line saying what it prevents; every rule off gets a reason.
- Prove each house rule and the type-aware promise rules with a fixture file.
- Final numbers must come from the final config. Pin every tool version.
- Do not commit; list changed files, checks run, and what was not verified.
Reference result: hi-quality-kit templates/docs/LINT.md and templates/.oxlintrc.json.
```

## 8. Still open
- Run knip, commitlint and gitleaks on the first scaffold; check each one fires on a fixture.
- Measure ruff on the project's real Python before adding project-level ignores.
- The React Compiler rules in oxlint are new; watch them for false positives on the first screens.
