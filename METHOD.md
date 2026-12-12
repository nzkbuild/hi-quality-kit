# The method

The owner states goals and steers. The agent does everything else and proves quality with machine checks. Rules: `AGENTS.md` §3. All work runs in OMP.

## 1. Pipeline
1. Intake: `product-spec` writes the docs (§3) and a plain summary for the owner.
2. Stack from `STACKS.md`, versions verified and pinned in TRD §3.
3. Design in Doop (§4), design gate (§5), audit (§6), frames `ready_for_dev`. No code yet: the skills hook holds screen code until the design gate passed.
4. Scaffold, `init-project.ts`, IPD 0.x until `bun run check` passes and `verify-<app>` exists.
5. IPD task loop (§2) per task; phase exit (§5) per phase.
6. Release: plain summary; owner-only steps as `wizard`. Operate per RUNBOOK. A new idea goes back to step 1.

Every step, its lead skill or agent and the machine gate that holds it: `pipeline.json` (diagram in `README.md`). The owner is asked only at the points `AGENTS.md` §2 lists.

## 2. IPD task loop (every task)
1. Read the task and the AFD, BSD, CAPABILITIES, DBD parts and Doop frames it names. A `draft` frame blocks the task.
2. Branch from `staging`: `feat/<task>` or `fix/<thing>`.
3. Task touches money, sign-in or permissions: spawn the `approach-reviewer` agent with the branch and the plan (what changes, the data it touches, how it fails, the tests) and rework it until the last line reads `Approach: approved <branch>`; the skills hook holds such code until then and records the approval in a local, gitignored `.omp/evidence/approach-<branch>@<creation time>` file, so a branch made again under the same name needs a new review. Then write the test from "Done when" and watch it fail (`tdd`).
4. Write the smallest code that passes (`ponytail`). UI parts from the registry; screens follow the frame.
5. Tick the IPD task, put its minutes and tokens in the progress table, and commit; then prove it: `bun run check`, the task's tests, and a `verify-driver` agent drive of every feature the task touched with `verify-<app>` (feature file added or updated in the same PR), evidence saved. Screens: compare with the frame at 390 and 1440 wide. Code covered by a formal `verify-<area>` skill: run its check.
6. Review the committed diff with every review agent the diff needs, started together in one `task` call: code changed: `thermo-nuclear-code-quality-review`; screens changed: the `interface-reviewer` agent (`interface-review`, then `better-interface` `Approve` with every blocker fixed, `break-ui` on each changed component); diff touches money, sign-in, permissions, secrets or webhooks: the `security-auditor` agent (the PR gate also matches these words in changed code file paths). A docs-only diff needs no review agent. The guard checks comments as they are written; `no-comments` runs when it blocks one or on request. Wait for every verdict, fix every blocker from all of them in one commit, then run again, in one call, every agent that blocked and every agent whose area the fix touched (D51, D62). A second blocked batch gets no third patch: rework the approach (a simpler design or a split change) and run one fresh full batch of every review agent; no reviewer loops on its own (D50). The skills hook adds each agent's clean verdict as `.omp/evidence/<kind>-<sha>`; commit that folder. A later commit voids only the verdicts whose area it touches, by the same file tests the PR gate uses to require each review: code files for code quality, product code for verify, screen files for the screen review, files the `sensitive` word list matches for security; recorded evidence and the gate ledger (`docs/VERIFICATION.md`) void none (`.omp/scripts/gates.ts`).
7. Every issue from steps 5–6: failing test, journey or property first, then the fix, then step 5 again.
8. PR into `staging` (`pr`): task id, checks run, evidence paths, docs touched, sweep. CI green → merge → delete the branch.
9. Tell the owner in one plain line what changed for them.

Estimates: tasks sized S/M/L; expected tokens and minutes from the budgets in `rules/hqk-agent-economy.md` (say "uncalibrated" until a phase records actuals); owner-only steps. Format: "Phase 1: 14 tasks (9 S, 4 M, 1 L), about 4.4M tokens and 12 hours (uncalibrated), 2 owner steps."

## 3. Docs
Order of change: PRD feature → DECISIONS row → CAPABILITIES → BSD → code. Templates: `templates/docs/`. `Size:` near the top of the PRD sets the doc set; the docs check enforces the budget and the shapes (D-ids, Q-ids with a default and an "answer by", "Done when" on every IPD task, a test on every CAPABILITIES row).

| Size | When | Docs | Budget |
|---|---|---|---|
| small | One user or a small trusted group; no money, no sign-in for others, no other people's personal data | CLAUDE.md, PRD (folds in flows, screens, risks, privacy), DECISIONS, TRD (folds in architecture), DBD, IPD, VERIFICATION, LINT | 4,000 words |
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
A fresh agent is a `task` subagent given only what the gate names. Every run goes in `VERIFICATION.md` with its evidence file under `evidence/`.

| Gate | When | Passes when |
|---|---|---|
| Docs audit | After the design gate, before `ready_for_dev`; before each phase | Reviewers (§6) report no blocker |
| Design gate | Before `ready_for_dev` | A fresh agent with the PRD goal, one persona and the frame screenshots in row order names its next step at each frame with no stuck point; visual judge passes; at most 5 frames per run, a larger set splits across more runs and every frame is judged |
| Task check | Every task | §2 step 5 green |
| Review | Before merge | Every review agent the diff needs (§2 steps 5–6) ends `Verdict: clean` on the committed code, recorded in `.omp/evidence/`; the skills hook and CI (`.omp/scripts/gates.ts`) check the same files |
| Persona usability | Phase end, on staging | Per PRD persona, a fresh agent completes every AFD main flow in a real browser at 390 and 1440; every stuck point is a defect fixed before the gate passes |
| Accessibility | Phase end | `better-interface` on every main flow: no blocker; axe-class scan: zero serious or critical on every screen and state; every main flow keyboard-only; contrast pairs pass (contrast MCP) |
| Performance | Phase end | Core Web Vitals under throttled mobile network and CPU meet TRD §6 on every main screen; `fix-layout-shift` finds no shift; `animation-performance` finds no dropped frame |
| Copy | Any user-facing text | Reading grade at or below DBD §6; a fresh agent shown one screen says what it is for and the next step, matching the AFD |
| Visual judge | Design gate and phase end | A judge model that did not build it scores each screen at 390 and 1440 against its frame with the `VERIFICATION.md` rubric; every line 4 of 5 or more; at most 5 frames per run, a larger set splits across more runs and every frame is judged |
| Honesty and trust | Before release | A `reviewer` finds no dark pattern; every destructive action has undo, or a confirmation where undo is impossible (`better-writing`); every error says what happened and what to do |
| Phase exit | Phase end | `ponytail-audit` and audit clean; gates above passed; `burn-down` ran and `.omp/baseline.json` is smaller (or gone); `improve-codebase-architecture` ran on the phase's hot spots and its top candidate is an IPD task; RISKS reviewed; IPD progress recorded |

## 6. Reviews and audits
Reviews are the biggest cost. Never review the same diff twice; reviewers run on `smol` unless the change touches money, auth or permissions. Per PR, every size runs the agents of §2 step 6; the PR gate picks them from the diff. A finding blocks or is an unlabeled note; reviewers use no severity labels. Audits scale with the PRD `Size`:

| Size | Audit before each phase | Re-verify after fixes |
|---|---|---|
| small | one `reviewer`, all four lenses | none |
| medium | one `reviewer`, all four lenses | one pass |
| large | two, one `task` batch: docs (decisions, scope) and flows (permissions, canvas) | one pass |

Lenses: decisions sweep (superseded decisions still stated); permissions and flows (CAPABILITIES × AFD × BSD); scope, plan, stack (PRD ↔ IPD coverage, order, stranded references); canvas (guides, tokens, frames against the docs). Decide each technical finding with a DECISIONS row; only `AGENTS.md` §2 questions go to the owner. Fixers: one owner per file.

## 7. Setup and guards
Pins: `versions.json` and `.omp-plugin/marketplace.json`; `scripts/install.ts` installs, `scripts/doctor.ts` checks.
- Settings: `advisor.enabled`, `autolearn.enabled`, `skills.ignoredSkills` (pinned plugin skills the method never uses), and model roles `default`, `task` (subagents that write code, cheaper than default), `smol` (reviewers and mechanical agents, cheaper than default), `slow` (the security auditor, the strongest reasoning model), `advisor` (cheaper than default), `judge` (TypeSafe jev). Kit agents name roles, never provider models (`agents/*.md` `model:`). An unset `task`, `smol` or `slow` falls back to the default; an unset `advisor` uses `slow`, then OMP's built-in strong-model list. `scripts/doctor.ts` warns when `advisor`, `task` or `smol` is unset or the default model, and when `slow` is unset.
- Kit rules: `hqk-agent-economy` loads in every session (voice, tool and subagent choice, checks, budgets); `hqk-ui-profile` loads in every session and points UI edits at the UI job profile; every judged rule ships with each project in `.agents/rules/` (unproven "done", gamed checks, skipped steps, generic AI copy, terse user copy, technical questions to the owner, dark patterns, inaccessible markup, unchecked untrusted input), so they fire only in kit projects. A judge flag raised after the last clean thermo review blocks `gh pr create` until the fix and a new clean review. Expected judge answers: `tests/rule-cases.json`.
- Project guards (copied from `templates/`, kit-managed): `.omp/hooks/pre/guard.ts` blocks suppressions outside `LINT.md` §6, new comments off the `no-comments` keep list, code and Markdown content written by bash or eval (redirects, `tee`, in-place edits, file APIs, patches, copies from outside the repo), edits to kit-managed files (`.omp/hooks/`, `.omp/scripts/`, adopted rule files stay read-only), gate-config edits without a new DECISIONS row (every file of a multi-file edit; bash and eval cells too), pushes to `main` or `staging` (code reaches them only by PR), force pushes, history rewrites and hook bypasses, and re-runs `bun run check` when the agent stops after a change its own green check did not cover, never on a tree unchanged since a failed run (3 rounds). `.omp/hooks/pre/skills.ts` puts the lead skill in context on the first code edit of a session (`ux-ui` for screens, `tdd` for other code) unless the agent already read it, holds product logic (not screens) until the same agent session edited a test file or ran the tests (handing over `tdd`), blocks code edits until `docs/PRD.md` and `docs/IPD.md` are filled (handing over `product-spec`) and screen code until `VERIFICATION.md` holds a `pass` Design gate row, holds every review agent spawn until the tree is committed, records each review agent's clean verdict in `.omp/evidence/`, and blocks `gh pr create` until the thermo-nuclear agent reports `Verdict: clean` for the current code with nothing uncommitted, above 400 changed lines unless a DECISIONS row names the branch, without a clean recorded verdict for each review the diff needs, for a release PR (`staging` into `main`) without a `pass` (or DECISIONS-backed `n/a`) row for every phase gate added since the last tag, with an Assumed claim or with a PRD rule or edge case whose Test column names no test file, and for any other branch into `main` but `fix/` (CI runs the same checks); `gh pr merge` waits until `gh pr checks` is green. Pre-push and CI hold line coverage at the `.omp/coverage.json` floor, which only rises. `.omp/scripts/baseline.ts` fails any lint or type violation above `.omp/baseline.json` and makes every shrink a committed change; jscpd fails any code clone missing from `.omp/jscpd-baseline.json`. `.omp/scripts/gate-ratchet.ts` fails any gate loosening or baseline growth. `.omp/scripts/docs-check.ts` fails a PRD or CAPABILITIES Test cell that names a missing file. A `.omp/kit-lock.json` change from a kit upgrade passes with an agent DECISIONS row naming it (Who = agent, locked files must match); only gate weakening needs Who = `owner`. What runs where: `LINT.md` §8.
- MCP: Doop, Mobbin (sign in before the design step, §8.2), `codebase-memory-mcp`, `antislop-contrast`. Not included: 21st.dev (mount with `o2ctl mcp mount` plus a DECISIONS row).

## 8. Starting
### 8.1 New machine
Machine setup: `README.md` "Install", every step in order. Kit maintenance: `HARNESS.md`.

### 8.2 New project
1. Repo with `staging` (default) and `main` (release PRs only, `vX.Y.Z` tags). Hotfix: `fix/…` from `main`, merged into both.
2. Copy `templates/docs/`, `templates/CLAUDE.md`, `templates/AGENTS.md`; run `product-spec`; pick the stack from `STACKS.md`, pinned in TRD. No code yet.
3. Before the design step, the owner signs in to Doop and Mobbin: call one tool of each once; `bun <kit>/scripts/doctor.ts` warns until both are signed in.
4. Doop (§4), design gate and audit until clean.
5. Scaffold, `bun <kit>/scripts/init-project.ts .`; IPD 0.2 clears the first check, 0.3 runs `create-verification-skill`; 0.1–0.3 ship as one branch and one PR, opened after 0.3. No other branch starts until that PR is merged into `staging`: a branch without the kit commit runs no hooks and formats with oxfmt defaults. Then the task loop (§2).

### 8.3 Existing project
1. Branch from `staging`; `bun <kit>/scripts/init-project.ts .`; extend `tsconfig.base.json`; `bun x oxfmt --write .`; once `bun x oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts --init` and `bun .omp/scripts/depcruise.ts --baseline`. Commit as the kit commit: old lint, type and import-edge violations recorded, new ones fail. Merge it into `staging` before any other branch starts.
2. `create-verification-skill` before changing anything; `create-formal-verification-skill` on the riskiest promise where code holds money, permissions, retries or concurrency.
3. Write the missing docs from the code (`product-spec`: what exists, then what the owner wants); the skills hook holds product code until the PRD and IPD exist. Screens: run the design gate (§5) on screenshots of the existing screens and record it, which opens screen code.
4. Clear what no baseline covers (knip, docs check) until `bun run check` passes; each kept exception gets a DECISIONS row. Then the task loop (§2).
