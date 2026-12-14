# Context benchmark: what the code-intelligence tools add

Measured with `bun scripts/bench-context.ts` (raw per-run JSON: `evidence/bench-context/2026-12-14T03-41-37-874Z.json`).
All numbers below come from that file. Nothing is estimated.

## Setup

- Fixture: `tests/fixtures/bench-context/`, a 27-file TypeScript project (`shopfront`, five modules under `src/modules/`, tests beside code, `docs/architecture.md`, `db/schema.sql`). Each run gets a fresh copy in a temp git repo, committed, with its indexes built beforehand.
- Model: `anthropic/claude-sonnet-5-5:low` (the kit's `task` role), headless `omp -p --mode json --no-session`, one OMP profile per configuration (`bc-base`, `bc-cbm`, `bc-cbm-cg`, `bc-all`; no kit plugins, only the MCP entries below).
- Configurations:
  1. `base`: no code-intel MCP, no graph CLI on `PATH`; the fixture's `AGENTS.md` says grep/read only.
  2. `cbm`: codebase-memory-mcp 0.13.0 (indexed first).
  3. `cbm-cg`: cbm + codegraph 1.6.7 MCP (`codegraph init -y` first).
  4. `all`: cbm + codegraph + graphify 0.9.130 CLI on `PATH` (`graphify update .` first, `GRAPH_REPORT.md` present, `graphify` skill installed in the profile). graphify-mcp is not registered.
- Configurations 2-4 get the kit's "Code Intelligence & CLI Routing" section in the fixture's `AGENTS.md` (the bullet about the guarded main session is dropped), and the prompt tells the agent to follow it.
- 5 tasks, 2 repetitions each, 4 configurations: 40 runs, 4 in parallel. Pass = every expected name appears in the final answer and no forbidden name does (word-boundary match).
- "in" = input + cache read + cache write tokens summed over every model turn. Cost is the provider-reported cost of the run (cold cache: the first request writes the cache).
- Index time per repo copy, from the same JSON: cbm 2.2 to 7.6 s (30 copies), codegraph 2.4 to 5.0 s (20), graphify 1.6 to 2.5 s (10).

## Result (median over the 10 runs of each configuration)

| config | tokens in | tokens out | tool calls | seconds | cost $ | pass |
|---|---|---|---|---|---|---|
| base | 147683 | 723 | 6 | 21 | 0.036 | 10/10 |
| cbm | 174366 | 955 | 6 | 25 | 0.073 | 10/10 |
| cbm-cg | 129903 | 1014 | 3 | 21 | 0.100 | 10/10 |
| all | 128927 | 901 | 3 | 17 | 0.097 | 10/10 |

Graph-tool use across all 40 runs: `mcp__codegraph_explore` 18 calls (15 in `cbm-cg`, 3 in `all`); codebase-memory tools 0 calls; `graphify` 0 calls. The agents reached for `grep`/`rg`/`read` first in every configuration.

## Per task (median of 2: tokens in / out, calls, seconds; all 2/2 pass)

| task | base | cbm | cbm-cg | all |
|---|---|---|---|---|
| callers of `chargeCustomer` | 147683 / 586, 5.5, 19 | 174393 / 572, 5.5, 28 | 156617 / 468, 4, 25.5 | 193281 / 565, 5.5, 17 |
| impact of changing `reserveStock` | 178527 / 1623, 10, 23 | 238725 / 1746, 7, 25 | 194822 / 1349, 5, 23.5 | 193889 / 1305, 5, 22.5 |
| explain module `billing` | 198078 / 1436, 11, 19.5 | 174563 / 1220, 6, 21 | 129903 / 1208, 3, 19.5 | 128115 / 939, 3, 24 |
| tests calling `recordEntry` | 97260 / 224, 3, 21 | 114986 / 245, 3, 29.5 | 124116 / 224, 3, 15.5 | 126735 / 224, 3, 13.5 |
| table holding stock levels | 98811 / 723, 3, 21 | 145856 / 955, 5.5, 18 | 157386 / 1035, 5.5, 20.5 | 128927 / 977, 3, 16 |

## Notes

- Fixed cost: each registered MCP enlarges the system prompt. On the cheapest task (`tests`), cache-write tokens were 2.8k (base), 10.6k (cbm), 15.1k (cbm-cg), 17.0k (all). That is why `base` has the lowest cost on small tasks.
- Where codegraph paid off: tasks that need several lookups. `module` fell from 11 calls (base) to 3, `impact` from 10 to 5, tokens in on `module` from 198k to 130k. On one-lookup tasks (`tests`, `table`) every configuration needs about 3 calls and the larger prompt only costs.
- cbm alone (config 2) did not reduce calls (6 vs 6), raised tokens in (174k vs 148k) and doubled cost; the agent never called a cbm tool.
- graphify (config 4 vs 3): tokens in 128.9k vs 129.9k, calls 3 vs 3, no `graphify` call, slightly lower seconds (17 vs 21, within noise). No evidence for or against it here.
- One earlier full run was discarded because the `bc-cbm-cg` profile had no credentials (10 runs exited with an error) and the `table` task wrongly failed answers that correctly mentioned indirect callers; the task's forbidden names were changed and all 40 runs repeated.

## Decision

- No change to the default MCP registration.
  - codegraph MCP: kept enabled. It halved the median tool calls and cut tokens in against `base` (130k vs 148k) at equal pass rate.
  - codebase-memory MCP: not disabled, although it showed no gain here (0 calls, +8k prompt tokens). This fixture has 27 files, where `grep` is enough, and codebase-memory is the only graph tool the kit's main-session guard lets through (codegraph and the `graphify` command are blocked there). Re-run the benchmark on a repo of several hundred files before disabling it.
  - graphify: CLI stays; graphify-mcp stays unregistered (no gain measured from the CLI either, so the MCP schema cost has no case).
- The routing table was not followed: in `cbm` the agent never touched a cbm tool. Tighter routing wording is an open question, not tested here.

## Caveats

- n = 2 per task and configuration, 10 per configuration; one model; one tiny fixture. Pass rate is 40/40, so it cannot separate the configurations; only tokens, calls and cost differ.
- Runs went 4 in parallel, so seconds are noisy (the same task varies by 10 s between reps).
- `in` counts cached re-reads on every turn; a run with more turns looks bigger even if each turn is cheap.
- Cost is for a cold cache; a long session amortises the larger prompt.
- The fixture was made lint- and test-clean after the run (in-memory `db.ts` and outbox instead of `fetch`, `Promise.all` loops, `import type`, firmer test assertions). Exports, file names and the call edges the tasks ask about are unchanged, so every expected answer still holds; the numbers above are from the earlier copy.
- Agents answered from `grep` when they could. Larger repos, a vaguer question or a weaker model may favour the graph tools; not measured.
