# hi-quality-kit: machine setup and kit maintenance

Run this when setting up a machine or maintaining the kit itself. Project work follows `AGENTS.md` instead.

1. Install or update the kit on a machine: every step of `README.md` "Install", in order.
2. Kit changes follow `METHOD.md` §2 from a branch of `main`. The PR title is the squash commit and decides the release: `feat` → next minor, `fix`/`perf`/`revert` → next patch, `type!:` → next major, any other type keeps the version. Set that version in `.omp-plugin/plugin.json` and in both places in `.omp-plugin/marketplace.json` before `gh pr create`; CI fails with the exact version otherwise. Merging tags `vX.Y.Z` and publishes the GitHub release; never tag or release by hand.
