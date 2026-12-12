# hi-quality-kit

You describe the product. OMP coding agents build it, test it and prove it works, with checks that run while the code is written, not only at the end.

Built for owners who do not write code, on OMP (oh-my-pi). **OMP only.**

## Why this exists

A coding agent writes code fast and says "done" early. If you cannot read code, you cannot tell a finished feature from one that only looks finished. The kit turns quality into machine checks the agent has to pass, so "done" means a check ran and passed, and every report says which checks ran.

You state goals and steer. The agent asks you only about money, steps that cannot be undone, things only a person can do (accounts, payments, legal agreements, store listings) and real conflicts between goals. Each question comes with a recommendation already picked.

## What the kit checks, and when

| When | What happens |
|---|---|
| Before any code | The agent writes the spec with you: features, rules, edge cases, screens. Code stays blocked until `PRD.md` and `IPD.md` are filled, and screens stay blocked until their design passes. |
| Before risky code | Code for money, sign-in or permissions waits until a strong model has approved the plan for that branch: no trusting the browser with prices, no permission checks on screen only, no money without retry protection. |
| Before app logic | An agent cannot change app logic until it has written or run a test in that session. |
| After every edit | Every agent, subagents included, sees lint and type errors from the edit that caused them. |
| Before a pull request | The diff decides the reviews: changed code gets a code-quality review, app code gets driven like a real user, changed screens get a screen review, and money, sign-in, permissions, secrets or webhooks get a security audit. A docs-only PR needs none. Each clean verdict is saved as evidence the PR gate reads. New comments are checked by the guard as they are written. |
| Before a release | Every rule and edge case in the spec names the test that proves it, or the release waits. |

Gates only get stricter. Loosening one needs your written decision in the project's `DECISIONS.md`, and a ratchet in CI fails any quiet loosening.

## What is packed in

- **9 kit skills** for spec, UI, motion, test design, code cleanup and review.
- **6 review agents**, each on the model role that fits its job: plan check, code quality, app driving, screens, security and comments.
- **21 skill plugins** from the people who build the tools, pinned to exact commits: Stripe, Supabase, Vercel, Expo, Docker, Cloudflare security audit, Trail of Bits, Hono, PlanetScale and more (full list under Credits).
- **Design tools**: Doop for drawing and checking screens, Mobbin for real app references.
- **A pinned lint and test stack**: oxlint with type-aware rules, oxfmt, TypeScript, Vitest with a coverage floor, dependency-cruiser, jscpd, knip, gitleaks, commitlint and lefthook.
- **Project templates**: 16 project docs (spec, flows, data, security, runbook and more), git hooks, CI, and the kit's guard and gate scripts.
- **codebase-memory-mcp**, so agents look up code structure instead of guessing.

## What sets it apart

- **Proof, not promises.** A step counts as done when its check passes. Reports list what was verified by running, what was checked by reading and what was not verified.
- **Quality while writing.** Most agent setups review code after it is written. This kit also checks the plan, the test and every edit before the review.
- **Any provider.** Kit agents name a role (`task`, `smol`, `slow`), never a model brand. Your own OMP model settings decide which model runs, and the doctor shows what fills each role.
- **Pinned and kept current.** Every plugin, tool and version is pinned. A weekly job reports what has a newer release.
- **The kit runs its own method.** Every kit change goes through the same reviews, tests and release gates it ships to your projects.

## Install

Start OMP, give your agent this repo's link and say "Install this." The agent does the steps below. It asks you only to type your password when Node needs installing, to decide whether the kit replaces plugins and skills you installed elsewhere, to restart OMP once, to pick models, and whether to sign in to Doop and Mobbin now or at your first project. The commands are for macOS and Linux shells.

### Agent: install steps
The owner gave you this repository and asked you to install it. Do every step below, in order, on the owner's machine. A step is done only when its check passes. Never skip, reorder, merge or replace a step, and never report the install as done before step 9 passes. Steps marked **owner** need the person: ask in one plain sentence, wait for the answer, then run the check yourself.

1. **OMP.** Run `omp --version`. Done when it prints `omp/19.4.3` or later. Older or missing: stop and tell the owner the kit runs on OMP only and needs 19.4.3 or later (`bun install -g @oh-my-pi/pi-coding-agent@19.4.3`).
2. **Bun and Node.** Run `bun --version` and `node --version`. Done when Bun prints `1.4.5` and Node prints `v22.13.0` or later. Bun differs: `curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.5"`. Node missing or older: install Node 22.13 or later with the system's package manager; **owner** types the password it asks for.
3. **Clone.** Folder `~/hi-quality-kit` missing: `git clone https://github.com/nzkbuild/hi-quality-kit ~/hi-quality-kit`. Folder present: `git -C ~/hi-quality-kit pull --ff-only`. Done when `~/hi-quality-kit/.omp-plugin/plugin.json` exists.
4. **Packages.** In `~/hi-quality-kit` run `bun install --frozen-lockfile`. Done when it exits 0.
5. **Kit install.** In `~/hi-quality-kit` run `bun scripts/install.ts`. It installs the pinned plugins, codebase-memory-mcp, gitleaks, the MCP servers and the settings. Done when it prints `Done.` It stops when plugins from other marketplaces are installed, or when loose skill folders share a pinned skill's name: **owner** decides whether the kit replaces them (pinned plugin copies; loose skills move to `~/.omp/agent/skills-moved-by-hqk/<time>/`); on yes, run `bun scripts/install.ts --yes`; on no, stop and report that the kit cannot install beside them.
6. **PATH.** Run `command -v gitleaks`. Done when it prints `$HOME/.local/bin/gitleaks` (the kit's pinned copy). Anything else, or nothing: add `export PATH="$HOME/.local/bin:$PATH"` to the end of the owner's shell profile; step 7 checks it.
7. **Restart.** **owner** quits OMP (`/exit`), opens a new terminal, goes back to the same folder and runs `omp --continue`: plugins, rules, MCP servers, the kit's health check and the new `PATH` load only at start, and `--continue` keeps this conversation. Done when the owner reports the status line shows `✔ hi-quality-kit <version>` and `command -v gitleaks` prints `$HOME/.local/bin/gitleaks`.
8. **Models and sign-ins.** **owner**, in OMP: `/model` sets the default model; the advisor, the `task` role (subagents that write code) and the `smol` role (the kit's reviewers and mechanical agents) each on a model cheaper than the default; the `slow` role (the security auditor) on the strongest reasoning model; and the judge role on a TypeSafe `jev` model. An unset `task`, `smol` or `slow` role falls back to the default; an unset advisor uses `slow`, then OMP's built-in strong-model list. Then ask the **owner** whether to sign in to Doop and Mobbin now or at the first project (`METHOD.md` §8.2). Now: you call one Doop tool and one Mobbin tool once each; each opens a sign-in page, and the **owner** signs in. Done when the roles are set and, for a sign-in now, both tools answer.
9. **Doctor.** In `~/hi-quality-kit` run `bun scripts/doctor.ts`. Done when it ends with `All checks ok.` and prints no `warn` line, or its only `warn` lines are ones the owner chose to keep. A `FAIL` line for the judge role: back to step 8. Any other `FAIL` line: run step 5 again, then this step again; still failing, report each failing line to the owner and stop. A `warn` line for the `advisor`, `task`, `smol` or `slow` role, or a Doop or Mobbin sign-in: back to step 8; the owner keeps it or fixes it. A `warn` line for `~/.omp/agent/AGENTS.md` or `~/.omp/agent/RULES.md`: show the owner the file, which loads in every session; they keep it or empty it.
10. **Report.** One message to the owner: the kit version, the doctor result, any warning left, and anything left for them. Then show them "Start a project" below.

## Start a project

Make an empty folder, start `omp` in it, and say:

> Read `~/hi-quality-kit/AGENTS.md` and follow it. New project: <your idea in your own words>.

What happens next (details in `METHOD.md`):
1. The agent interviews you in plain words and writes the docs. It fills in what you did not mention (devices, privacy, payments, backups and more) with sensible defaults and shows you a short summary.
2. It draws every screen in Doop and checks the design, then picks the stack (`STACKS.md`) and sets up the code with the kit's checks.
3. It builds one task at a time, and tests the product with stand-in agents: a fresh agent tries each main task in a real browser, plus accessibility, speed, copy, honesty and visual checks.
4. You get one-line progress notes and a plain-words question only when a decision is yours.

You can look at the designs and the staging site at any time and say what looks wrong. Trying it with real users is welcome but never required.

For an existing project, say: "Read `~/hi-quality-kit/AGENTS.md` and follow it. Add the kit to this project." The agent records today's lint and type problems as a baseline, so new code must be clean while old problems get cleared phase by phase (`METHOD.md` §8.3).

## Pipeline

Each step, its lead skill or agent, and the machine gate that holds it (`pipeline.json`; the diagram is `bun scripts/pipeline.ts`).

```mermaid
flowchart TD
  intake["1. Docs<br/>product-spec<br/>gate: editProblem"]
  stack["2. Stack<br/>research<br/>gate: checkVersions"]
  design["3. Design gate<br/>ux-ui<br/>gate: editProblem"]
  setup["4. Scaffold and kit<br/>create-verification-skill<br/>gate: lockMismatches"]
  test["5. Test first<br/>tdd<br/>gate: judge"]
  verify["6. Drive it<br/>verify-driver<br/>gate: prProblems"]
  review["7. Code review<br/>thermo-nuclear-code-quality-review<br/>gate: prProblems"]
  ui["8. Screen review<br/>interface-reviewer<br/>gate: prProblems"]
  security["9. Security review<br/>security-auditor<br/>gate: prProblems"]
  pr["10. PR<br/>pr<br/>gate: sizeGate"]
  merge["11. Merge<br/>pr<br/>gate: mergeGate"]
  phase["12. Phase exit<br/>ponytail-audit, burn-down<br/>gate: prProblems"]
  release["13. Release<br/>wizard<br/>gate: versionError"]
  intake --> stack
  stack --> design
  design --> setup
  setup --> test
  test --> verify
  verify --> review
  review --> ui
  ui --> security
  security --> pr
  pr --> merge
  merge --> phase
  phase --> release
```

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
| `agents/` | the review agents, each picking its model by OMP role; the skills hook records the clean verdicts of all but the approach reviewer and comment-sicko as PR evidence: `approach-reviewer` (the plan for money, sign-in or permissions code, before it is written, `@slow`), `thermo-nuclear-code-quality-review` (code, `@smol`), `verify-driver` (code, `@smol`), `interface-reviewer` (screens, `@smol`), `security-auditor` (money, sign-in, permissions, secrets, webhooks, `@slow`), `comment-sicko` (spawned by `no-comments` when the guard blocks a comment; not PR evidence, `@smol`) |
| `rules/`, `templates/.agents/rules/` | `hqk-job-profiles` (which skill leads each job), `hqk-agent-economy` (voice, tool and subagent choice, checks, token and time budgets) and `hqk-ui-profile` load in every session; every judged rule ships to every project (`tests/rule-cases.json` holds the judge-confirmed cases) |
| `extensions/` | `kit-health`: at session start, shows `✔ hi-quality-kit <version>` in the OMP status line; when the installed kit differs from this checkout, the checkout is behind its remote branch (fetched at most once a day) or a pinned plugin is missing, shows `⚠ hi-quality-kit out of date (N)` and sends the fix command as a warning and to the agent |
| `templates/` | What `init-project.ts` copies into a project |
| `scripts/` | `check.ts` (the `bun run check` runner), `install.ts`, `doctor.ts`, `init-project.ts`, `project-setup.ts` (route-tree and fresh-clone steps of `init-project.ts`), `freshness.ts` (pins against the newest releases), `pipeline.ts` (the diagram above), `bench.ts` (kit-on against kit-off on the tasks in `bench/tasks`), `lib.ts` (shared by the scripts) |

## For maintainers

**Updating a pin.** Change `versions.json` and `.omp-plugin/marketplace.json` together (a test fails when they disagree), run `bun run test`, then `bun scripts/install.ts` and `bun scripts/doctor.ts`. Every Monday the `freshness` workflow runs `scripts/freshness.ts` and keeps one open issue, "Freshness report", listing the pins behind their newest release; it closes the issue when none are.

**Releasing.** Every merged `feat`, `fix`, `perf`, `revert` or breaking PR is a release (`HARNESS.md`). CI checks the PR title and the version it sets; merging tags `vX.Y.Z` and publishes the GitHub release with notes from the merged PRs.

## Credits

Plugins are pulled from their authors' repos at pinned commits: [ponytail](https://github.com/DietrichGebert/ponytail), [mattpocock/skills](https://github.com/mattpocock/skills), [taste-skill](https://github.com/Leonxlnx/taste-skill), [anti-slop](https://github.com/miqdadbadjuber/anti-slop), [impeccable](https://github.com/pbakaus/impeccable), [security-audit-skill](https://github.com/cloudflare/security-audit-skill), [interfaces](https://github.com/jakubkrehel/skills), [emil](https://github.com/emilkowalski/skills), [database-skills](https://github.com/planetscale/database-skills), [hono](https://github.com/honojs/skills), [vercel agent-skills](https://github.com/vercel-labs/agent-skills), [expo](https://github.com/expo/skills), [stripe](https://github.com/stripe/ai), [docker](https://github.com/docker/skills), [antfu](https://github.com/antfu/skills), [playwright-best-practices](https://github.com/currents-dev/playwright-best-practices-skill), [supabase agent-skills](https://github.com/supabase/agent-skills), [opentelemetry-agent-skills](https://github.com/ollygarden/opentelemetry-agent-skills), [web-quality-skills](https://github.com/addyosmani/web-quality-skills), [resend-skills](https://github.com/resend/resend-skills), [trailofbits/skills](https://github.com/trailofbits/skills), [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), [modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance). Each keeps its own license.
`skills/no-comments`, `agents/comment-sicko.md`, `skills/create-verification-skill` and `skills/create-formal-verification-skill` are adapted from [cursor/plugins pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, Lauren Tan; `LICENSE` in each skill folder).
`skills/deslop`, `skills/thermo-nuclear-code-quality-review` and `agents/thermo-nuclear-code-quality-review.md` are adapted from [cursor/plugins cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) (MIT, Cursor). The lint template's Cloudflare-parity rules follow [cloudflare/oxlint-config](https://github.com/cloudflare/oxlint-config) (Apache-2.0) and load [@nkzw/oxlint-config](https://github.com/nkzw-tech/oxlint-config) (MIT) plugins.
