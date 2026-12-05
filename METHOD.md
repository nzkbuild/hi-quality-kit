# The method

How we build software with OMP agents. Every project, machine and environment starts from this file. Rule zero: **all work runs in OMP** (oh-my-pi). Its skills, hooks, subagents and MCP servers are part of the method; another harness does not have them, so it does not count as following this kit.

## 1. Non-negotiables
1. **Docs before design, design before code.** Nothing is built that the docs don't describe, and no screen is coded that Doop hasn't drawn.
2. **Doop is the design protocol.** Every screen, state, email, document and printed output is drawn on a Doop canvas first. The canvas is the source of truth for the look.
3. **Decisions are written down.** One `DECISIONS.md` row per decision. Rows are never edited; a later row supersedes.
4. **Change sweep.** A changed decision, stack choice or design rule is swept across every doc, example file and the Doop canvas in the same pull request.
5. **Proven libraries over hand-built code.** A hand-built part needs a decision row saying why.
6. **High-quality, minimal code.** The smallest change that fully solves the task; test first for money, auth, permissions and data integrity; verified before it is called done.
7. **Lint is law.** Every rule on from the first commit, warnings fail, no quiet suppressions (`templates/docs/LINT.md`).
8. **Audit before each phase.** Four read-only reviewers in parallel (§6). Fix everything before the phase starts.
9. **Never claim what wasn't checked.** Every report names the checks that ran and their results.

## 2. The pipeline (1:1, in order)

```mermaid
flowchart TD
  A[Idea] --> B[product-spec interview]
  B --> C[Docs set: PRD, TRD, ARCHITECTURE, AFD, DBD, BSD, CAPABILITIES, IPD + support docs]
  C --> D[Doop canvas: tokens, components, style guides]
  D --> E[Doop screens: every flow, state, role, email, document]
  E --> F[Full audit: 4 parallel reviewers]
  F -->|findings| G[Owner answers open questions, DECISIONS rows]
  G --> H[Fixers per file owner + canvas fixer]
  H --> F
  F -->|clean| I[Owner marks frames ready_for_dev]
  I --> J[IPD task loop]
  J --> K[Phase exit: ponytail-audit + full audit]
  K --> J
```

### 2.1 IPD task loop (every task)
1. Read the task, then the AFD, BSD, CAPABILITIES and DBD parts it names, and the task's Doop frames (`get_frame`, `get_frame_screenshot`). A frame still `draft` blocks the task: stop and tell the owner which frames.
2. Branch from `staging`: `feat/<task>` or `fix/<thing>`.
3. Write the test from the task's "Done when" and watch it fail (`tdd`).
4. Write the smallest code that passes (`ponytail`). UI parts come from the registry; screens follow the frame.
5. Run `bun run check` and the task's tests. Screens: compare with the frame at 390 and 1440 wide.
6. Review: `code-review` or `ponytail-review`; money, auth, permissions and data integrity also get `security-audit` (focused).
7. Pull request into `staging` (`pr` skill), with the IPD task id, the checks that passed, the docs touched and the sweep. CI green → merge → delete the branch on GitHub and locally → tick the task and the IPD progress table.

## 3. The docs set
Order of change: PRD feature → DECISIONS row → CAPABILITIES → BSD → code. Code never leads the docs. Write them with `product-spec`, then sharpen with `grilling` and `domain-modeling`.

| Doc | Holds |
|---|---|
| `CLAUDE.md` + `AGENTS.md` | Agent rules for the repo: the read order below and §1; AGENTS.md points to CLAUDE.md |
| `PRD.md` | Scope: problem, users, goals and measures, working rules, features (F-ids, Must/Should/Later), stories, testable rules (R-ids), edge cases, out of scope, open questions (Q-ids) each with a default and an "answer by" gate |
| `DECISIONS.md` | Every decision: `# · Date · Decision · Options weighed · Why · Who`. Never edited |
| `CAPABILITIES.md` | Locked list: permission × role × screen × API call, with tests that keep it true |
| `TRD.md` | Shape, exact scaffold command, stack with pinned versions, where state lives, infra, volume, SLOs and alerts, cost, conventions |
| `ARCHITECTURE.md` | Modules, what each owns, allowed imports, how events move; enforced in CI |
| `AFD.md` | Routes, screens per role, entry and navigation, stages, flows in plain sentences, who sees what, states on every screen |
| `DBD.md` | Mirror of the Doop tokens and components for code; layout, motion, voice, accessibility; document standard |
| `BSD.md` | Tables, relationships, permissions, procedures, refusal codes, events, activity log |
| `IPD.md` | Phases with a deliverable each; tasks with "Needs" and a testable "Done when"; timeline; definition of done; progress |
| `GLOSSARY.md` | One word per thing; use these and no others |
| `RISKS.md` | Likelihood × impact, mitigation, trigger, owner; reviewed every phase exit |
| `SECURITY.md` | Data classes and retention, STRIDE per trust boundary, headers, privacy, go-live checklist (OWASP ASVS Level 2 for money or personal data) |
| `RUNBOOK.md` | Local commands, branches, release, rollback, backups and restore, incidents, secret rotation, contacts |
| `MIGRATION.md` | What moves from an old system, steps, checks, rollback |
| `LINT.md` | The lint stack: copy `templates/docs/LINT.md` and add the project's house rules |
| `VERIFICATION.md` | Every claim the design depends on: Verified (source or test) or Assumed (closed by the task named). Never build on Assumed |

The read order for the agent, written into the project's `CLAUDE.md`: PRD → DECISIONS → CAPABILITIES → TRD + ARCHITECTURE → AFD → DBD → BSD → IPD; the rest as needed.

## 4. Doop design protocol
Draw the complete product before code, so nothing important is missed.

1. **References first.** Collect real patterns before drawing:
   - Mobbin MCP: `search_screens`, `search_flows`, `search_sections` for app screens and flows.
   - Doop: `search_inspiration`, `view_website` / `import_webpage` for a named site, `search_icons`, `search_images`, `search_logos`.
   - `modern-web-guidance` for the web-platform pattern behind each UI behaviour.
2. **System before screens:** tokens (`create_tokens`), the component set (`create_components`), and two style guides (`set_guidelines`): one for the look, one for placement and pattern rules.
3. **Pages by area, rows by flow.** A row reads left to right in the order a person moves through it. Frame names: `page.row.step · code · title · moment`.
4. **Every state is a frame:** empty, loading, error, blocked (disabled with the reason), each tab and filter, phone and desktop, and every role's version where it differs. A person sees only what they may act on; an action their role allows but the record's state blocks shows disabled with the reason.
5. **Outputs too:** emails, PDFs (copy the owner's document standard, never redesign it), anything printed, the admin panel.
6. **Check each frame** with `get_frame_screenshot` after every create or significant edit.
7. **Sign-off:** only the owner marks a frame `ready_for_dev`. Code builds from signed frames.
8. **Change:** a design change starts on the canvas, then DBD, then code (§1 rule 4).

## 5. Quality gates
| Gate | When | Passes when |
|---|---|---|
| Docs audit | Before design and before each phase | 4 reviewers report no High finding |
| Design sign-off | Before a screen's task | Its frames are `ready_for_dev` |
| Task check | Every task | Its "Done when" test passes; `bun run check` clean |
| Review | Before merge | Review skill finds nothing blocking; security review for money, auth, permissions, data integrity |
| Phase exit | End of each phase | `ponytail-audit` + full audit clean; RISKS reviewed; IPD progress ticked |

Definition of done for code: test written first and green; module boundaries clean; no new lint or type warning; docs updated in the same PR if behaviour changed; deployed to staging.

## 6. Audit pattern (agents)
Run four read-only reviewers in one `task` batch, each writing a report to `local://`:

| Reviewer | Checks |
|---|---|
| Decisions sweep | Every superseded decision still stated anywhere; every `Dnn` citation resolves |
| Permissions and flows | CAPABILITIES × AFD × BSD × examples: roles, routes, procedures, refusal codes, stages |
| Scope, plan, stack | PRD ↔ IPD coverage, task order, stack consistency and pins, stranded references, duplicated text |
| Canvas | Guides, tokens, components and every frame against the docs |

Then: the owner answers what needs an owner (one `ask` form, recommendation preselected), write the DECISIONS rows, and fan out fixers with **one owner per file** plus one canvas fixer. Re-run a verify pass after the fixes.

## 7. OMP setup
Everything is pinned in `versions.json` and installed by `scripts/install.ts`; `scripts/doctor.ts` checks it.

### 7.1 OMP and settings
- OMP 19.4.3 or later (`omp --version`), installed with Bun 1.4.5.
- `~/.omp/agent/config.yml` (set by the installer):

| Setting | Value | Why |
|---|---|---|
| `advisor.enabled` | `true` | A second model reviews plans and catches drift each turn. Needs a `modelRoles.advisor` model |
| `autolearn.enabled` | `true` | The agent may save reusable procedures as managed skills |
| `modelRoles` | your own models | `default` for the main agent, `smol` for fast subagents (`scout`), `advisor` for the advisor. Pick them in OMP (`/model`); the kit does not choose a provider |

- Per project (`templates/.omp/`): `config.yml` turns on `lsp.diagnosticsOnEdit`; `lsp.json` adds `oxlint --lsp`; `hooks/pre/guard.ts` refuses suppressions not in `LINT.md` §6 form, asks the owner before any change to gate config (lint, format and type config, `package.json`, `.omp/`, `.github/`), whether by an edit tool or a bash command that writes, blocks pushes to `main`, force pushes, history rewrites and `--no-verify`, and runs `bun run check` when the agent stops (up to 3 rounds).

### 7.2 MCP servers (`~/.omp/agent/mcp.json`)
| Server | Type | Source | Use it for |
|---|---|---|---|
| `doop` | http | https://doop.design/mcp | Design canvas: tokens, components, guides, frames, screenshots, inspiration, icons, images |
| `mobbin` | http | https://api.mobbin.com/mcp | Real app screens, flows and website sections as references |
| `codebase-memory-mcp` 0.12.1 | stdio | https://github.com/DeusData/codebase-memory-mcp | Code knowledge graph: callers, architecture, dead code (once code exists) |
| `antislop-contrast` | stdio | comes with the antislop plugin | WCAG contrast check for colour pairs |

Doop and Mobbin ask you to sign in the first time a tool runs.

### 7.3 Plugins (this repo's marketplace, `.omp-plugin/marketplace.json`, each pinned to a commit)
| Plugin | Version | Source |
|---|---|---|
| hi-quality-kit | 1.0.0 | this repo: `product-spec`, `ux-ui`, `ux-motion` |
| ponytail | 5.3.3 | https://github.com/DietrichGebert/ponytail |
| mattpocock-skills | 1.3.2 | https://github.com/mattpocock/skills |
| taste-skill | 2.5.1 | https://github.com/Leonxlnx/taste-skill |
| antislop | 4.0.1 | https://github.com/miqdadbadjuber/anti-slop |
| impeccable | 4.13.2 | https://github.com/pbakaus/impeccable |
| security-audit | `main` at `c1c8a8c` (no releases upstream) | https://github.com/cloudflare/security-audit-skill |
| caveman | 5.1.0 | https://github.com/JuliusBrussee/caveman (its own OMP installer, pinned to the `v5.1.0` tag) |

Per project: `modern-web-guidance` 1.0.3 (https://developer.chrome.com/docs/modern-web-guidance), installed into the repo by `init-project.ts` and pinned in `skills-lock.json`.

### 7.4 Skills: which to use for what
The table in `AGENTS.md` §3 is the one list.

### 7.5 Subagents
| Agent | Use |
|---|---|
| `task` (default) | Investigate and edit a self-contained slice |
| `scout` | Fast read-only research when files are unknown |
| `reviewer` | Read-only quality and security review |
| `security-reviewer` | Read-only vulnerability discovery |
| `codebase-memory`, `-scout`, `-auditor` | Graph-backed code questions (written by the codebase-memory installer) |
| `cavecrew-investigator`, `-builder`, `-reviewer` | Locate code; 1–2 file edits; terse diff review (caveman) |
| `sonic` | Strictly mechanical edits or data collection |

### 7.6 Not included
- **21st.dev** component MCP: not part of the kit. To add it to a project, mount `@21st-dev/magic` (needs a 21st.dev API key) with `o2ctl mcp mount` and add it to §4 step 1 as a DECISIONS row.

## 8. Starting somewhere new

### 8.1 New machine
1. Install Bun 1.4.5 (https://bun.sh), then OMP: `bun install -g @oh-my-pi/pi-coding-agent@19.4.3`. Sign in and pick your models (`omp`, then `/model`).
2. `git clone https://github.com/nzkbuild/hi-quality-kit`, then in it run `bun install --frozen-lockfile` and `bun scripts/install.ts`. The installer adds the marketplace, installs every pinned plugin, caveman, codebase-memory-mcp (checksum checked) and gitleaks, writes the MCP servers and turns on the advisor and autolearn.
3. `bun scripts/doctor.ts`: every line `ok`.
4. Start `omp` once and run any Doop and Mobbin tool to sign in.

### 8.2 New project
1. Create the repo with two long-lived branches: `staging` (default) and `main` (production; takes only a release PR from `staging`; ships on a `vX.Y.Z` tag the owner approves). Short branches only, deleted after their last merge. Hotfix: `fix/…` from `main`, then merge the same branch into `staging`.
2. Copy the kit's doc templates (`templates/docs/`, `templates/CLAUDE.md`, `templates/AGENTS.md`) into the repo; run `product-spec` and fill them in: the docs set (§3) and the project's `CLAUDE.md` with the read order and §1. No code yet.
3. Pick the stack in TRD with exact versions. Scaffold, then `bun <kit>/scripts/init-project.ts .`: it copies the lint, hook, CI and OMP templates, pins the dev tools, adds the `check` script and installs `modern-web-guidance`. The first `bun run check` on a fresh scaffold fails by design (scaffolds ship default exports, unused deps and unawaited promises); IPD task 0.2 clears it before any feature work.
4. Create the Doop canvas; follow §4 until every flow is drawn.
5. Run the audit (§6) until clean; the owner signs off frames; start the IPD loop (§2.1).

## 9. Lessons
- Decisions applied one file at a time leave docs and the design drifting apart within a day. Hence the change sweep (§1 rule 4) and the audit gate (§6).
- Stack wording outran reality twice: a UI library described as built on another it does not use, and an error field that collided with the framework's own. Verify a library's real shape before writing it into the TRD.
- A design tool with its own style guide is a second source of truth. Keep its guides in the sweep, or they drift from the docs.
- Ask the owner one form with every open question and a recommendation preselected, instead of many small questions.
- Lint: build your own set from the tool's own rule list, measure every rule on real code, and keep one `check` command that the agent, the hooks and CI all run (`LINT-PLAYBOOK.md`).
