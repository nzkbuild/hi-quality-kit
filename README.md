# hi-quality-kit

The method we use to build software with OMP (oh-my-pi) agents, at high quality and with nothing left to chance: docs before design, design before code, every version pinned, lint as law, and an audit before every phase. **OMP only.**

## Point your agent here
Tell your OMP agent:

> Read https://github.com/nzkbuild/hi-quality-kit `AGENTS.md` and follow it exactly.

The agent checks the harness, installs or verifies the kit, and follows `METHOD.md`.

## Set up a machine
```sh
bun install -g @oh-my-pi/pi-coding-agent@19.4.3   # needs Bun 1.4.5
git clone https://github.com/nzkbuild/hi-quality-kit
cd hi-quality-kit
bun install --frozen-lockfile   # the scripts' own dependency (zod), pinned in bun.lock
bun scripts/install.ts    # pinned plugins, caveman, codebase-memory-mcp, gitleaks, MCP servers, settings
bun scripts/doctor.ts     # every line must say ok
```
Then start `omp`, pick your models (`/model`, including the advisor role), and run any Doop and Mobbin tool once to sign in.

## Start a new project, step by step
Do the machine setup above once. Then, for every new project, follow these steps in order. Each step ends with a gate; don't start the next step until it passes. The full rules behind each step are in `METHOD.md`.

### 1. Create the repo with two branches
`main` is production, `staging` is where work lands. Nobody pushes to `main`.
```sh
gh repo create <name> --private --clone && cd <name>
git commit --allow-empty -m "chore: start"
git push -u origin HEAD:main
git switch -c staging && git push -u origin staging
gh repo edit --default-branch staging
```
**Gate:** GitHub shows `main` and `staging`, and `staging` is the default.

### 2. Write down what you're building
Start `omp` in the repo and say:

> Read https://github.com/nzkbuild/hi-quality-kit `AGENTS.md` and follow it. New project: run `product-spec`.

The agent copies the kit's doc templates (`~/hi-quality-kit/templates/docs/` and `templates/CLAUDE.md`, `templates/AGENTS.md`) into the repo, interviews you, and fills them in. Answer its questions; when it offers a choice, it preselects its recommendation. Then ask it to run `grilling` on the plan and `domain-modeling` on the words. No code yet.

**Gate:** `docs/` has `PRD.md`, `DECISIONS.md`, `CAPABILITIES.md`, `TRD.md`, `ARCHITECTURE.md`, `AFD.md`, `DBD.md`, `BSD.md`, `IPD.md` and the support docs, and the repo has a `CLAUDE.md` with the read order. Every open question in the PRD has a default and an "answer by" date.

### 3. Scaffold the code and add the kit's gates
The TRD names the stack with exact versions and the exact scaffold command. Run that command, then:
```sh
bun ~/hi-quality-kit/scripts/init-project.ts .
bun run check
```
`init-project.ts` copies the lint config, guard hook, OMP project settings, git hooks, commitlint, secrets scan and CI; pins the dev tools; adds `bun run check`; and installs `modern-web-guidance`. It needs a `package.json` and a `src/`, `apps/` or `packages/` folder, so run it after the scaffold. Your docs from step 2 are left alone. Files the gates depend on (`lefthook.yml`, `knip.json`, `.oxlintrc.json`, `.oxfmtrc.json`, `.dependency-cruiser.mjs`, `.gitleaks.toml`) replace a scaffold's own copy, which is kept as `<name>.bak` for you to merge back; a re-run leaves a file alone once its `.bak` exists. `.gitignore` gets the missing lines; every other existing file is left alone.

The first `bun run check` on a fresh scaffold **fails on purpose**: scaffolds ship default exports, unused packages and unawaited promises. IPD task 0.2 is clearing it. Tell the agent: "Build IPD task 0.2."

**Gate:** `bun run check` passes, and the first pull request into `staging` is green in CI.

### 4. Draw every screen in Doop
Tell the agent: "Design the product in Doop, following METHOD §4." It collects references from Mobbin and Doop, sets up tokens, components and two style guides, then draws every flow, state, role, email and document.

**Gate:** every screen and state in the AFD has a frame.

### 5. Audit, then sign off
Tell the agent: "Run the full audit (METHOD §6)." Four reviewers check decisions, permissions, scope and the canvas. Answer the questions it brings you; it writes a `DECISIONS.md` row for each answer and fixes the findings.

When the audit is clean, **you** mark each frame `ready_for_dev` in Doop. The agent never does this.

**Gate:** no High findings, and the frames for the first phase are `ready_for_dev`.

### 6. Build, one task at a time
Tell the agent: "Build the next IPD task." For each task it:
1. reads the task, the docs and Doop frames it names;
2. branches from `staging` (`feat/…` or `fix/…`);
3. writes the test first and watches it fail;
4. writes the smallest code that passes;
5. runs `bun run check` and the tests;
6. gets a review (a security review too for money, sign-in, permissions or data integrity);
7. opens a pull request into `staging`, then merges and deletes the branch once CI is green.

While it works, the guard hook keeps it honest: no push to `main`, no force push, no lint suppression without a named rule and a reason, no change to gate config (lint, format, types, `package.json`, `.omp/`, CI) without your yes, even through bash, and `bun run check` after every run.

**Gate per task:** its "Done when" test passes and CI is green. **Gate per phase:** `ponytail-audit` plus the full audit come back clean before the next phase starts.

### 7. Release
When a phase is done and checked on staging, open a release pull request from `staging` into `main`, merge it, and tag `vX.Y.Z`. `docs/RUNBOOK.md` has the steps.

## Add the kit to an existing project
```sh
bun ~/hi-quality-kit/scripts/init-project.ts <project dir>
```
The same gates as step 3. Expect the first `bun run check` to list everything the strict rules find; clear it as its own task before new features.

## What is in here
| Path | What |
|---|---|
| `AGENTS.md` | The rules the agent follows, and which skill to load when |
| `METHOD.md` | The full method: pipeline, docs set, Doop protocol, gates, audit, OMP setup |
| `LINT-PLAYBOOK.md` | How the lint stack was built and how to build one for a new language |
| `versions.json` | Every pinned version, commit and checksum |
| `.omp-plugin/` | OMP marketplace: this kit's skills plus every plugin, pinned to a commit |
| `skills/` | `product-spec`, `ux-ui`, `ux-motion` |
| `templates/` | What `init-project.ts` copies into a project |
| `scripts/` | `install.ts`, `doctor.ts`, `init-project.ts` |

## Updating a pin
Change `versions.json` and `.omp-plugin/marketplace.json` together (a test fails when they disagree), run `bun test`, then `bun scripts/install.ts` and `bun scripts/doctor.ts`.

## Credits
Plugins are pulled from their authors' repos at pinned commits: [ponytail](https://github.com/DietrichGebert/ponytail), [mattpocock/skills](https://github.com/mattpocock/skills), [taste-skill](https://github.com/Leonxlnx/taste-skill), [anti-slop](https://github.com/miqdadbadjuber/anti-slop), [impeccable](https://github.com/pbakaus/impeccable), [security-audit-skill](https://github.com/cloudflare/security-audit-skill), [caveman](https://github.com/JuliusBrussee/caveman), [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), [modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance). Each keeps its own license.
