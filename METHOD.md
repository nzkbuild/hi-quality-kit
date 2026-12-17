# The method

The owner states goals and steers. The agent does the rest and proves quality with machine checks. Rules: `rules/hqk-core.md`, `AGENTS.md`.

## 1. Pipeline
1. **Spec.** `product-spec` writes the docs (§3) and a plain summary for the owner.
2. **Stack.** Pick from `STACKS.md`. Verify the versions and pin them in TRD §3; `package.json` holds the same exact pins.
3. **Design** (screens only). `ux-ui`, then Doop (§4), before any scaffold or screen code. No screen code before the design gate passes.
4. **Scaffold.** Run `bun <kit>/scripts/init-project.ts .`. Do IPD tasks 0.x until `bun run check` passes and a `verify-<app>` skill exists (`create-verification-skill`).
5. **Build.** Run the task loop (§2) for each IPD task, and the phase-end gates (§5) at the end of each phase.
6. **Release.** After a phase passes its gates (§5), open a release PR from `staging` into `main`; CI refuses it while a gate row is missing or stale, and while the verifier has no clean verdict on the release's code. Merging tags `vX.Y.Z` and starts the `deploy` job in `check.yml` (see Autonomy levels): it deploys, drives the live app with `verify-<app>`, and at L3 rolls back on a failed drive. The `package.json` needs `deploy`, `verify:live` and `rollback` scripts (TRD §5e); the job's preflight fails before any deploy when one is missing. A failed drive at L1 or L2 is the owner's call; the fix then goes through the task loop. Send the owner a plain summary. Steps only the owner can do go through `wizard`.
7. **Operate.** Alerts and service levels come from TRD §5c. A bug in production: roll back when users are hurt, find the cause (`diagnosing-bugs`), then fix it through the task loop with a failing test first. Once per phase, `bun outdated`; updates are a `fix` task like any other, pins stay exact.

## Autonomy levels

The project's `CLAUDE.md` holds `Autonomy: L1|L2|L3`; `kit-setup` sets it. Default L2.

- **L1:** the agent opens the release PR; the owner merges it and approves each deploy.
- **L2:** the agent merges the release PR once CI and the verifier's clean verdict are in. The `deploy` job in `check.yml` waits for the owner's approval in the `production` environment.
- **L3:** as L2, with no reviewer on `production`, and the deploy job rolls back on a failed live drive. Set only by an owner DECISIONS row naming N clean L2 releases; then `gh variable set AUTONOMY_LEVEL --body L3`.

The deploy job runs the TRD §5e command (`bun run deploy`, which needs a `deploy` script in `package.json`; a host-hook project adds a script that runs its hook), then `bun run verify:live`. It runs on pushes to `main` only.

## 2. Task loop
Each task runs through `kit-mode`, which picks one pstack playbook and ends at the gates below.
1. **Read** the task and the doc sections and frames it names.
2. **Branch** from `staging`: `feat/<task>` or `fix/<thing>`.
3. **Test first.** Write the test from "Done when" and watch it fail, then write the smallest code that passes. For a risky task (money, sign-in, permissions, secrets, webhooks, parsers, concurrency), write a short threat model first, and turn each item into a failing test. When the promise depends on the order of events (retries, concurrency, sync across devices, a payment or sign-in state machine), also run that area's formal `verify-<area>` skill, or `create-formal-verification-skill` when the area has none; each counterexample becomes a failing test.
4. **Prove.** Run `bun run check`, the task's tests and the journeys for the routes the change touches (CI runs them all), then drive every feature the task touched with `verify-<app>` and save the evidence under `evidence/`. Screens: compare against the frame at 390 and 1440 px wide. Then tick the IPD task.
5. **Review** once, at the end (`rules/hqk-core.md` "Reviews"). Fix blockers in one commit, with a failing test for each behaviour bug. A new blocker in the second review that comes with a named fix gets one more fix and a third review; stop and tell the owner when the same blocker returns or the third review is still blocked.
6. **PR** into `staging` (`pr` skill): task id, checks run, evidence paths, and the review's non-blocking findings. When CI is green, merge and delete the branch.
7. **Tell** the owner in one plain line what changed for them.

A mistake that repeats goes in `docs/LESSONS.md` (`rules/hqk-core.md` "Lessons").

## 3. Docs
Templates are in `templates/docs/`. `Size:` near the top of the PRD sets the doc set; `bun run check` enforces it.

| Size | When | Docs |
|---|---|---|
| small | One user or a small trusted group; no money, no sign-in for others, no other people's personal data | CLAUDE.md, PRD (flows, screens, risks, privacy), TRD (architecture, operations), DBD, IPD, VERIFICATION, DECISIONS, LESSONS |
| medium/large | Sign-in, roles, money or other people's personal data | small + SECURITY |

Word budget for `docs/*.md` (`bun run check`): small 4,000, medium 12,000, large 24,000. DECISIONS, LESSONS, IPD and VERIFICATION are ledgers and are not counted. Delete empty sections. Change order: PRD, then a DECISIONS row, then code.

## 4. Design
Lead skill is `ux-ui`; the `better-*` skills own their domains (`better-colors` tokens, `better-typography` type, `better-layout` structure, `better-accessibility` contrast and focus, `better-writing` copy, `better-ui` surfaces).
1. **Turn on the tools:** `o2ctl mcp mount doop` and `o2ctl mcp mount mobbin`. They are off by default.
2. **Doop on a headless VPS** has no browser for OAuth. The owner stores the key once, through `wizard`: `mkdir -p -m 700 ~/.config/doop && (umask 077; read -rs k; printf %s "$k" > ~/.config/doop/key) && chmod 600 ~/.config/doop/key`. The agent mounts without the key in any argv: `jq -n --rawfile k ~/.config/doop/key '{url:"https://doop.design/mcp",headers:{Authorization:("Bearer "+$k)}}' | o2ctl mcp mount doop --replace -`. `o2ctl` here only offers `services`, so `mcp mount` and its stdin form are unverified: when `o2ctl mcp mount --help` shows no stdin config, set the key in the MCP server's env through the same file instead. The guard blocks a literal `dpk_…` key, any other command that names the key file, and read or search tools aimed at it.
3. **References:** Mobbin screens and flows, Doop inspiration. When Mobbin returns an image URL, download it (`curl -o /tmp/ref.png <url>`) and `read` the local file; never write a decoder.
4. **Tokens first, then one sample screen.** Draw the colour and type tokens and ONE main screen. The owner approves both before the agent draws any other frame. No answer: stop design and ask again; an unattended run records the pick as a DECISIONS row and continues only with the tokens, never the other frames.
5. **Every state is a frame:** empty, loading, error, disabled, phone and desktop. Run `get_frame_screenshot` once per batch of frames and fix what it shows before the next batch.
6. **Check:** when the design gate passes, frames are `ready_for_dev` and the owner sees the main screens. The owner may veto a frame; no answer means proceed.
7. **Doop not signed in:** draw static HTML in `design/`, screenshot it at 390 and 1440, and run the gate on those.

## 5. Phase-end gates
A fresh agent is a `task` subagent given only what the gate names. Record each run in `VERIFICATION.md`, with its evidence under `evidence/`. The gate agents are independent: the ones that read (Docs audit, Copy, Honesty and trust, the audit in Phase exit) run beside one browser gate at a time, and Performance runs alone, last, so no load skews its timings.

Gate agents work in their own worktree at the release sha (`git worktree add /tmp/gates-<short sha> <sha>`), so a branch switch in the main session never changes what they judge. Fix what a gate finds on the release-prep branch itself; one review covers those fixes with the rest of the prep. Before opening the release PR, `bun .omp/scripts/gates.ts origin/main staging HEAD` lists every missing gate row, and `git log --format=%s origin/main..HEAD | bun .omp/scripts/release.ts check origin/main` the version CI wants.

Release scope: since the last tag, a gate covers the screens and flows the diff touches in full, plus a smoke pass of the rest (each page loads at 390 and 1440 with no console error). Its report names both lists. A release that ships nothing a visitor gets (no shipped code, assets, content or dependencies changed) records the browser and content gates as `carried`, citing the last report; the Docs audit and the Phase exit always run (`.omp/scripts/gates.ts`).

| Gate | Passes when |
|---|---|
| Design gate (before `ready_for_dev`) | A fresh agent with the PRD goal and the frames in order names its next step at each frame without getting stuck; AND `interface-reviewer` (design-frames mode: the frame screenshots in order plus the PRD goal) ends `Verdict: clean`; AND `bun ~/hi-quality-kit/templates/.omp/scripts/frame-overlap.ts < frame.json` exits 0 for every frame (no two leaf text boxes overlap, none is cut by its frame; boxes come from the Doop node tree, or `getBoundingClientRect()` of the leaf text elements for static HTML; run from the kit copy, no project `.omp` exists yet). The design-stage rubric scores are advisory |
| Usability | For each PRD persona, the `browser` agent completes every main flow in headless Chromium at 390 and 1440 and reports console errors |
| Accessibility | `better-interface` reports no blocker; an axe scan finds zero serious or critical issues; the `browser` agent's Lighthouse accessibility score is 100; every main flow works keyboard-only |
| Performance | The `browser` agent's check 4 (`agents/browser.md`), on the routes TRD §6 names, the same each release: Lighthouse CLI with simulated mobile throttling, 5 runs per route, and the median meets the TRD targets for LCP and CLS; INP is the median of 5 taps traced under CPU 4x. The report also gives the last release's medians and the machine's load average |
| Phase exit | `ponytail-audit` is clean; `burn-down` shrank `.omp/baseline.json`; `maintain-verification-skill` ends clean or changed; `maintain-formal-verification-skill` ends every formal check in sync, updated or with its bugs reported; IPD progress is recorded |

## 6. Starting
**New machine:** `README.md` "Install".

**New project:**
1. Create a repo with `staging` (the default branch) and `main` (release PRs only, `vX.Y.Z` tags).
2. Copy `templates/docs/`, `templates/CLAUDE.md` and `templates/AGENTS.md`, then run `product-spec`. No code yet.
3. Design (§4), then scaffold (§1 step 4). Tasks 0.1–0.3 ship as one PR. After it merges, the owner runs the server-side protection below once.

**Existing project:**
1. Branch from `staging`. Run `bun <kit>/scripts/init-project.ts .` and the commands it prints: the format pass (`bun x oxfmt --write .`, the Ultracite format) and the lint baseline re-init. Old lint and type errors are recorded as a baseline; new ones fail. An old `.oxlintrc.json` or `.oxfmtrc.json` moves to `.bak`; project rules go into `oxlint.project.json` (`LINT.md` §3).
2. Run `create-verification-skill` before changing anything.
3. Write the missing docs from the code (`product-spec`), then start the task loop.
4. To upgrade the kit, re-run `init-project.ts`. If a kit gate gets looser, the owner approves it by running `bun .omp/scripts/approve.ts` in their own terminal; agents cannot run it.

**Server-side protection (owner, once per repo, `gh` signed in as admin):**
```sh
gh api -X POST "repos/{owner}/{repo}/actions/policies" --input .github/actions-policy.json   # public repos only
gh api -X POST "repos/{owner}/{repo}/rulesets" --input .github/ruleset.json
OWNER=$(gh api user --jq .login)
ID=$(gh api "users/$OWNER" --jq .id)
printf '{"reviewers":[{"type":"User","id":%s}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' "$ID" | gh api -X PUT "repos/{owner}/{repo}/environments/production" --input -   # L1 and L2: owner approves each deploy; L3: set "reviewers":[]
gh api -X POST "repos/{owner}/{repo}/environments/production/deployment-branch-policies" -f name=main -f type=branch   # only main may deploy
gh secret set DEPLOY_TOKEN --env production   # environment secret: only the production-gated deploy job reads it, never other workflows
```
The ruleset protects `main` and `staging`: no force push, no deletion, PRs only, and the `check` and `gates` jobs must be green. `gates` runs the base branch's gate ratchet against the PR, so a PR cannot loosen its own gates. Known limit: an admin token can edit rulesets, so agents never work with one.

**Deploy approval (limit):** the reviewer is the owner's login, and `prevent_self_review` stays off so the owner can approve a run their own token started. The agent acts with the owner's token, so GitHub cannot tell agent from owner. Optional: a separate agent identity (a bot account with Write access, or a GitHub App token) lets GitHub itself refuse agent approvals. It is not required at any level. Without it, the guard blocks agents from writing to the deployment endpoints (`pending_deployments`, `deployment_protection_rule`, `environments/*`), from `approveDeployments`/`rejectDeployments` GraphQL calls, from `gh run`/`gh workflow` approve or reject, and from `gh variable set|delete AUTONOMY_LEVEL`. Reads pass. Known limits: `curl` and other HTTP clients, and commands built at run time, are not covered; L2 holds only as far as the guard does.
 
## 7. Owner-set settings
The kit writes the settings it owns on every install. The owner chooses the models per role and the cost warning: `kit-setup` shows the diff, and nothing is written until the owner says yes (`install.ts --budget <small|medium|large> --apply`). `doctor.ts --budget <name>` compares the live values with that budget and warns on any difference, and `doctor.ts --probe` sends one call to each role's model.

Spend never stops work. There is no `session.maxCost`; doctor fails if one is set. Cost is controlled three ways instead:
- **Routing:** cheap roles for `task`, `smol` and `commit`; the judge for yes/no questions. The bench's cost per task is measured each release. A bench cost regression blocks a kit release, never a session.
- **Runaway protection:** the guard's stop on repeated identical failures, not a spend limit.
- **Visibility:** `bun scripts/baseline.ts --days 7` gives the weekly cost by project and model. Doctor prints this command.

The session warning (`session.warnCost`, 8 USD) only sends a notice once per session; OMP never pauses on it (`src/session/cost-gate.ts`).
