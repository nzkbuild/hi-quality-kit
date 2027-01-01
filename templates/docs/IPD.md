# IPD — <product>: implementation plan

Version 0.1 · <date> · Depends on: PRD, DECISIONS, DBD, TRD. Work one task per session. Tick `[x]` only when its "Done when" check passes.

## Phase 0 — Foundation (deliverable: <one sentence>)
| # | Task | Needs | Done when | Size | |
|---|---|---|---|---|---|
| 0.1 | Scaffold with the TRD §2 command | — | dev server runs | S | [ ] |
| 0.2 | Pin TRD §3 exactly; run `~/hi-quality-kit/scripts/init-project.ts`; lint, hooks and CI as `~/hi-quality-kit/LINT.md` §8; then clear every finding on the scaffold: fix the code, delete what knip and depcruise show is unused, list each real exception (CSS-only deps, framework-required exports) in `knip.json` with a DECISIONS row; React + Vite only: add `if (import.meta.env.DEV) { await import("react-grab"); }` at the top of the entry file (init-project adds the pinned `react-grab`; never run `npx grab init`) | 0.1 | `bun install --frozen-lockfile` and `bun run check` pass in CI | M | [ ] |
| 0.3 | Run `create-verification-skill`: `.omp/skills/verify-<app>/` launches the app from empty data, drives one flow and keeps its evidence | 0.2 | the generated skill ran end to end once; run recorded in `VERIFICATION.md`; 0.1–0.3 ship as one branch and one PR, opened after 0.3 | M | [ ] |

## Phase 1 — First slice online (deliverable: <the one thing a user can do>, working on a test address)
| # | Task | Needs | Done when | Size | |
|---|---|---|---|---|---|
| 1.1 | <design, data and screens for that one thing> | 0.3 | its end-to-end test passes: <test> | M | [ ] |
| 1.2 | Put it on a test address | 1.1 | the owner used it there | S | [ ] |

Each later phase adds one thing a user can do and ends the same way.

## Estimate (agent effort, not calendar; METHOD §2)
Size: S = one file or a small change, low risk · M = a few files or one flow · L = many files, money, auth or data integrity.
| Phase | Tasks (S / M / L) | Expected tokens | Expected minutes | Owner-only steps |
|---|---|---|---|---|
| 0 | <n> (<s> / <m> / <l>) | <range> | <range>, uncalibrated | <n> |

Start from the budgets per size in `~/hi-quality-kit/rules/hqk-core.md`. Ranges stay "uncalibrated" until a phase has recorded actuals below; then use its tokens and minutes per size.

## Definition of Done
Every task: METHOD §2, plus actuals recorded below. Every phase: the phase-end gates of METHOD §5, results in `VERIFICATION.md`.

## Progress
| Phase | Task | Size | Minutes | Tokens | Done |
|---|---|---|---|---|---|
