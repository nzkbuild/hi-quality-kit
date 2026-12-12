# Lint playbook: build a strict lint pack for a new language or stack

Run this for a `STACKS.md` row marked "Partly" before feature work. The reference result is [`templates/docs/LINT.md`](templates/docs/LINT.md) and [`templates/.oxlintrc.json`](templates/.oxlintrc.json); the new pack goes into the project's `LINT.md`.

## 1. Steps (in order)
| Step | Do |
|---|---|
| 0. Scope | Write down the codebase, its languages, and whether you tighten an existing setup or build a new one. Ask once if unclear. |
| 1. Inventory | Read the manifests, lint configs, tsconfig, CI scripts and git hooks. Note what is installed locally. |
| 2. Baseline | Run the checks that already exist before adding anything, and report their errors apart from the new rules' counts. |
| 3. Catalogue | Get the rule list from the tool itself (`oxlint --rules --format=json`, the package's `configuration_schema.json`, `ruff rule --all`), not from the website. Check each rule's real category there. |
| 4. Check the presets | For each preset named (Airbnb, typescript-eslint, XO, Biome), read its npm publish date and open issues. Take the good rules of a dead preset, not the package. |
| 5. Measure all-on | Turn every category on, run on real code, count per rule (`--format=json` piped to `jq '.diagnostics \| group_by(.code)'`; ruff `--select ALL --statistics`). Run trial configs from inside the project folder: some tools resolve override globs relative to the config file. |
| 6. Classify every rule | Put each rule in one bucket: bug, async/type safety, banned feature, consistency, or noise, with one line on what it prevents. The bug class decides, not the count. |
| 7. Check intent before banning | Sample the hits of any rule you plan to ban; a mass of hits can be a deliberate house convention. |
| 8. Find conflicts and duplicates | The same rule in two plugins, and rules that fight the architecture (barrel files vs module front doors, default exports in config and route files). |
| 9. Write the config | Categories on in full, then picked rules, then `overrides` for tests, config files, scripts and house rules. |
| 10. Prove house rules | A tiny fixture that breaks each house rule and the key type-aware rules; the linter must report each. |
| 11. Cross-check async rules | Run the promise rules in a second engine: zero hits can mean the rule is not running. |
| 12. Re-measure | Numbers in the doc come from the final config, not a draft. |
| 13. Enforce in layers | One `bun run check`, used by the agent hook, the push hook and CI (`LINT.md` §8). |
| 14. Record | One DECISIONS row; pin every new tool version in TRD §3 (the stack table) and `package.json`. Turning a rule off later is a new row. |
| 15. Existing code | New project: everything on, no baseline. Existing project: a per-file baseline that only shrinks. |

## 2. How to decide on a rule
| Keep it on when | Turn it off when |
|---|---|
| It finds a real bug class (lost promise, `any` leak, missed switch case, XSS, coercion) | It is pure taste (`no-ternary`, `sort-keys`, `no-magic-numbers`) |
| It bans an unsafe or old feature | A newer platform made it pointless (`react-in-jsx-scope` since React 17) |
| It makes one way to write a thing, and has an autofix | It duplicates a rule already on in another plugin |
| Few hits, each a real fix | Thousands of hits with no bug behind them (`prefer-readonly-parameter-types`) |
| It encodes a house rule (money, env, logging) | It fights the architecture (barrel files vs module front doors) or the product (`jsx-no-literals` in an English-only app) |

The gate ratchet fails any later loosening, so a new pack starts strict and only gets stricter.
