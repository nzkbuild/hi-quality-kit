# TRD — <product>

Version 0.1 · <date> · Depends on: PRD, DECISIONS. Stack from `~/hi-quality-kit/STACKS.md` (or a DECISIONS row saying why not). Versions read from the registry on <date> and verified by a scaffold run (VERIFICATION row). Don't upgrade a major version without updating this file first.

## 1. Shape
## 2. Scaffold (exact command)
```bash
<exact scaffold command with pinned version>
```
| Choice | Picked | Why |
|---|---|---|

## 3. Stack (pinned)
| Part | Package | Version |
|---|---|---|
| Runtime | Bun | 1.4.5 |
| Language | typescript | 7.0.2 |
| Lint | oxlint + oxlint-tsgolint | 1.96.0 / 7.0.2009 (`~/hi-quality-kit/LINT.md`) |
| Format | oxfmt | 0.81.0 |
| Module boundaries | dependency-cruiser | 18.9.0 |
| Dead code | knip | 6.51.1 |
| Copy-paste | jscpd | 5.4.3 |
| Commit messages | @commitlint/cli + config-conventional | 21.3.0 |
| Secrets scan | gitleaks | 8.30.1 |
| Unit tests | bun test | 1.4.5 (built in) |

No other runtime dependency without a line in this table.

## 3b. Architecture
Modules, what each owns, and the allowed imports (enforced by `.dependency-cruiser.project.mjs`). Events are facts: past tense, ids only, idempotent handlers.

## 3c. Data and API
Entities and fields, relations, endpoints (request, response, refusal codes), permissions per entity (enforced on the server, not the UI).

## 4. Where state lives
## 5. Infrastructure
## 5b. Volume and load
## 5c. Service levels and alerts
## 5d. Cost
## 5e. Operations
- Deploy: `staging` deploys on merge; `main` takes release PRs only; production deploys with: the exact command or host hook.
- Deploy scripts, required before the production deploy job runs: `package.json` has `deploy`, `verify:live` (drives the live app with `verify-<app>`, exits non-zero on failure) and `rollback`. The deploy job's preflight refuses to deploy without `verify:live` and `rollback`, and without a non-empty `DEPLOY_TOKEN` secret.
- Backup: what, how often, where; restore drilled once.
- Rollback: the exact command, as the `rollback` script.
- Secrets: names only, in the host's secret store.

## 6. Non-functional
Performance budgets for the performance gate (METHOD §5), measured under throttled mobile network and CPU. Defaults are Google's "good" Core Web Vitals thresholds; change them only with a DECISIONS row. Method: Lighthouse CLI mobile preset, 5 runs per route, median; routes: `/` and <the heaviest screen>. Keep the method and routes fixed between releases so each result compares with the last.
| Measure | Budget |
|---|---|
| Largest Contentful Paint | ≤ 2.5 s |
| Interaction to Next Paint | ≤ 200 ms |
| Cumulative Layout Shift | ≤ 0.1 |

## 7. Conventions
