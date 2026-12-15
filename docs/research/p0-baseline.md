# P0a: session baseline

Measured with `bun scripts/baseline.ts --days 14` on the owner's local OMP session archive (`~/.omp/agent/sessions`). Window: 2026-12-01 to 2026-12-15 (UTC). Data only: no kit behaviour changed.

## Method

- Top-level session = one `<project>/<id>.jsonl`. Its subagent transcripts (`<id>/**.jsonl`) count toward the same session tree.
- Session start = first record of the main file. Continued sessions replay their parent's history; each record `id` is counted once, in chronological order. Without this, cost double-counted (one session showed $780 of which $200 was a replayed parent).
- Cost = recorded `usage.cost.total`. Missing cost is counted as `No-cost calls`, never estimated. Result: 0 missing.
- Guard block = tool result with `isError` whose text starts with `hi-quality-kit:`.
- Owner asks = `ask` tool calls.

## Baseline (14 days)

58 top-level sessions, 692 subagent transcripts, 0 unparseable lines.

| Metric | Median | P90 | Max |
| --- | --- | --- | --- |
| Session cost (USD, per session tree) | $0.20 | $8.42 | $580.16 |
| Top-level wall time (s) | 40 | 44,814 | 320,832 |
| Subagent wall time (s) | 497 | 1,178 | 320,646 |

Totals: cost $1,077.17; turns 13,764; model calls 25,087 (254 failed); tool calls 22,492 (1,140 errors); guard blocks 580; owner asks 64; subagent spawns 363; compactions 17.

Cache read is 3.51 B tokens (against 0.18 B input and 0.01 B cache write, output 14.7 M): cache reads drive most cost on opus.

Per model: `claude-opus-5-5` $893.19 (10,982 calls); `claude-sonnet-5-5` $174.69; `deepseek-v4.1-flash` $4.51; `gpt-6-luna` $3.97; `claude-haiku-5-5` $0.75.

Aux purposes total about $33; largest are `composer-prediction` ($9.96), `compaction:remote` ($6.44), `recap` ($6.46), `task-completion-probe` ($6.37).

Tools: bash 12,027 calls (782 errors); read 3,388 (84); edit 1,768 (131); advise 1,470; wait 1,155; write 712; grep 648; eval 624 (77 errors); task 363 (22).

## Five most expensive sessions

| # | Session (id prefix) | Project | Cost | Turns | Spawns | What it did |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-10T17-19-56 | hi-quality-kit | $580.16 | 6,374 | 223 | Continued kit overhaul session (new work after its parent). |
| 2 | 2026-12-09T03-23-34 | hi-quality-kit | $200.43 | 3,231 | 100 | Kit rewrite: strict rules, clean code, token reduction. |
| 3 | 2026-12-14T10-27-35 | portfolio | $172.35 | 1,954 | 15 | Applied latest kit, then planned the project. |
| 4 | 2026-12-14T15-46-49 | zunuraqil | $75.60 | 545 | 11 | Initialised latest kit and checked the project. |
| 5 | 2026-12-15T06-53-57 | hi-quality-kit | $9.40 | 184 | 0 | Research on SDLC and TLA+ for the kit. |

Sessions 1 and 2 are kit development, not product work; the sample is dominated by it.

## Proposed caps

- `session.warnCost` = **$8**: about the P90 ($8.42). One in ten session trees already exceeds it.
- `session.maxCost` = **$25**: about 3 x P90. Only 4 of 58 sessions (7%) exceed it: $580, $200, $172 and $76. All four are kit or long-running product sessions.

Trade-off: the top three sessions ($172 to $580) would hit `maxCost` many times over. Caps measured on this sample reflect kit-development load; re-measure after P1 on product-only work before treating them as final.

## Not measurable or caveats

- `cc/claude-opus-5-5` and `cc/claude-sonnet-5-5` record `$0.00` (about 146 M and 21 M input tokens). Recorded zero, not missing: these calls cost nothing for the owner, or the provider does not report cost. Their cost is not estimated here.
- Cache-read cost is the provider's recorded figure; no per-token price table is used.
- Subagent wall time includes idle waits; it is not compute time.
- Single owner, 14 days: no team or seasonal baseline.
- Turns and compactions are not attributed per model (recorded at session level).
- Guard blocks: tool results with `isError` whose joined text starts with `hi-quality-kit:`. Counts changed from 771 to 580 after the replay dedupe; the earlier figure double-counted replayed history.
- Session start uses the main file's first record; a continued session with no new records in the window is not counted.
