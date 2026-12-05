# <product>: agent rules

This project follows hi-quality-kit (https://github.com/nzkbuild/hi-quality-kit). Read its `AGENTS.md` and `METHOD.md` first; they win over anything here that contradicts them. The owner is not technical: ask only what `AGENTS.md` §2 allows, decide the rest, and report in one plain line.

Read before any work, in this order:
1. `docs/PRD.md`: scope. Anything not in it is scope creep: add it as a PRD feature with a default, or ask if it costs money or cannot be undone.
2. `docs/DECISIONS.md`: the latest row on a topic wins.
3. `docs/CAPABILITIES.md`: permissions, roles, screens, API calls.
4. `docs/TRD.md` (pinned stack) and `docs/ARCHITECTURE.md` (who owns what).
5. `docs/AFD.md`: screens, flows, who sees what.
6. `docs/DBD.md` and the Doop canvas "<name>" (`<canvas id>`): the canvas wins.
7. `docs/BSD.md`: tables, procedures, refusal codes. Don't invent fields; add them here first.
8. `docs/IPD.md`: take the task named in the prompt (or the first open one).

As needed: `GLOSSARY.md`, `RUNBOOK.md`, `SECURITY.md`, `LINT.md`, `RISKS.md`, `MIGRATION.md`, `VERIFICATION.md`.

## Project rules
<the project's own rules, each with its DECISIONS row>

Commands: `bun dev`, `bun run check`, `bun x vitest run`.
