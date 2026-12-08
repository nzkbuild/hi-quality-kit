# hi-quality-kit

A method, installer and project templates that make OMP (oh-my-pi) coding agents build high-quality software for owners who do not write code. You say what you want and steer. The agent does the rest and proves quality with machine checks. **OMP only.**

## Set up a machine
The kit repo is private, so sign in to GitHub first.
```sh
gh auth login
bun install -g @oh-my-pi/pi-coding-agent@19.4.3   # needs Bun 1.4.5
git clone https://github.com/nzkbuild/hi-quality-kit
cd hi-quality-kit
bun install --frozen-lockfile
bun scripts/install.ts    # pinned plugins, MCP servers, tools, settings
bun scripts/doctor.ts     # every line must say ok
```
Then start `omp`, pick your models (`/model`, including the advisor role and the judge role on a TypeSafe jev model, which the kit's judged rules need), and run any Doop and Mobbin tool once to sign in.

## Start a project
Make an empty folder, start `omp` in it, and say:

> Read `~/hi-quality-kit/AGENTS.md` and follow it. New project: <your idea in your own words>.

What happens next (details in `METHOD.md`):
1. The agent interviews you in plain words and writes the docs. It fills in what you did not mention (devices, privacy, payments, backups and more) with sensible defaults and shows you a short summary.
2. It picks the stack (`STACKS.md`), sets up the code with the kit's checks, and draws every screen in Doop.
3. It checks the design, builds one task at a time, and tests the product with stand-in agents: a fresh agent tries each main task in a real browser, plus accessibility, speed, copy, honesty and visual checks.
4. You get one-line progress notes. You are asked only about money, things that cannot be undone, steps only you can do (accounts, payments, legal agreements, store listings), and real conflicts between goals. Each question comes with a recommendation already picked.

You can look at the designs and the staging site at any time and say what looks wrong. Trying it with real users is welcome but never required.

For an existing project, say: "Read `~/hi-quality-kit/AGENTS.md` and follow it. Add the kit to this project." The agent records today's lint and type problems as a baseline, so new code must be clean while old problems get cleared phase by phase (`METHOD.md` §8.3).

## What is in here
| Path | What |
|---|---|
| `AGENTS.md` | The rules the agent follows |
| `METHOD.md` | Pipeline, docs set, Doop protocol, quality gates, audit, setup |
| `STACKS.md` | Default stack per project type |
| `LINT-PLAYBOOK.md` | How the lint stack was built and how to build one for a new language |
| `versions.json` | Every pinned version, commit and checksum |
| `.omp-plugin/` | OMP marketplace: this kit's skills plus every plugin, pinned to a commit |
| `skills/` | `product-spec`, `ux-ui`, `ux-motion`, `no-comments`, `deslop`, `thermo-nuclear-code-quality-review`, `burn-down`, `create-verification-skill`, `create-formal-verification-skill` |
| `agents/` | `comment-sicko` (spawned by `no-comments`), `thermo-nuclear-code-quality-review` (the per-PR reviewer) |
| `rules/`, `rules-optional/`, `templates/.agents/rules/` | `hqk-job-profiles` (which skill leads each job) and `hqk-ui-profile` load in every session; judged rules ship per project; optional judged copy/UX rules on request |
| `extensions/` | `kit-health`: at session start, shows `✔ hi-quality-kit <version>` in the OMP status line; when the installed kit differs from this checkout, the checkout is behind its remote branch (fetched at most once a day) or a pinned plugin is missing, shows `⚠ hi-quality-kit out of date (N)` and sends the fix command as a warning and to the agent |
| `templates/` | What `init-project.ts` copies into a project |
| `scripts/` | `install.ts`, `doctor.ts`, `init-project.ts`, `freshness.ts` (pins against the newest releases), `lib.ts` (shared by the scripts) |

## Updating a pin
Change `versions.json` and `.omp-plugin/marketplace.json` together (a test fails when they disagree), run `bun test`, then `bun scripts/install.ts` and `bun scripts/doctor.ts`. Every Monday the `freshness` workflow runs `scripts/freshness.ts` and keeps one open issue, "Freshness report", listing the pins behind their newest release; it closes the issue when none are.

## Releasing
Every merged `feat`, `fix`, `perf`, `revert` or breaking PR is a release (`HARNESS.md` step 4). CI checks the PR title and the version it sets; merging tags `vX.Y.Z` and publishes the GitHub release with notes from the merged PRs.

## Credits
Plugins are pulled from their authors' repos at pinned commits: [ponytail](https://github.com/DietrichGebert/ponytail), [mattpocock/skills](https://github.com/mattpocock/skills), [taste-skill](https://github.com/Leonxlnx/taste-skill), [anti-slop](https://github.com/miqdadbadjuber/anti-slop), [impeccable](https://github.com/pbakaus/impeccable), [security-audit-skill](https://github.com/cloudflare/security-audit-skill), [interfaces](https://github.com/jakubkrehel/skills), [emil](https://github.com/emilkowalski/skills), [caveman](https://github.com/JuliusBrussee/caveman), [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), [modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance). Each keeps its own license.
`skills/no-comments`, `agents/comment-sicko.md`, `skills/create-verification-skill` and `skills/create-formal-verification-skill` are adapted from [cursor/plugins pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, Lauren Tan; `LICENSE` in each skill folder).
`skills/deslop`, `skills/thermo-nuclear-code-quality-review` and `agents/thermo-nuclear-code-quality-review.md` are adapted from [cursor/plugins cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) (MIT, Cursor). The lint template's Cloudflare-parity rules follow [cloudflare/oxlint-config](https://github.com/cloudflare/oxlint-config) (Apache-2.0) and load [@nkzw/oxlint-config](https://github.com/nkzw-tech/oxlint-config) (MIT) plugins.
