# hi-quality-kit: project rules

The kit's core rules (`rules/hqk-core.md`) load in every session. This file adds what only kit projects need. Process: `METHOD.md`; a skipped step is a failure even when the code works.

## Jobs
| The owner asks for | Do |
|---|---|
| A new project, product or feature | `METHOD.md` §1 |
| Add the kit to a repo | new: `METHOD.md` §8.2; existing code: `METHOD.md` §8.3 |
| A task in a kit project | the project's `CLAUDE.md`, then `METHOD.md` §2 |

## Project rules
1. A hand-built part instead of a proven library needs a DECISIONS row.
2. Code lives in `src/modules/<name>/` (front door `index.ts`, tests beside the code), `src/shared/` and `src/app/`, as `.dependency-cruiser.mjs` enforces.
3. Nothing builds on an Assumed row in `VERIFICATION.md`.

Stacks: `STACKS.md`. Pins: `versions.json`; `bun <kit>/scripts/freshness.ts` at the start of each project.

## Code Intelligence & CLI Routing
One primary tool per question. Go to the next column only when the first answer is empty or stale.

| Need | Use first | Then |
|---|---|---|
| Orientation at session start | read `graphify-out/GRAPH_REPORT.md` (if present) | `get_architecture` (codebase-memory) |
| Where is X, how does X work: symbol, callers, source | `codegraph_explore` | `graphify def` / `callers` / `callees` X (skill `graphify`) |
| Change impact before an edit | `codegraph_explore` (blast radius) | codebase-memory `trace_path`; `detect_changes` once a diff exists |
| Which tests to run after a change | codebase-memory `trace_path` to test files | `graphify tests` X |
| Docs, SQL schema, config, PDF questions | `graphify query` / `graphify explain` | `rg` |
| Exact string or regex | `rg` | none |
| Structural rewrite | `ast-grep` (never `sg`: on Linux `/usr/bin/sg` is the group tool) | none |
| JSON / YAML | `jq` / `yq` (the Python jq-syntax `yq`) | none |
| Python dependencies | `uv` | none |

Token rules:
- Read line ranges, not whole files, when a graph answer or a range is enough.
- Cap output: `rg -m 20 --max-columns=200`, `| head`, `jq` to slice, `graphify query --budget N`.
- Never send one question through two graph tools unless the first answer was empty or stale.
- A graph tool reports a stale or missing index: refresh once (`codegraph sync`, `GRAPHIFY_BACKEND=none graphify update .`, codebase-memory `index_repository`, all in a subagent from the main session), then fall back to `rg` (or `fd` in a subagent); never loop.
- Machine-readable output only: `--color=never`, `git --no-pager`; never pipe through `bat` or `eza`.
- A tool is missing: use the GNU one (`grep`, `find`, `cat`). Never install tools mid-task; `bun <kit>/scripts/doctor.ts` names the fix.
- The main session's guard blocks the codegraph MCP tool and the `graphify`, `fd` and `ast-grep` commands (codebase-memory read tools, `rg`, `grep`, `find`, `jq` and the built-in `ast_grep` tool pass); send those lookups to a subagent.
