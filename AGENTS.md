# hi-quality-kit: project rules

The core rules (`rules/hqk-core.md`) load in every session. This file adds what only kit projects need. Process: `METHOD.md`.

## Jobs
|The owner asks for|Do|
|---|---|
|A new project or feature|`METHOD.md` §1|
|Add the kit to a repo|`METHOD.md` §6|
|A task in a kit project|the project's `CLAUDE.md`, then `METHOD.md` §2|

## Project rules
1. Hand-building a part when a proven library exists needs a DECISIONS row.
2. Code lives in `src/modules/<name>/` (front door `index.ts`, tests beside the code), `src/shared/` and `src/app/`. `.dependency-cruiser.mjs` enforces this.
3. Nothing builds on an Assumed row in `VERIFICATION.md`.
4. Product and stack choices get a `docs/DECISIONS.md` row. The latest row on a topic wins.
5. Design tools (Doop, Mobbin) are off by default. For design work, turn them on for the session with `o2ctl mcp mount doop` and `o2ctl mcp mount mobbin`. Never type an API key into a command or a file the agent writes; ask the owner to set it up (Doop login on a headless VPS is an open kit task).

Stacks: `STACKS.md`. Pins: `versions.json`.
