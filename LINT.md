# Lint stack

The lint config is Ultracite's oxlint preset plus the kit's rules, copied from `templates/` as five kit-managed files: `oxlint.config.ts`, `oxlint.kit.ts`, `oxlint.presets.ts`, `oxlint.project.ts` and `oxfmt.config.ts`. They are pinned in `.omp/kit-lock.json`, the guard refuses edits to them, and any change needs an owner row. `bun x ultracite doctor` checks the setup. What a project tunes lives in the data file `oxlint.project.json` (below). Every rule is on from the first commit. Turning a rule off or raising a limit loosens a gate: an owner DECISIONS row (§6). Why the stack looks this way: `LINT-PLAYBOOK.md`. Section numbers are the old ones, kept so references stay valid.

## 3. House rules
`oxlint.project.json` holds `frameworks`, `ignorePatterns`, `jsPlugins`, `rules` and `overrides`. `init-project.ts` writes `frameworks` once, from the dependencies the way `ultracite init --frameworks` does (react, next, react-native, vitest, jest, playwright and the others Ultracite ships). A project without jest or vitest gets the `jest` preset, because `bun test` files read like Jest's. The kit's rules come after the presets, and `oxlint.config.ts` refuses a project rule that a preset or the kit already sets, so the project can add rules, never replace one.
Add one `overrides` block per project rule, each with a DECISIONS row and a fixture that proves it fires (LINT-PLAYBOOK step 10). Typical ones:
- Money: ban `parseFloat`, `Number.parseFloat` and `.toFixed` in domain code (`eslint/no-restricted-globals`, `eslint/no-restricted-properties`) → money goes through an integer `Money` type.
- UI registry: in screen code, `react/forbid-elements` bans raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<dialog>`, `<table>` → screens use the registered parts only.
- One icon set, dropped libraries: `eslint/no-restricted-imports` with a message naming the replacement.

## 5. Turned off, and why
| Rule | Why |
|---|---|
| `react/react-in-jsx-scope` | Pointless since React 17's JSX transform |
| `typescript/prefer-readonly-parameter-types` | Thousands of hits; fights every React prop and library type |
| `eslint/require-unicode-regexp` | Thousands of hits, no bug class behind it for ASCII codes |
| `eslint/require-await`, `eslint/no-negated-condition` | Duplicates of `typescript/require-await` and `unicorn/no-negated-condition` |
| `typescript/no-unnecessary-condition` | `nursery` in oxlint (unstable, category off) |
| `eslint/no-inline-comments` | Where a comment sits is taste, not a fault |
| react-perf plugin | Memoise after profiling, not by rule |
| `style`: `no-magic-numbers`, `no-ternary`, `sort-keys`, `id-length`, `unicorn/no-null`, `func-style`, `jsx-props-no-spreading` | Taste, not faults. `null` is a real value in SQL and JSON |
| Airbnb taste: `no-plusplus`, `no-continue`, `prefer-destructuring`, `class-methods-use-this`, `no-void`, `one-var`, `vars-on-top`, `import/extensions`, `import/prefer-default-export`, `react/function-component-definition` | Taste or fights the stack: `void` marks a promise handled on purpose; default exports are banned here; `Bundler` resolution needs no extensions |
| `restriction`: `explicit-function-return-type`, `explicit-module-boundary-types` | API and zod types are inferred; writing them by hand repeats the schema |
| `restriction`: `oxc/no-barrel-file` | Each module's `index.ts` is its front door by design |

Tests keep the unsafe-any rules on: tests stay typed.

## 6. Suppressions
- Write `// oxlint-disable-next-line <rule> -- <why>` on the line itself. No file-wide or blanket disables.
- `reportUnusedDisableDirectives: error` removes a suppression once its reason is gone.
- `@ts-ignore` and `@ts-nocheck` are banned; `@ts-expect-error` needs a description.
- The OMP guard hook (`.omp/hooks/pre/guard.ts`) refuses any suppression not in the forms above.
- Gate config only gets stricter. The gate ratchet never runs the project's TS configs, since in the gates job they are pull-request code. It reads `oxlint.project.json` as data, and any change to a kit-managed TS config or the `ultracite` pin needs an owner row. On the project file it fails when a rule is added at a level below `error` or with options, an override relaxes a rule, a rule is removed, a framework preset is added or dropped (a preset can relax a rule for some files), or an ignore or `jsPlugins` entry is added. The ratchet (`.omp/scripts/gate-ratchet.ts`, in `bun run check`) fails on the other gate files when, against the base commit, a rule runs at a lower level (an unset rule runs at its category's level) or its options change, an ignore or allowlist entry is added, a `check` step or hook command is removed, a strict compiler option is turned off or tsconfig `include` narrows, tsconfig `extends`, a CI-run or lifecycle script or any `.github/` file (workflows included) changes, a `gitleaks:allow` comment is added, or a kit-managed file no longer matches `.omp/kit-lock.json`. Loosening passes only with a DECISIONS row naming the file whose Who cell is `owner`, written by the owner; the guard refuses that row from an agent, and the owner writes it with `bun .omp/scripts/approve.ts` (shows the row, asks y/N, commits only `docs/DECISIONS.md`; refuses in agent shells). A kit upgrade is not a loosening where the new `.omp/kit-lock.json` covers it: a gate file it creates, a baseline for a check the same upgrade adds, and a new dev tool at the version the lock pins. It compares the committed HEAD with the base, so locally it sees committed changes only; commit before relying on it. A gate file the PR creates counts as a change. The PR's own `bun run check` can be edited by the PR, so CI also runs the base tree's ratchet in `.github/workflows/gates.yml` (`pull_request_target`, no PR code runs); the GitHub ruleset (METHOD §6, server-side protection) makes that job required. The ratchet makes tampering visible and fails by default; it is not unforgeable.

## 7. Python (only if the project has Python)
ruff, `ruff check` + `ruff format --check`, in `ruff.toml`:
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
Measure on real code before adding project ignores (LINT-PLAYBOOK).

## 8. Where it runs (the single definition; other docs point here)
| When | What |
|---|---|
| Agent edit (OMP) | TypeScript diagnostics from the `tsc` language server in the main session only (`.omp/lsp.json`; subagents run none, `task.enableLsp: false`). The guard hook refuses suppressions not in §6 form and edits to kit-managed files |
| Agent stops (OMP `agent_end`, main session only) | the guard hook runs one check (`bun run check`); on failure one fix turn. It skips the check when the agent's own green run came after its last write or the tree is unchanged since the failed run |
| Commit (`.githooks/pre-commit`, staged files) | `oxfmt --check` · `gitleaks git --pre-commit --staged`; `.githooks/commit-msg`: commitlint (conventional). Lint and types run in `bun run check` and CI, not per commit |
| Push | no local hook: CI is the gate |
| `bun run check` | lint baseline (`oxlint --type-aware --type-check`, fails on any file/rule count above `.omp/baseline.json`, shrinks it when lower) · `oxfmt --check` · `check-types` if the scaffold's does more than `tsc` and `vite build` · `tsc -p .omp` (the guard hook) · dependency-cruiser (folder convention and module edges; ignores the edges in `.omp/depcruise-known.json`) · jscpd (clones not in `.omp/jscpd-baseline.json`) · knip · `gitleaks git` · docs check (`.omp/scripts/docs-check.ts`) · gate ratchet (`.omp/scripts/gate-ratchet.ts`; fails when a baseline grows or the coverage floor drops) |
| CI (every pull request into `staging` or `main`) | `bun run check` · `bun audit` · `bun run coverage` (`bun test --coverage`, held at the `.omp/coverage.json` floor; a gain of a whole point raises the floor as a committed change, made by running `bun run coverage` in the working tree) · build · journeys when the project has them |
| CI `gates` job (`gates.yml`, `pull_request_target`; no PR code runs) | gate ratchet and pipeline gates (`.omp/scripts/gates.ts`) from the base tree, against the PR head |
