Same rules as `AGENTS.md`. Machine setup: `README.md` "Install".

## Changing the kit
The kit is frozen (D119): change it only when a real project hits a problem. Name that project and the problem in the PR body.

1. Before starting, check main's CI with `gh run list --workflow check.yml --branch main --limit 1`. If it isn't `success`, fix that first.
2. Branch from `main`.
3. Prove the change with `bun run check` plus the tests that cover it. Run one heavy command at a time.
4. Get one final review (`rules/hqk-core.md` "Reviews"). The hook records each verdict in `.omp/evidence/`. Commit that folder, then run `gh pr create` in a separate call.
5. The PR title becomes the squash commit and sets the release: `feat` gives the next minor, `fix`/`perf`/`revert` the next patch, `type!:` the next major. Set that version in `.omp-plugin/plugin.json` and in both places in `.omp-plugin/marketplace.json`; CI fails otherwise. Merging tags and releases automatically.
6. After merge, the owner runs `bun scripts/install.ts` once. Never run it during a task or review: it rewrites live settings.
