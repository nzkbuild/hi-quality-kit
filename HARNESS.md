# hi-quality-kit: kit maintenance

Changes to the kit itself. Installing the kit: `README.md` "Install". Project work: `AGENTS.md`.

Kit changes follow `METHOD.md` §2 from a branch of `main`. The PR title is the squash commit and decides the release: `feat` → next minor, `fix`/`perf`/`revert` → next patch, `type!:` → next major, any other type keeps the version. Set that version in `.omp-plugin/plugin.json` and in both places in `.omp-plugin/marketplace.json` before `gh pr create`; CI fails with the exact version otherwise. Merging tags `vX.Y.Z` and publishes the GitHub release; never tag or release by hand. Start `omp` in this repo so its hooks load: they add each review agent's clean verdict to `.omp/evidence/`, which `gh pr create` and CI require exactly as in a project.
