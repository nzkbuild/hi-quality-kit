# The method

How we build software with OMP agents for a non-technical owner. The owner states goals, steers, and reports what looks wrong. The agent does everything else and proves quality with machine checks. Every project, machine and environment starts from this file. Rule zero: **all work runs in OMP** (oh-my-pi); its skills, hooks, subagents and MCP servers are part of the method.

## 1. Non-negotiables
1. **Docs before design, design before code.** Nothing is built that the docs don't describe, and no screen is coded that has no signed frame.
2. **Design before code.** Every screen, state, email, document and printed output is drawn first: on a Doop canvas, or as HTML frames when Doop is not signed in (§4 step 9). The frames are the source of truth for the look.
3. **Decisions are written down.** One `DECISIONS.md` row per decision; a later row supersedes. Append-only is checked by the docs check in `bun run check`.
4. **Change sweep.** A changed decision, stack choice or design rule is swept across every doc, example file and the Doop canvas in the same pull request.
5. **Proven libraries over hand-built code.** A hand-built part needs a decision row saying why.
6. **High-quality, minimal code.** The smallest change that fully solves the task; test first for money, auth, permissions and data integrity; verified before it is called done.
7. **Lint is law, and only gets stricter** (§7.1, `templates/docs/LINT.md`).
8. **Quality is proven, in this order:** a person can do the job the product exists for; it is honest and safe; everyone can use it; the code stays easy to change; it looks good. The gates in §5 test each one without waiting for a person.
9. **Never claim what wasn't checked.** Every report names the checks that ran and their results.

## 2. The pipeline (in order)

```mermaid
flowchart TD
  A[Idea in the owner's words] --> B[Intake: product-spec; infer what the owner did not say]
  B --> C[Docs set + plain summary to the owner]
  C --> D[Stack from STACKS.md, versions verified and pinned]
  D --> E[Scaffold + init-project; IPD 0.x clears the check]
  E --> F[Doop: tokens, components, guides, every screen and state]
  F --> G[Design gate: frame walk + visual judge]
  G --> H[Audit sized to the project (§6), fixes]
  H -->|clean| I[Audit gate sets frames ready_for_dev; owner may veto]
  I --> J[IPD task loop]
  J --> K[Phase exit: ponytail-audit, full audit, stand-in gates]
  K --> J
  K -->|last phase| L[Release: plain summary, owner-only steps as wizard]
  L --> M[Operate: alerts, backups, restore drills, fixes]
  M -->|new idea| B
```

The owner is asked only at the points `AGENTS.md` §2 lists. Every other step proceeds on documented defaults.

### 2.1 IPD task loop (every task)
1. Read the task, then the AFD, BSD, CAPABILITIES and DBD parts it names, and the task's Doop frames (`get_frame`, `get_frame_screenshot`). A frame still `draft` blocks the task: run the design gate and audit for it first.
2. Branch from `staging`: `feat/<task>` or `fix/<thing>`.
3. Write the test from the task's "Done when" and watch it fail (`tdd`).
4. Write the smallest code that passes (`ponytail`). UI parts come from the registry; screens follow the frame.
5. Run `bun run check` and the task's tests. Screens: compare with the frame at 390 and 1440 wide in the browser.
6. Review: `code-review` or `ponytail-review`; money, auth, permissions and data integrity also get `security-audit` (focused).
7. Pull request into `staging` (`pr` skill), with the IPD task id, the checks that passed, the docs touched and the sweep. CI green → merge → delete the branch on GitHub and locally → record the task's actual runs, minutes and cost in the IPD progress table.
8. Tell the owner in one plain line what changed for them.

### 2.2 Estimates
The agent does the work, so calendar time is not the measure. Every estimate has three parts:
1. **Work:** the number of IPD tasks, each sized S, M or L by files touched and risk.
2. **Agent cost:** expected agent runs and model spend per size. Until the first phase records actuals in the IPD progress table, say "uncalibrated" and give a range.
3. **Owner steps:** the number of owner-only steps (accounts, payments, legal, store listings, release). These set the calendar, not the agent.

Format: "Phase 1: 14 tasks (9 S, 4 M, 1 L), about 40 agent runs and $X–$Y (uncalibrated), 2 owner steps."

## 3. The docs set
Order of change: PRD feature → DECISIONS row → CAPABILITIES → BSD → code. Write them with `product-spec`, then sharpen with `grilling` and `domain-modeling`. The docs check in `bun run check` verifies the shapes other tools rely on: D-ids, Q-ids with a default and an "answer by", a "Done when" on every IPD task, a test on every CAPABILITIES row.

Size the docs to the risk, not to the template list. Write `Size:` near the top of the PRD; the docs check enforces the word budget (LINT.md excluded).

| Size | When | Docs | Budget |
|---|---|---|---|
| small | One user or a small trusted group; no money, no sign-in for others, no other people's personal data | CLAUDE.md, PRD (folds in flows, screens, risks and privacy), DECISIONS, TRD (folds in architecture), IPD, VERIFICATION, LINT | 4,000 words |
| medium | Sign-in, roles, or other people's personal data | small set + CAPABILITIES, SECURITY, BSD, AFD, RUNBOOK | 12,000 words |
| large | Money, regulated data, several services or teams | every doc below | none |

A doc the size does not list is not written. A section with nothing to say is deleted, not filled.

| Doc | Holds |
|---|---|
| `CLAUDE.md` + `AGENTS.md` | Agent rules for the repo: the read order below and §1; AGENTS.md points to CLAUDE.md |
| `PRD.md` | Scope: problem, users and personas, goals and measures, working rules, what the owner did not say (with defaults), features (F-ids), stories, testable rules (R-ids), edge cases, out of scope, open questions (Q-ids) |
| `DECISIONS.md` | Every decision, one row each, append-only |
| `CAPABILITIES.md` | Locked list: permission × role × screen × API call, each row naming its test |
| `TRD.md` | Shape, exact scaffold command, pinned stack, state, infra, volume, service levels, performance budgets, cost, conventions |
| `ARCHITECTURE.md` | Modules, what each owns, allowed imports, how events move; enforced in CI |
| `AFD.md` | Routes, screens per role, navigation, stages, main flows in plain sentences, states on every screen |
| `DBD.md` | Mirror of the Doop tokens and components; layout, motion, voice and reading level, accessibility, document standard |
| `BSD.md` | Tables, relationships, permissions, procedures, refusal codes, events, activity log |
| `IPD.md` | Phases with a deliverable each; sized tasks with "Needs" and a testable "Done when"; estimate; definition of done; progress with actuals |
| `GLOSSARY.md` | One word per thing |
| `RISKS.md` | Likelihood × impact, mitigation, trigger, owner; reviewed every phase exit |
| `SECURITY.md` | Data classes and retention, STRIDE per trust boundary, headers, privacy, go-live checklist (OWASP ASVS Level 2 for money or personal data) |
| `RUNBOOK.md` | Local commands, branches, provisioning, deploy, monitoring, backups and restore drill, legal pages, store release, rollback, incidents, secrets; owner-only steps marked `wizard` |
| `MIGRATION.md` | What moves from an old system, steps, checks, rollback |
| `LINT.md` | The lint stack: copy `templates/docs/LINT.md` and add the project's house rules |
| `VERIFICATION.md` | Every claim the design depends on (Verified or Assumed), and every stand-in gate run with its evidence |

Read order for the agent, written into the project's `CLAUDE.md`: PRD → DECISIONS → CAPABILITIES → TRD + ARCHITECTURE → AFD → DBD → BSD → IPD; the rest as needed.

## 4. Doop design protocol
Draw the complete product before code, so nothing important is missed.

1. **References first.** Mobbin MCP (`search_screens`, `search_flows`, `search_sections`); Doop (`search_inspiration`, `view_website` / `import_webpage`, `search_icons`, `search_images`, `search_logos`); `modern-web-guidance` for the platform pattern behind each behaviour.
2. **System before screens:** tokens (`create_tokens`), the component set (`create_components`), and two style guides (`set_guidelines`): one for the look, one for placement and pattern rules.
3. **Pages by area, rows by flow.** A row reads left to right in the order a person moves through it. Frame names: `page.row.step · code · title · moment`.
4. **Every state is a frame:** empty, loading, error, blocked (disabled with the reason), each tab and filter, phone and desktop, and every role's version where it differs.
5. **Outputs too:** emails, PDFs (copy the owner's document standard, never redesign it), anything printed, the admin panel.
6. **Check each frame** with `get_frame_screenshot` after every create or significant edit.
7. **Sign-off:** when the design gate (§5) and the audit (§6) are clean, the agent running the audit marks the frames `ready_for_dev` and sends the owner a plain summary with the main screens. The owner may veto by naming a frame; a vetoed frame goes back to `draft`. No answer means proceed.
8. **Change:** a design change starts on the canvas, then DBD, then code (§1 rule 4). A changed frame returns to `draft` until the design gate passes again.
9. **Doop not signed in (no owner today):** do not stop. Draw each frame as a static HTML and CSS file in `design/` (one file per screen and state, using the tokens), screenshot each at 390 and 1440 wide with the browser into `design/frames/`, and run the design gate on those screenshots. The same sign-off rule (step 7) applies. When the owner signs in to Doop later, import the frames there. Mobbin unavailable: use Doop inspiration or `web_search` for references and say so in VERIFICATION.

## 5. Quality gates
Every gate is run by a machine or an agent. A "fresh agent" is a `task` subagent whose prompt holds only what the gate names: no repo paths, no code, no docs beyond that. Each run is recorded in `VERIFICATION.md` with its evidence (report, screenshots, scores). Testing with real people is an optional extra the owner may add; its findings are defects like any other, and it never blocks a gate.

| Gate | When | Passes when |
|---|---|---|
| Docs audit | Before design and before each phase | Reviewers sized per §6 report no High finding |
| Design gate | Before frames become `ready_for_dev` | Frame walk: a fresh agent given the PRD goal, one persona and the frame screenshots in row order says what it would do at each step, with no stuck point. Visual judge (below) passes on the frames |
| Task check | Every task | Its "Done when" test passes; `bun run check` clean |
| Review | Before merge | Review skill finds nothing blocking; security review for money, auth, permissions, data integrity |
| Persona usability | End of each phase, on staging | For each PRD persona, a fresh agent given only the PRD goal and the persona uses the real browser at 390 and 1440 wide and completes every main flow in the AFD. Record success, steps and confusions. Every stuck point is a defect, fixed before the gate passes |
| Accessibility | End of each phase | An axe-class scan of every screen and state reports zero serious or critical issues; an agent completes every main flow keyboard-only; contrast pairs pass (contrast MCP) |
| Performance | End of each phase | Core Web Vitals under throttled mobile network and CPU meet the TRD §6 budgets on every main screen |
| Copy | Any user-facing text | Reading grade at or below the DBD §6 target; a fresh agent shown one screen says what it is for and what to do next, matching the AFD |
| Visual judge | Design gate and end of each phase | A separate judge model (not the one that built it) scores each screen at 390 and 1440 against its signed frame with the rubric in `VERIFICATION.md`; every rubric line scores 4 of 5 or more |
| Honesty and trust | Before release | A `reviewer` agent finds no dark pattern, every destructive action is confirmable (and undoable where possible), every error says what happened and what to do next |
| Phase exit | End of each phase | `ponytail-audit` + full audit clean; all gates above passed; RISKS reviewed; IPD progress recorded |

Definition of done for code: test written first and green; module boundaries clean; no new lint or type warning; docs updated in the same PR if behaviour changed; deployed to staging.

## 6. Audit pattern (agents)
Reviews cost more than anything else (sample project: reviewer agents about 40% of spend, the advisor about 25%). Scale them to the PRD `Size` (§3):

| Size | Per pull request | Audit before each phase | Re-verify after fixes |
|---|---|---|---|
| small | one `reviewer` agent (plus `security-audit` only for money, auth, permissions, data integrity) | one `reviewer` agent covering all four lenses below | none; the next PR review covers it |
| medium | one `reviewer` agent | two reviewers: docs (decisions, scope) and flows (permissions, canvas) | one pass |
| large | one `reviewer` agent, plus `security-audit` (focused) for money, auth, permissions, data integrity | four reviewers in one `task` batch | one pass |

Never review the same diff twice. Reviewers run on the `smol` model unless the change touches money, auth or permissions. The lenses, each writing to `local://`:

| Reviewer | Checks |
|---|---|
| Decisions sweep | Every superseded decision still stated anywhere (the docs check already resolves D-citations) |
| Permissions and flows | CAPABILITIES × AFD × BSD × examples: roles, routes, procedures, refusal codes, stages |
| Scope, plan, stack | PRD ↔ IPD coverage, task order, stack consistency, stranded references, duplicated text |
| Canvas | Guides, tokens, components and every frame against the docs |

Then: decide every technical finding yourself with a DECISIONS row; put only the questions `AGENTS.md` §2 allows to the owner (one `ask` form, recommendation preselected, default used until answered). Fan out fixers with **one owner per file** plus one canvas fixer.

## 7. OMP setup
Everything is pinned in `versions.json` (OMP, runtime, MCP servers, binaries, plugins, project skills) and the plugin marketplace `.omp-plugin/marketplace.json`; `scripts/install.ts` installs it and `scripts/doctor.ts` checks it. Those files are the list; this section does not repeat them.

### 7.1 Settings and project guards
- `~/.omp/agent/config.yml` (set by the installer): `advisor.enabled` (a second model reviews each turn; needs a `modelRoles.advisor` model, which should be cheaper than `default`: it watches, it does not write code), `autolearn.enabled`, and `modelRoles` you pick in OMP (`/model`): `default`, `smol` for fast subagents, `advisor`, and `judge` (a TypeSafe jev model; needs a TypeSafe login).
- Kit rules (`rules/*.md`, shipped in the kit plugin, so every session loads them): stream rules OMP checks on every reply and edit. `hqk-ui-profile` fires on the first UI file edit and points at the UI job profile, because agents do not open skills on their own (eval: 0 skill reads in 18 runs). Judged rules ask the `judge` model one yes/no question about each finished reply or edit and send a warning on yes: `hqk-honest-done` (claims done or green without showing the proving check), `hqk-no-gaming-checks` (weakened tests, special-cased inputs), `hqk-ux-honesty` (dark patterns, unconfirmed deletes, unhelpful errors), `hqk-plain-copy` (terse chat style in user-facing text), `hqk-plain-owner` (technical questions to the owner). `tests/rule-cases.json` holds the expected answers; re-run them through the judge whenever a question changes. Doctor fails when the judge role, `ttsr.enabled` or a kit rule is missing.
- Per project (`templates/.omp/`): `config.yml` turns on `lsp.diagnosticsOnEdit`; `lsp.json` adds `oxlint --lsp`.
- `hooks/pre/guard.ts`: refuses suppressions not in `LINT.md` §6 form; allows a gate-config edit (lint, format and type config, `package.json`, `.omp/`, `.github/`, by an edit tool or a bash command that writes) only when `docs/DECISIONS.md` has a new uncommitted row naming the file; blocks pushes to `main`, force pushes, history rewrites and `--no-verify`; re-runs `bun run check` when the agent stops until green, up to 3 rounds.
- Gate ratchet (`bun .omp/scripts/gate-ratchet.ts`, part of `bun run check`, lefthook and CI): compares gate config with the base commit and fails when a lint rule is removed or demoted, an ignore pattern or allowlist entry is added, a `check` step is removed, or a strict compiler option is turned off. Kit-managed files (`.omp/hooks`, `.omp/scripts`) must match the hashes in `.omp/kit-lock.json` written by `init-project.ts`. Loosening passes only with a new DECISIONS row naming the file with Who = `owner`, written by the owner in their own editor (the guard refuses that row from an agent). The agent asks in plain words ("Allow the agent to stop checking X? Why it wants to: …"); rare by design.
- Residual risk: an agent with full repo access can still edit the lock file or CI. The ratchet makes that visible in the diff and fails by default; it is not unforgeable. In CI a pull request also runs the ratchet copied from its base branch, so editing `gate-ratchet.ts` in the same PR does not switch it off; a PR that also removes that CI step is still caught only by the diff review. Branch detection for "push from main" runs before the command, so `git checkout main && git push` in one command slips through (a later standalone push is blocked). The `reviewer` agent's diff review, and GitHub branch protection where set, are the backstop.

### 7.2 MCP servers and skills
Doop (design canvas), Mobbin (real app screens and flows), `codebase-memory-mcp` (code graph, once code exists), `antislop-contrast` (WCAG contrast). Doop and Mobbin ask you to sign in the first time a tool runs. Which skill leads which job: `AGENTS.md` §4.

### 7.3 Subagents
| Agent | Use |
|---|---|
| `task` (default) | Investigate and edit a self-contained slice; fresh agents for the §5 gates |
| `scout` | Fast read-only research when files are unknown |
| `reviewer` | Read-only quality review; technical approvals and the honesty gate |
| `security-reviewer` | Read-only vulnerability discovery |
| `codebase-memory`, `-scout`, `-auditor` | Graph-backed code questions |
| `cavecrew-investigator`, `-builder`, `-reviewer` | Locate code; 1–2 file edits; terse diff review |
| `sonic` | Strictly mechanical edits or data collection |

### 7.4 Not included
- **21st.dev** component MCP. To add it to a project, mount `@21st-dev/magic` (needs a 21st.dev API key) with `o2ctl mcp mount` and record a DECISIONS row.

## 8. Starting somewhere new

### 8.1 New machine
1. Install Bun 1.4.5 (https://bun.sh), then OMP: `bun install -g @oh-my-pi/pi-coding-agent@19.4.3`. Sign in and pick your models (`omp`, then `/model`).
2. The kit repo is private: `gh auth login` first. Then `git clone https://github.com/nzkbuild/hi-quality-kit`, and in it run `bun install --frozen-lockfile` and `bun scripts/install.ts`.
3. `bun scripts/doctor.ts`: every line `ok`.
4. Start `omp` once and run any Doop and Mobbin tool to sign in.

### 8.2 New project
1. Create the repo with two long-lived branches: `staging` (default) and `main` (production; takes only a release PR from `staging`; ships on a `vX.Y.Z` tag). Short branches only, deleted after their last merge. Hotfix: `fix/…` from `main`, then merge the same branch into `staging`.
2. Copy the kit's doc templates (`templates/docs/`, `templates/CLAUDE.md`, `templates/AGENTS.md`); run `product-spec` and fill them in. No code yet.
3. Pick the stack from `STACKS.md` and pin it in TRD. Scaffold, then `bun <kit>/scripts/init-project.ts .`. The first `bun run check` on a fresh scaffold fails by design; IPD task 0.2 clears it before any feature work.
4. Create the Doop canvas; follow §4 until every flow is drawn.
5. Run the design gate and the audit (§5, §6) until clean; frames become `ready_for_dev`; start the IPD loop (§2.1).

## 9. Lessons
- Decisions applied one file at a time leave docs and design drifting apart within a day. Hence the change sweep and the audit gate.
- Stack wording outran reality twice: a UI library described as built on another it does not use, and an error field that collided with the framework's own. Verify a library's real shape before writing it into the TRD.
- A design tool with its own style guide is a second source of truth. Keep its guides in the sweep.
- A non-technical owner can only rubber-stamp a technical approval. Send those to a reviewer agent and a DECISIONS row instead.
- A rule a machine can check belongs in a check. Prose for it drifts.
- Lint: build your own set from the tool's own rule list, measure every rule on real code, and keep one `check` command that the agent, the hooks and CI all run (`LINT-PLAYBOOK.md`).
