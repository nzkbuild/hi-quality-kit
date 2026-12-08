# hi-quality-kit: machine setup and kit maintenance

Run this when setting up a machine or maintaining the kit itself. Project work follows `AGENTS.md` instead.

1. `omp --version` prints `omp/19.4.3` or later, else stop: the kit is OMP-only.
2. Kit at `~/hi-quality-kit` (`<kit>`), a private repo. `gh auth status`; on failure the owner runs `gh auth login` (`wizard`). Clone if missing, else `git -C ~/hi-quality-kit pull --ff-only`.
3. In `<kit>`: `bun install --frozen-lockfile`, `bun scripts/doctor.ts`. Any line not `ok`: `bun scripts/install.ts`, doctor again, report what still fails. Ask before `--yes` only when it replaces plugins from another marketplace.
4. Kit changes follow `METHOD.md` §2 from a branch of `main`. The PR title is the squash commit and decides the release: `feat` → next minor, `fix`/`perf`/`revert` → next patch, `type!:` → next major, any other type keeps the version. Set that version in `.omp-plugin/plugin.json` and in both places in `.omp-plugin/marketplace.json` before `gh pr create`; CI fails with the exact version otherwise. Merging tags `vX.Y.Z` and publishes the GitHub release; never tag or release by hand.
