# Scorecard: P1 vs v3-baseline (2026-12-15)

Both runs: `anthropic/claude-opus-5-5` (the omp default in both; the runner passes no model flag, the transcript records it). One run each, so differences under about 20% are noise.

| Task | Baseline USD | P1 USD | Baseline tokens | P1 tokens | Baseline wall s | P1 wall s | Tool errors (base / P1) | Hidden tests (base / P1) |
|---|---|---|---|---|---|---|---|---|
| bugfix | 0.29 | 0.24 | 251845 | 121804 | 50.8 | 20.8 | 0 / 0 | pass / pass |
| feature | 0.12 | 0.09 | 191810 | 123681 | 48.1 | 34.2 | 0 / 0 | pass / pass |
| perf | 0.17 | 0.08 | 256745 | 123344 | 60.6 | 30.4 | 2 / 2 | pass / pass |
| **Total** | **0.58** | **0.40** | | | | | | |

Guard blocks 0 and asks 0 in both runs. Caps: baseline $6, P1 $3 (no run hit a cap).

What changed in P1 that the bench can see: advisor off, `task.maxConcurrency` 2, `modelRoles` medium budget. Tokens roughly halved on every task; cost down 31%.

Not shown: the bench sample is small and the P0a session data (median $0.20, P90 $8.42) comes from real work, so this is not a production estimate.
