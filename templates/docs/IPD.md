# IPD — <product>: implementation plan

Version 0.1 · <date> · Depends on: PRD, DECISIONS, CAPABILITIES, AFD, BSD, DBD, TRD, ARCHITECTURE. Work one task per session. Tick `[x]` only when its "Done when" check passes. Before each phase starts, the full audit (METHOD §6) runs and its findings are fixed.

## Phase 0 — Foundation (deliverable: <one sentence>)
| # | Task | Needs | Done when | Size | |
|---|---|---|---|---|---|
| 0.1 | Scaffold with the TRD §2 command | — | dev server runs | S | [ ] |
| 0.2 | Pin TRD §3 exactly; run hi-quality-kit `init-project.ts`; lint, hooks and CI as `LINT.md` §8. Then clear every finding on the scaffold: fix the code, delete what knip and depcruise show is unused, list each real exception (CSS-only deps, framework-required exports) in `knip.json` with a DECISIONS row | 0.1 | `bun install --frozen-lockfile` and `bun run check` pass in CI | M | [ ] |
| 0.3 | Run `create-verification-skill`: `.omp/skills/verify-<app>/` launches the app from empty data, drives one flow and keeps its evidence | 0.2 | the generated skill ran end to end once; run recorded in `VERIFICATION.md`; 0.1–0.3 ship as one branch and one PR, opened after 0.3 | M | [ ] |

## Estimate (agent effort, not calendar; METHOD §2)
Size: S = one file or a small change, low risk · M = a few files or one flow · L = many files, money, auth or data integrity.
| Phase | Tasks (S / M / L) | Expected tokens | Expected minutes | Owner-only steps |
|---|---|---|---|---|
| 0 | <n> (<s> / <m> / <l>) | <range> | <range>, uncalibrated | <n> |

Start from the budgets per size in hi-quality-kit `rules/hqk-agent-economy.md`. Ranges stay "uncalibrated" until a phase has recorded actuals below; then use its tokens and minutes per size.

## Definition of Done (every task)
Test written first and green · module boundaries clean · no new lint or type warning · reviewed by the review agents of METHOD §2 step 6 · docs updated if behaviour changed · deployed to staging · screens match their frames at 390 and 1440 · actuals recorded below.

Every phase also ends with the stand-in gates (METHOD §5): persona usability, accessibility, performance, copy, visual judge; honesty and trust before release. Results go to `VERIFICATION.md`.

## Progress
| Phase | Task | Size | Minutes | Tokens | Done |
|---|---|---|---|---|---|
