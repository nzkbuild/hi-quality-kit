# <product>: agent rules

@~/hi-quality-kit/AGENTS.md

The kit rules imported above win over anything here that contradicts them. The kit itself lives at `~/hi-quality-kit`; its `METHOD.md` there holds the process.

Per task: open `docs/IPD.md`, take the task named in the prompt (or the first open one), and read only the doc sections and frames it names. Scope is `docs/PRD.md`: anything outside it becomes a PRD feature with a default first. On any choice, the latest `docs/DECISIONS.md` row on the topic wins. Fields come from `docs/BSD.md`; looks come from the Doop canvas "<name>" (`<canvas id>`), which wins over `docs/DBD.md`.

## Project rules
<the project's own rules, each with its DECISIONS row>

Retired kit doc templates `docs/LINT.md` (now `~/hi-quality-kit/LINT.md`), `docs/MIGRATION.md` and `docs/RISKS.md` (now PRD §9): never link to a project copy; delete leftovers.

Commands: `bun dev`, `bun run check`, `bun x vitest run`.
