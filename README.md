# hi-quality-kit

You describe the product. OMP coding agents build it, test it and prove it works, with checks that run while the code is written, not only at the end.

Built for owners who do not write code, on OMP (oh-my-pi). **OMP only.**

## Why this exists

A coding agent writes code fast and says "done" early. If you cannot read code, you cannot tell a finished feature from one that only looks finished. The kit turns quality into machine checks the agent has to pass, so "done" means a check ran and passed, and every report says which checks ran.

You state goals and steer. The agent asks you only about money, steps that cannot be undone, things only a person can do (accounts, payments, legal agreements, store listings) and real conflicts between goals. Each question comes with a recommendation already picked.

## What the kit checks, and when

Code waits for the spec, app logic waits for a test, every edit shows its lint and type errors, a pull request waits for its review, and a release waits for a test behind every spec rule. Each step and the check that holds it: `METHOD.md` §1, §2 and §5.

Gates only get stricter. Loosening one needs your written decision in the project's `DECISIONS.md`, and a ratchet in CI fails any quiet loosening.

## What is packed in

- **Kit skills** for spec, UI, motion, test design, code cleanup and review.
- **Review agents** on the strong model: code quality, screens, and security. Kit agents name a role (`task`, `slow`), never a model brand, so any provider works.
- **Skill plugins** from the people who build the tools, pinned to exact commits: Stripe, Supabase, Vercel, Expo, Docker, Cloudflare security audit, Trail of Bits, Hono, PlanetScale and more (full list under Credits).
- **Design tools**: Doop for drawing and checking screens, Mobbin for real app references.
- **A pinned lint and test stack**: oxlint with type-aware rules, oxfmt, TypeScript, Vitest with a coverage floor, dependency-cruiser, jscpd, knip, gitleaks, commitlint and lefthook.
- **Project templates**: project docs (spec, flows, data, security, runbook and more), git hooks, CI, and the kit's guard and gate scripts.
- **Code intelligence**, so agents look up code structure instead of reading whole files, one tool per question (`AGENTS.md` "Code Intelligence & CLI Routing"):
  - **codebase-memory-mcp**: architecture, change impact and call paths, indexed per session.
  - **codegraph**: one MCP tool, `codegraph_explore`, that returns a symbol with its callers and source in one call.
  - **graphify**: a local graph of code, docs, SQL and config, with terse CLI lookups (`graphify def`, `callers`, `tests`, `query`) and a `GRAPH_REPORT.md` overview. Builds run without a model; the docs/PDF pass that spends LLM tokens runs only when you ask for it.
- **Fast command-line tools**: ripgrep, fd, bat, eza, fzf, zoxide, jq, btop, delta, sd, ast-grep and yq (the Python jq-syntax one). Short aliases only in your own interactive terminal, never in agent shells.

## Install

Start OMP, give your agent this repo's link and say "Install this." The agent does the steps below. It asks you only to type your password when Node needs installing, to decide whether the kit replaces plugins and skills you installed elsewhere, to restart OMP once, to pick models, and whether to sign in to Doop and Mobbin now or at your first project. The commands are for macOS and Linux shells.

### Agent: install steps
The owner gave you this repository and asked you to install it. Do every step below, in order, on the owner's machine. A step is done only when its check passes. Never skip, reorder, merge or replace a step, and never report the install as done before step 9 passes. Steps marked **owner** need the person: ask in one plain sentence, wait for the answer, then run the check yourself.

1. **OMP.** Run `omp --version`. Done when it prints `omp/19.4.3` or later. Older or missing: stop and tell the owner the kit runs on OMP only and needs 19.4.3 or later (`bun install -g @oh-my-pi/pi-coding-agent@19.4.3`).
2. **Bun and Node.** Run `bun --version` and `node --version`. Done when Bun prints `1.4.5` and Node prints `v22.13.0` or later. Bun differs: `curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.5"`. Node missing or older: install Node 22.13 or later with the system's package manager; **owner** types the password it asks for.
3. **Clone.** Folder `~/hi-quality-kit` missing: `git clone https://github.com/nzkbuild/hi-quality-kit ~/hi-quality-kit`. Folder present: `git -C ~/hi-quality-kit pull --ff-only`. Done when `~/hi-quality-kit/.omp-plugin/plugin.json` exists.
4. **Packages.** In `~/hi-quality-kit` run `bun install --frozen-lockfile`. Done when it exits 0.
5. **Kit install.** In `~/hi-quality-kit` run `bun scripts/install.ts`. It installs the pinned plugins, codebase-memory-mcp, codegraph, graphify, the command-line tools (`scripts/cli-tools.ts`), gitleaks, the MCP servers and the settings. The command-line tools come from apt (Debian/Ubuntu) or brew (macOS); without root or passwordless sudo it prints one `apt-get update && apt-get install …` line for the **owner** (with `sudo` when sudo exists, else to run as root) and carries on. Done when it prints `Done.` It stops when plugins from other marketplaces are installed, or when loose skill folders share a pinned skill's name: **owner** decides whether the kit replaces them (pinned plugin copies; loose skills move to `~/.omp/agent/skills-moved-by-hqk/<time>/`); on yes, run `bun scripts/install.ts --yes`; on no, stop and report that the kit cannot install beside them.
6. **PATH.** Run `command -v gitleaks`. Done when it prints `$HOME/.local/bin/gitleaks` (the kit's pinned copy). Anything else, or nothing: add `export PATH="$HOME/.local/bin:$PATH"` to the end of the owner's shell profile; step 7 checks it.
7. **Restart.** **owner** quits OMP (`/exit`), opens a new terminal, goes back to the same folder and runs `omp --continue`: plugins, rules, MCP servers, the kit's health check and the new `PATH` load only at start, and `--continue` keeps this conversation. Done when the owner reports the status line shows `✔ hi-quality-kit <version>` and `command -v gitleaks` prints `$HOME/.local/bin/gitleaks`.
8. **Models and sign-ins.** **owner**, in OMP: `/model` sets the default model (it plans and never writes code); `scripts/install.ts` sets the `task` role to `anthropic/claude-sonnet-5-5:low`, `smol` to `anthropic/claude-haiku-5-5:low` and `slow` to `anthropic/claude-opus-5-5:medium`, and resets them on every re-run; the advisor stays on a model cheaper than the default; the `slow` role (the kit's review agents) on the strongest reasoning model (set above); and the judge role on a TypeSafe `jev` model. An unset `task` or `slow` role falls back to the default; an unset advisor uses `slow`, then OMP's built-in strong-model list. Then ask the **owner** whether to sign in to Doop and Mobbin now or at the first project (`METHOD.md` §8.2). Now: you call one Doop tool and one Mobbin tool once each; each opens a sign-in page, and the **owner** signs in. Done when the roles are set and, for a sign-in now, both tools answer.
9. **Doctor.** In `~/hi-quality-kit` run `bun scripts/doctor.ts`. Done when it ends with `All checks ok.` and prints no `warn` line, or its only `warn` lines are ones the owner chose to keep. A `FAIL` line for the judge role: back to step 8. Any other `FAIL` line: run step 5 again, then this step again; still failing, report each failing line to the owner and stop. A `warn` line for the `advisor`, `task` or `slow` role, or a Doop or Mobbin sign-in: back to step 8; the owner keeps it or fixes it. A `warn` line for `~/.omp/agent/AGENTS.md` or `~/.omp/agent/RULES.md`: show the owner the file, which loads in every session; they keep it or empty it.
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

## What is in here

Process: `METHOD.md`. Each pipeline step, its lead skill and the machine gate that holds it: `pipeline.json`. Pins: `versions.json` and `.omp-plugin/marketplace.json`. Project files: `templates/`.

| Path | What |
|---|---|
| `skills/` | `product-spec`, `ux-ui`, `ux-motion`, `deslop`, `thermo-nuclear-code-quality-review`, `burn-down`, `create-verification-skill`, `create-formal-verification-skill`, `graphify` (local graph lookups; never the hosted graphify MCP) |
| `agents/` | the review agents, whose clean verdicts the skills hook records as PR evidence: `thermo-nuclear-code-quality-review` (code), `interface-reviewer` (screens), `security-auditor` (money, sign-in, permissions, secrets, webhooks); `verify-driver` and `comment-sicko`, one-version bridges so a project on kit 2.6.1 or older can pass its old gates on the upgrade PR |
| `extensions/` | `caveman-voice`: adds the ultracave reply rules to every session and subagent prompt. `kit-health`: shows `✔ hi-quality-kit <version>` in the OMP status line, or `⚠ hi-quality-kit out of date (N)` with the fix command, plus missing command-line or graph tools and a missing or stale index of the current project. `kit-flow`: a live flow panel above the editor in kit projects (`/flow` hides or shows it), updated during the turn: the IPD stage graph with the task-loop sub-graph, worked out from the repo and from what the agent ran (prove attempts, review rounds, PR and CI from its own `gh` output, open `ask`, guard blocks). The title bar shows percent done, time left (from two finished nodes on) and elapsed time. It repeats nothing OMP already shows: the todo list stays in OMP's todo widget (no panel outside kit projects; `/flow` there says so), model, context and cost in OMP's footer, the running tool, tokens per second and subagents in OMP's own rows, and the kit's one-line status shows only while the panel is hidden. Static (no spinner, fade or pulse; the clocks repaint once a second) under `NO_COLOR`, `CI`, `NO_MOTION`, `REDUCED_MOTION` or `TERM=dumb`, without a TTY, or with `HQK_FLOW_STATIC=1`. Also adds the flow state to the agent's prompt, reminds the agent when a turn ends with the loop half done and when a todo list in a kit project leaves out any of the METHOD §2 steps |
| `scripts/` | `install.ts`, `doctor.ts`, `init-project.ts`, `project-setup.ts`, `freshness.ts`, `pipeline.ts` (reads `pipeline.json`), `lib.ts`, `doctor-lib.ts`, `cli-tools.ts` (the command-line tools: `--check`, `--dry-run`, `--uninstall`; uninstall removes only what it created and never removes apt packages) with `cli-table.ts` (the tool list), `cli-env.ts`, `cli-checks.ts` and the shell module `hqk-shell.sh` (sourced from one marked block in `~/.bashrc` / `~/.zshrc`, each backed up once to `<rc>.hqk-backup`; `HQK_NO_ALIASES=1` turns the aliases off), `code-intel.ts` (codegraph MCP entry, index freshness), `bench-context.ts` with `bench-context-lib.ts` (token benchmark on `tests/fixtures/bench-context/`, results in `docs/bench-context.md`) |

## Gaps (named, not hidden)
- OMP has no per-server MCP tool allow-list, so every codebase-memory-mcp tool schema rides in each session's context; codegraph keeps its single default tool. The main session's guard blocks the codegraph MCP tool and the `graphify`, `fd` and `ast-grep` commands, so those lookups run in subagents; widening that guard needs an owner DECISIONS row.
- The kit is OMP-only: it installs no Codex or Claude Code hooks for codegraph or graphify. Someone running Codex on a kit project trusts its hooks once with `/hooks`; only a person can do that.
- graphify's docs and PDF pass spends LLM tokens, so it never runs by itself; code graphs build without a model (`GRAPHIFY_BACKEND=none`). graphify 0.9.130's `update` has no `--code-only` or `--no-viz` flag; it is AST-only and still writes `graph.html` into the ignored `graphify-out/`.
- An index built from the command line is not watched: codebase-memory-mcp re-indexes and watches a project when a session opens it (`auto_index`), and codegraph and graphify refresh through their watcher and the lefthook post-commit, post-checkout and post-merge steps. `doctor` warns when an index is older than the last commit; after a commit that changes no file (`git commit --allow-empty`) `graphify update` leaves `graph.json` untouched, so that warning stays until the next real change.
- The command-line installer's fallbacks for `eza` and `delta` where apt lacks them (Ubuntu 22.04, Debian 12) are tested with stub binaries: a failed release download falls to `cargo install --locked`, then to a warning. A successful release download and brew on macOS are not tested; eza ships no macOS release binary.
- Stacks other than plain TypeScript/Bun are not yet proven (`STACKS.md`).
- AI stand-in gates are procedures; no project has run them on a real UI yet.
- A judged rule fires after the output it judges, so the output already ran. A safety rule's flag (no gamed checks, untrusted input, honest done, no skipped steps) then blocks `gh pr create` until the fix and a new clean review; the other rules only remind. Judged rules fire only when the judge role is a TypeSafe jev model, which `doctor` requires.
- Baselines cover oxlint with TypeScript diagnostics, dependency-cruiser edges and jscpd clones. knip, docs check and a scaffold's own `check-types` (vue-tsc, svelte-check) have none, so existing code clears them at adoption (`METHOD.md` §8.3).
- The guard reads command text, not the shell: a write hidden behind a script file it cannot read (`bash x.sh` where `x.sh` writes code) passes the hook; `bun run check` and the diff review still see the result.
- Nothing checks that a `verify-<app>` drive ran for a task beyond CI's `bun run journeys` when the project defines it; the PR's evidence paths and the reviewer are the check.
- "Looks good" has no detector beyond the visual judge and the owner's eye.
- An agent with full repo access can still edit the kit lock or CI; the ratchet makes it visible and fails by default, and the base-branch ratchet in CI plus diff review are the backstop.
- Steps, docs or text that change nothing, and paid-for text that does nothing, have no detector.

## For maintainers

**Updating a pin.** Change `versions.json` and `.omp-plugin/marketplace.json` together (a test fails when they disagree), run `bun run test`, then `bun scripts/install.ts` and `bun scripts/doctor.ts`. Every Monday the `freshness` workflow runs `scripts/freshness.ts` and keeps one open issue, "Freshness report", listing the pins behind their newest release; it closes the issue when none are.

**Changing the kit and releasing:** `CLAUDE.md`.

## Credits

Plugins are pulled from their authors' repos at pinned commits: [ponytail](https://github.com/DietrichGebert/ponytail), [mattpocock/skills](https://github.com/mattpocock/skills), [taste-skill](https://github.com/Leonxlnx/taste-skill), [anti-slop](https://github.com/miqdadbadjuber/anti-slop), [security-audit-skill](https://github.com/cloudflare/security-audit-skill), [interfaces](https://github.com/jakubkrehel/skills), [emil](https://github.com/emilkowalski/skills), [hono](https://github.com/honojs/skills), [vercel agent-skills](https://github.com/vercel-labs/agent-skills), [expo](https://github.com/expo/skills), [stripe](https://github.com/stripe/ai), [docker](https://github.com/docker/skills), [antfu](https://github.com/antfu/skills), [playwright-best-practices](https://github.com/currents-dev/playwright-best-practices-skill), [supabase agent-skills](https://github.com/supabase/agent-skills), [opentelemetry-agent-skills](https://github.com/ollygarden/opentelemetry-agent-skills), [web-quality-skills](https://github.com/addyosmani/web-quality-skills), [trailofbits/skills](https://github.com/trailofbits/skills), [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), [codegraph](https://github.com/colbymchenry/codegraph), [graphify](https://github.com/Graphify-Labs/graphify), [uv](https://github.com/astral-sh/uv), [ripgrep](https://github.com/BurntSushi/ripgrep), [fd](https://github.com/sharkdp/fd), [bat](https://github.com/sharkdp/bat), [eza](https://github.com/eza-community/eza), [fzf](https://github.com/junegunn/fzf), [zoxide](https://github.com/ajeetdsouza/zoxide), [jq](https://github.com/jqlang/jq), [btop](https://github.com/aristocratos/btop), [delta](https://github.com/dandavison/delta), [sd](https://github.com/chmln/sd), [ast-grep](https://github.com/ast-grep/ast-grep), [yq](https://github.com/kislyuk/yq), [modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance). Each keeps its own license.
`skills/create-verification-skill` and `skills/create-formal-verification-skill` are adapted from [cursor/plugins pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, Lauren Tan; `LICENSE` in each skill folder).
`skills/deslop`, `skills/thermo-nuclear-code-quality-review` and `agents/thermo-nuclear-code-quality-review.md` are adapted from [cursor/plugins cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) (MIT, Cursor). The lint template's Cloudflare-parity rules follow [cloudflare/oxlint-config](https://github.com/cloudflare/oxlint-config) (Apache-2.0) and load [@nkzw/oxlint-config](https://github.com/nkzw-tech/oxlint-config) (MIT) plugins.
