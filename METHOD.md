# The method

The owner states goals and steers. The agent does everything else and proves quality with machine checks. Rules: `rules/hqk-core.md` and `AGENTS.md`. All work runs in OMP.

## 1. Pipeline
1. Intake: `product-spec` writes the docs (§3) and a plain summary for the owner.
2. Stack from `STACKS.md`, versions verified and pinned in TRD §3 (`package.json` holds the same exact pins).
3. Design in Doop (§4), design gate (§5), audit (§6), frames `ready_for_dev`. No screen code before the design gate passes.
4. Scaffold, `init-project.ts`, IPD 0.x until `bun run check` passes and `verify-<app>` exists.
5. IPD task loop (§2) per task; phase exit (§5) per phase.
6. Release: plain summary; owner-only steps as `wizard`. Operate per RUNBOOK. A new idea goes back to step 1.

Each step's lead skill and the machine gate that holds it: `pipeline.json`. The owner is asked only at the points `rules/hqk-core.md` lists. Where a project stands (step, IPD task, task-loop step, next, owner actions) is worked out from the repo by `extensions/kit-flow.ts`: in the `/flow` panel (or the footer while the panel is hidden) and in the agent's prompt.

## 2. IPD task loop (every task)
1. Read the task and the AFD, BSD, CAPABILITIES, DBD parts and Doop frames it names. A `draft` frame blocks the task. Explore code through the graph tools first, one tool per question (`AGENTS.md` "Code Intelligence & CLI Routing"), and read line ranges, not whole files.
2. Branch from `staging`: `feat/<task>` or `fix/<thing>`.
3. Risky task (money, sign-in, permissions, secrets, webhooks, parsers, retries, concurrency): plan before code. The default model writes a short threat model for the PR body: what goes wrong through a plausible call or input. A `security-auditor` in plan mode turns each item into a test case; a `task` agent writes those tests, watches them fail, then builds until they pass. Every task: write the test from "Done when" and watch it fail (`tdd`), then the smallest code that passes (`ponytail`). UI parts from the registry; screens follow the frame.
4. Tick the IPD task, put its minutes and tokens in the progress table, and commit; then prove it: `bun run check`, the task's tests, and a `verify-<app>` drive of every feature the task touched (feature file added or updated in the same PR), evidence saved. CI runs `bun run journeys` when the project defines it. Screens: compare with the frame at 390 and 1440 wide. Code covered by a formal `verify-<area>` skill: run its check. Money, permissions, retries or concurrency without one: run `create-formal-verification-skill` first.
5. Review the final committed HEAD once with the agents `rules/hqk-core.md` "Reviews" names; a docs-only diff needs none. Commit `.omp/evidence/`, where the hook records each clean verdict. Before a re-review, each blocker the fix addresses gets a test that fails on the reviewed sha, and all earlier repros pass. At most 2 rounds, which the hook enforces. Still blocked after the second: start a new branch from the base carrying only the part to keep (cherry-pick or rewrite), or a redesign from step 3; tell the owner in one line, never ask; a second restart on one task is reported to the owner (D104).
6. Every issue from step 4, and every behaviour bug a step 5 review finds: failing test, journey or property first, then the fix, then step 4 again.
7. PR into `staging` (`pr`): task id, checks run, evidence paths, docs touched, sweep. CI green → merge → delete the branch.
8. Tell the owner in one plain line what changed for them.

Estimates: tasks sized S/M/L; tokens and minutes from the budgets in `rules/hqk-core.md` (say "uncalibrated" until a phase records actuals); owner-only steps. Format: "Phase 1: 14 tasks (9 S, 4 M, 1 L), about 4.4M tokens and 12 hours (uncalibrated), 2 owner steps."

## 3. Docs
Order of change: PRD feature → DECISIONS row → CAPABILITIES → BSD → code. Templates: `templates/docs/`. `Size:` near the top of the PRD sets the doc set; the docs check enforces the budget and the shapes.

| Size | When | Docs | Budget |
|---|---|---|---|
| small | One user or a small trusted group; no money, no sign-in for others, no other people's personal data | CLAUDE.md, PRD (folds in flows, screens, risks, privacy), DECISIONS, TRD (folds in architecture), DBD, IPD, VERIFICATION | 4,000 words |
| medium | Sign-in, roles, or other people's personal data | small + CAPABILITIES, SECURITY, BSD, AFD, RUNBOOK | 12,000 words |
| large | Money, regulated data, several services or teams | every template | none |

A doc the size does not list is not written; a reference to it reads its host (flows, screens and risks → PRD; architecture → TRD). An empty section is deleted.

## 4. Design (Doop)
1. References: Mobbin (`search_screens`, `search_flows`), Doop inspiration, `modern-web-guidance` for each behaviour.
2. Tokens, components and two guides (look; placement and patterns) before screens.
3. Pages by area, rows by flow, left to right in the order a person moves. Frame name: `page.row.step · code · title · moment`.
4. Every state is a frame: empty, loading, error, disabled with its reason, each tab and filter, phone and desktop, each role where it differs. Emails, PDFs, printed output and admin screens too.
5. `get_frame_screenshot` after every create or significant edit.
6. Design gate and audit clean → the agent marks frames `ready_for_dev` and sends the owner the main screens. The owner may veto a frame (back to `draft`); no answer means proceed.
7. A design change starts on the canvas, then DBD, then code; the changed frame returns to `draft`.
8. Doop not signed in: draw each screen and state as static HTML in `design/`, screenshot at 390 and 1440 into `design/frames/`, run the design gate on those. Import into Doop when the owner signs in. Mobbin unavailable: use Doop inspiration or `web_search` and note it in VERIFICATION.

## 5. Gates
A fresh agent is a `task` subagent given only what the gate names. Every run goes in `VERIFICATION.md` with its evidence file under `evidence/`. The task check (§2 step 4) and review (§2 step 5) run on every task; the rest:

| Gate | When | Passes when |
|---|---|---|
| Docs audit | After the design gate, before `ready_for_dev`; before each phase | Reviewers (§6) report no blocker |
| Design gate | Before `ready_for_dev` | A fresh agent with the PRD goal, one persona and the frame screenshots in row order names its next step at each frame with no stuck point; visual judge passes |
| Persona usability | Phase end, on staging | Per PRD persona, a fresh agent completes every AFD main flow in a real browser at 390 and 1440; every stuck point is a defect fixed before the gate passes |
| Accessibility | Phase end | `better-interface` on every main flow: no blocker; axe-class scan: zero serious or critical on every screen and state; every main flow keyboard-only; contrast pairs pass (contrast MCP) |
| Performance | Phase end | Core Web Vitals (`core-web-vitals`) under throttled mobile network and CPU meet TRD §6 on every main screen; `fix-layout-shift` finds no shift; `animation-performance` finds no dropped frame |
| Copy | Any user-facing text | Reading grade at or below DBD §6; a fresh agent shown one screen says what it is for and the next step, matching the AFD |
| Visual judge | Design gate and phase end | A judge model that did not build it scores each screen at 390 and 1440 against its frame with the `VERIFICATION.md` rubric; every line 4 of 5 or more |
| Honesty and trust | Before release | A `reviewer` finds no dark pattern; every destructive action has undo, or a confirmation where undo is impossible (`better-writing`); every error says what happened and what to do |
| Phase exit | Phase end | `ponytail-audit` and audit clean; gates above passed; `burn-down` ran and `.omp/baseline.json` is smaller (or gone); `improve-codebase-architecture` ran on the phase's hot spots (its ADRs are DECISIONS rows, its glossary `docs/GLOSSARY.md`; it asks the owner nothing) and its top candidate is an IPD task; PRD §9 risks reviewed; IPD progress recorded |

Design gate and visual judge take at most 5 frames per run; a larger set splits across more runs and every frame is judged.

## 6. Audits
Reviews are the biggest cost: never review the same diff twice. Audits scale with the PRD `Size`:

| Size | Audit before each phase | Re-verify after fixes |
|---|---|---|
| small | one `reviewer`, all four lenses | none |
| medium | one `reviewer`, all four lenses | one pass |
| large | two, one `task` batch: docs (decisions, scope) and flows (permissions, canvas) | one pass |

Lenses: decisions sweep (superseded decisions still stated); permissions and flows (CAPABILITIES × AFD × BSD); scope, plan, stack (PRD ↔ IPD coverage, order, stranded references); canvas (guides, tokens, frames against the docs). Decide each technical finding with a DECISIONS row; only the owner questions in `rules/hqk-core.md` go to the owner. Fixers: one owner per file.

## 7. Setup and guards
- Install, settings and model roles: `scripts/install.ts`; `scripts/doctor.ts` checks them and says what to fix. Kit agents name roles, never provider models.
- Project guards and gates live in `templates/.omp/` and are kit-managed (read-only in a project). Their block messages say how to proceed; what runs where: `LINT.md` §8.
- A kit upgrade's `.omp/kit-lock.json` change passes with an agent DECISIONS row naming it; only a gate loosening needs Who = `owner`.
- MCP: Doop, Mobbin (sign in before the design step, §8.2), `codebase-memory-mcp`, `codegraph`, `antislop-contrast`. Others need a DECISIONS row. graphify runs as a CLI and a lefthook step, not as an MCP server (D110).

## 8. Starting
### 8.1 New machine
Machine setup: `README.md` "Install", every step in order. Kit maintenance: `CLAUDE.md`.

### 8.2 New project
1. Repo with `staging` (default) and `main` (release PRs only, `vX.Y.Z` tags). Hotfix: `fix/…` from `main`, merged into both.
2. Copy `templates/docs/`, `templates/CLAUDE.md`, `templates/AGENTS.md`; run `product-spec`; pick the stack from `STACKS.md`, pinned in TRD §3. No code yet.
3. Before the design step, the owner signs in to Doop and Mobbin: call one tool of each once; `bun <kit>/scripts/doctor.ts` warns until both are signed in.
4. Doop (§4), design gate and audit until clean.
5. Scaffold, `bun <kit>/scripts/init-project.ts .`; IPD 0.2 clears the first check, 0.3 runs `create-verification-skill`; 0.1–0.3 ship as one branch and one PR, opened after 0.3; once it is merged the owner runs §8.4. No other branch starts until that PR is merged into `staging`: a branch without the kit commit runs no hooks and formats with oxfmt defaults. Then the task loop (§2).

### 8.3 Existing project
1. Branch from `staging`; `bun <kit>/scripts/init-project.ts .` and the baseline commands it prints. Commit as the kit commit: old lint, type and import-edge violations recorded, new ones fail. Merge it into `staging` before any other branch starts; then the owner runs §8.4.
2. `create-verification-skill` before changing anything; `create-formal-verification-skill` on the riskiest promise where code holds money, permissions, retries or concurrency.
3. Write the missing docs from the code (`product-spec`: what exists, then what the owner wants). Screens: run the design gate (§5) on screenshots of the existing screens and record it.
4. Clear what no baseline covers (knip, docs check) until `bun run check` passes; each kept exception gets a DECISIONS row. Then the task loop (§2).
5. Upgrading from kit 2.6.1 or older: re-run `init-project.ts`. It moves the project's own module-boundary rules out of `.dependency-cruiser.mjs` into `.dependency-cruiser.project.mjs` (never overwritten), formats what it writes and removes untracked retired evidence. When `staging`'s old gates ask for `verify-<sha>` and `comments-<sha>` evidence, commit, spawn `verify-driver` and `comment-sicko` on the upgrade branch (one-version bridges, D113) and commit `.omp/evidence/`. Gate changes the ratchet still lists need an owner row: the owner runs `bun .omp/scripts/approve.ts` in a terminal, which judges with the base branch's ratchet (the one CI runs), shows the row, asks y/N, checks the row clears the ratchet and commits it; agents cannot run it. CI judges an upgrade with `staging`'s ratchet, so the kit-upgrade allowances (LINT §6) start with the upgrade after the one that brings them; the first upgrade from 2.6.1 needs one owner row for everything the old ratchet lists. Upgrading from kit 2.1.0: re-run `init-project.ts`; it deletes retired kit scripts and unedited retired docs and names the edited ones to clear by hand (risks move to PRD §9). If it skipped `lefthook.yml`, delete its `pre-push` job by hand. Either way the owner adds a DECISIONS row naming `lefthook.yml`: dropping the job removes a hook command.

### 8.4 Server-side protection (owner, once per repo)
The guard and CI run in the repo the agent controls; only GitHub can enforce them. After the kit commit is merged into `staging`, the **owner** runs, in the project with `gh` signed in as a repo admin:
```sh
gh api -X POST "repos/{owner}/{repo}/actions/policies" --input .github/actions-policy.json
gh api -X POST "repos/{owner}/{repo}/rulesets" --input .github/ruleset.json
```
Run the first command only in a public repo (private and internal repos are not affected): since December 2, 2026 GitHub blocks `pull_request_target` there unless an Actions event policy allows it, and a blocked `gates` run ends in `startup_failure` with no jobs. The policy `hqk-gates-pull-request-target` allows that event for `.github/workflows/gates.yml` only.
The ruleset `hqk-protect` covers `main` and `staging`: no force push, no deletion, no direct push (PRs only, no approval required), and two GitHub Actions jobs green before merge. `check` runs the PR's own code, so it proves the PR passes its own checks, not that it kept them. `gates` (`.github/workflows/gates.yml`) runs on `pull_request_target`: GitHub takes that workflow from the default branch, and it runs only the base tree's gate-ratchet and `gates.ts` against the PR head through git, with nothing from the head installed or run. That is where a loosened gate file, a changed workflow or a missing owner row fails a PR. The kit owner applies the kit's own `.github/actions-policy.json` and `.github/ruleset.json` (`main`; `check`, `clean-install` and `gates`) once, with the same two commands in the kit repo. Change a ruleset in the repo's Settings → Rules. Known limit: any token with admin rights on the repo, the owner's `gh` login included, can delete or edit a ruleset (`gh api -X DELETE repos/O/R/rulesets/ID`), so agents must not work with an admin token. Also known: a PR can add its own workflow with a job named `gates` that reports green, and a required check matches by name and app; GitHub's ruleset rule that pins required workflows needs an organization plan, so on a personal repo check that the `gates` run on a PR comes from `gates.yml`. A checker bump (oxlint, typescript, knip and the other gate tools, or a package the base `.oxlintrc.json` loads as a jsPlugin) and any change to `workspaces`, `overrides` or the install fields needs an owner row naming `package.json` (and `bun.lock`), as a kit upgrade does. Only the checker packages' own `bun.lock` entries are compared, not their dependencies. Retargeting a PR re-runs `gates` but not `check`. Any change to `jsPlugins`, to a local plugin file or to `.dependency-cruiser.mjs` needs an owner row too: their code runs in `check`. In the kit repo `gates.yml` runs no gate ratchet (the kit has no `.omp/kit-lock.json`), so a kit PR that changes the kit's own CI or gate scripts is caught only by review.
