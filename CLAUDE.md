Same rules as `AGENTS.md` in this folder: read it first. Set up the kit on a machine: `README.md` "Install", every step.

## Changing the kit
Kit changes follow `METHOD.md` §2 from a branch of `main`. Start `omp` in this repo so its hooks load: they record each review agent's clean verdict in `.omp/evidence/`, which `gh pr create` and CI require exactly as in a project.

The PR title is the squash commit and decides the release: `feat` → next minor, `fix`/`perf`/`revert` → next patch, `type!:` → next major, any other type keeps the version. Set that version in `.omp-plugin/plugin.json` and in both places in `.omp-plugin/marketplace.json` before `gh pr create`; CI fails with the exact version otherwise. Merging tags `vX.Y.Z` and publishes the GitHub release; never tag or release by hand. Commit `.omp/evidence/` in its own call and run `gh pr create` in a later one: the hook judges the whole command before any of it runs, so a commit chained or batched with `gh pr create` is not seen.

`scripts/install.ts` takes about a minute and rewrites the owner's live settings; `scripts/doctor.ts` takes about 40 s. They run once, after `gh pr merge` on `main`, never inside a task or a review. A task proves its change with `bun run check` and the tests that cover it.

One kit PR carries every related change ready at the time, so CI and release run once. After `gh pr merge`, move on. The next kit job starts with `gh run list --workflow check.yml --branch main --limit 1`: a run still going gets `gh run watch <id> --exit-status`, and any conclusion other than `success` is fixed before anything else.
