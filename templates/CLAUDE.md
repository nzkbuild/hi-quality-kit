# <product>: agent rules

This project follows hi-quality-kit (https://github.com/nzkbuild/hi-quality-kit). Its `AGENTS.md` and `METHOD.md` win over anything here.

Per task: open `docs/IPD.md`, take the task named in the prompt (or the first open one), and read only the doc sections and frames it names. Scope is `docs/PRD.md`: anything outside it becomes a PRD feature with a default first. On any choice, the latest `docs/DECISIONS.md` row on the topic wins. Fields come from `docs/BSD.md`; looks come from the Doop canvas "<name>" (`<canvas id>`), which wins over `docs/DBD.md`.

Prove every task with `verify-<app>` (`.omp/skills/`).

## Project rules
<the project's own rules, each with its DECISIONS row>

Commands: `bun dev`, `bun run check`, `bun x vitest run`.
