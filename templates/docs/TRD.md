# TRD — <product>

Version 0.1 · <date> · Depends on: PRD, DECISIONS. Versions read from the registry on <date>. Don't upgrade a major version without updating this file first.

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
| Lint | oxlint + oxlint-tsgolint | 1.96.0 / 7.0.2009 (`LINT.md`) |
| Format | oxfmt | 0.81.0 |
| Git hooks | lefthook | 2.2.4 |
| Module boundaries | dependency-cruiser | 18.9.0 |
| Dead code | knip | 6.51.1 |
| Commit messages | @commitlint/cli + config-conventional | 21.3.0 |
| Secrets scan | gitleaks | 8.30.1 |
| Unit tests | vitest | 5.1.2 |

No other runtime dependency without a line in this table.

## 4. Where state lives
## 5. Infrastructure
## 5b. Volume and load
## 5c. Service levels and alerts
## 5d. Cost
## 6. Non-functional
## 7. Conventions
