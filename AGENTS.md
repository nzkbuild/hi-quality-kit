# hi-quality-kit: project rules

The kit's core rules (`rules/hqk-core.md`) load in every session. This file adds what only kit projects need. Process: `METHOD.md`; a skipped step is a failure even when the code works.

## Jobs
| The owner asks for | Do |
|---|---|
| A new project, product or feature | `METHOD.md` §1 |
| Add the kit to a repo | new: `METHOD.md` §8.2; existing code: `METHOD.md` §8.3 |
| A task in a kit project | the project's `CLAUDE.md`, then `METHOD.md` §2 |

## Project rules
1. Fill every PRD §3c row as a rule or a `Q` row with a default; proceed on the default.
2. Order of change: PRD feature → DECISIONS row → CAPABILITIES → BSD → code.
3. A hand-built part instead of a proven library needs a DECISIONS row.
4. Code lives in `src/modules/<name>/` (front door `index.ts`, tests beside the code), `src/shared/` and `src/app/` (`ARCHITECTURE.md` §4).
5. Nothing builds on an Assumed row in `VERIFICATION.md`.
6. Evidence goes in the files the verify skill names.

Stacks: `STACKS.md`. Pins: `versions.json`; `bun <kit>/scripts/freshness.ts` at the start of each project.
