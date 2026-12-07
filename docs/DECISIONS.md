# Decisions

One row per decision about the kit repo itself that is hard to reverse or easy to forget. Ids are `D<number>`, counting up from 1. Add new rows at the bottom; never edit an old one. To change a decision, add a row that supersedes it. A gate config change in this repo (`package.json`, `.oxlintrc.json`, `tsconfig.json`, `.github/`, `.omp/`, and the gate templates under `templates/`) names the file in its row: the kit's guard refuses the edit until a new row names it.

| # | Date | Decision | Options weighed | Why | Who |
|---|---|---|---|---|---|
| D1 | 2026-12-07 | The kit repo runs its own hooks: `.omp/hooks/pre/guard.ts` and `.omp/hooks/pre/skills.ts` re-export `templates/.omp/hooks/pre/`. The guard turns every edit path repo-relative once, matches kit-managed paths at the repo root only, and allows new Markdown under `skills/`, `agents/`, `rules/`, `rules-optional/`, `templates/docs/` and `templates/.agents/rules/` in a repo with `.omp-plugin/plugin.json`. | Run `init-project.ts` on the kit (needs `src/`, replaces the `check` script); copy the hooks (two sources drift); re-export (one source, the hooks under test are the hooks in force) | PR #5 merged with a blocked thermo verdict on an earlier commit because nothing in this repo held `gh pr create` and `gh pr merge` to the method | agent; thermo-nuclear review on the PR |
