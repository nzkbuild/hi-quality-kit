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
