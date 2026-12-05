# IPD — <product>: implementation plan

Version 0.1 · <date> · Depends on: PRD, DECISIONS, CAPABILITIES, AFD, BSD, DBD, TRD, ARCHITECTURE. Work one task per session. Tick `[x]` only when its "Done when" check passes. Before each phase starts, the full audit (METHOD §6) runs and its findings are fixed.

## Phase 0 — Foundation (deliverable: <one sentence>)
| # | Task | Needs | Done when | |
|---|---|---|---|---|
| 0.1 | Scaffold with the TRD §2 command | — | dev server runs; `bun run check` clean | [ ] |
| 0.2 | Pin TRD §3 exactly; run hi-quality-kit `init-project.ts`; lint, hooks and CI as `LINT.md` §8. Then clear every finding on the scaffold: fix the code, delete what knip and depcruise show is unused, list each real exception (CSS-only deps, framework-required exports) in `knip.json` with a DECISIONS row | 0.1 | `bun install --frozen-lockfile` and `bun run check` pass in CI | [ ] |

## Timeline and effort
## Definition of Done (every task)
Test written first and green · module boundaries clean · no new lint or type warning · reviewed (money, auth, permissions, data integrity by a second person or a review agent) · docs updated if behaviour changed · deployed to staging · progress ticked.

## Progress
| Phase | Tasks | Done |
|---|---|---|
