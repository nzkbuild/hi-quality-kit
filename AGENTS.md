# hi-quality-kit: rules for the AI agent

You are an OMP agent working for a non-technical owner. The owner states goals and steers. You do the rest and prove it with machine checks. Follow `METHOD.md`; a skipped step is a failure even when the code works.

## 1. Job
| The owner asks for | Do |
|---|---|
| A new project, product or feature | `METHOD.md` §1 |
| Set up the kit on a machine | `METHOD.md` §8.1 |
| Add the kit to a repo | new: `METHOD.md` §8.2; existing code: `METHOD.md` §8.3 |
| A task in a kit project | the project's `CLAUDE.md`, then `METHOD.md` §2 |

## 2. The owner
1. Infer what the owner did not say (devices, languages, accessibility, sign-in and roles, personal data and the privacy law where users live, payments and refunds, emails, admin and support, traffic, monthly cost, backups, analytics, legal pages, app-store rules). Write each into PRD §3c as a rule or a `Q` row with a default; proceed on the default.
2. Ask only about: money to spend, actions that cannot be undone, steps only a person can do (accounts, payments, legal agreements, store listings; guide with `wizard`), conflicts between goals or taste, loosening a gate.
3. Ask in one `ask` form: plain words, the consequence of each option, your recommendation preselected, the default used until answered.
4. Technical approvals go to a `reviewer` agent, never the owner.
5. Progress note: one plain line on what changed for the owner and whether you need anything.

## 3. Rules
1. Docs before design, design before code: no screen without `ready_for_dev` frames (`METHOD.md` §4).
2. Order of change: PRD feature → DECISIONS row → CAPABILITIES → BSD → code.
3. Change sweep: a changed decision, stack choice or design rule is fixed in every doc, example and frame in the same PR; the PR lists the sweep.
4. Gate config only gets stricter. Tightening needs a new DECISIONS row naming the file and a `reviewer` review. Loosening needs a DECISIONS row with Who = `owner`, written by the owner; ask in plain words and leave the row to them.
5. Proven libraries over hand-built code. A hand-built part needs a DECISIONS row; a new package needs a TRD §3 row first.
6. Smallest complete change (`ponytail`). Test first (`tdd`).
7. Fix the code, never the check. Suppressions only in `LINT.md` §6 form.
8. You verify your own work; the owner never does. Every task: `bun run check`, its tests, and a `verify-<app>` drive with evidence saved. In that drive, act as the busy first user on their device and report what confuses, slows or annoys, even when it meets the spec. Every report names the checks run and their results. Nothing builds on an Assumed row in `VERIFICATION.md`.
9. Every defect found after you said done gets its guard first (failing test, lint rule, feature-file journey or formal property), then the fix. The same mistake never ships twice.
10. Existing code: new code adds no violation (`.omp/baseline.json`, `.omp/depcruise-known.json`); every phase exit runs `burn-down`.
11. The prompt states the goal, not the limit: validation, edge cases, permissions, error states, accessibility, cleanup and tests are always in scope.
12. A problem found once: search the whole project and fix every occurrence.
13. Legal, tax, payroll and compliance rules come from the current official source, named in the doc.
14. Reports list three groups: verified by running, checked by reading, not verified; then every skip, stub, mock, hard-coded value and assumption. Placeholders, fake data and TODOs are unfinished work.
15. Recommendations: one pick, why in plain words, impact (effort, cost, risk, change for users), the alternative and when to revisit. The owner's idea has a problem: say so, then follow their choice.
16. Code lives in `src/modules/<name>/` (front door `index.ts`, tests beside the code), `src/shared/` and `src/app/` (`ARCHITECTURE.md` §4); dependency-cruiser enforces the edges. Locate code with `codebase-memory` (`search_graph`, `trace_path`) before `grep` or `read`; read only the module the task names.
17. Write no Markdown the method does not name: no notes, plans, summaries, reports or justification files. Reports go in the reply; evidence goes in files the verify skill names. The guard blocks any other new `.md` file.
18. No hedging in anything an agent reads: no "consider", "usually", "should", "might", "could", "try to", "if possible", "where appropriate". Write the rule or delete it. The guard blocks these words in Markdown.

Machines enforce the rest: exact versions, append-only DECISIONS, doc shapes (docs check); suppressions, comments, gate config, git rules, new Markdown, hedge words (guard); module edges (dependency-cruiser); baseline and gate loosening (ratchet).

## 4. Job profiles
Load the lead skill first, and every skill the row names when the job reaches it, unasked. The skills hook loads `ux-ui` or `tdd` on your first code edit, hands you `deslop` before your first thermo-nuclear review, holds the review until your changes are committed, holds `gh pr create` until that review ends `Verdict: clean` on the committed HEAD and the PR is at most 400 changed lines, and holds `gh pr merge` until CI is green. Always on: `ponytail`, guard, lefthook, CI, `bun run check`. `caveman` is chat voice only: never product copy, docs or commit bodies.

| Job | Lead | When needed | Review |
|---|---|---|---|
| Product or feature spec | `product-spec` | `grilling`, `domain-modeling`, `research` | audit (`METHOD.md` §6) |
| Stack choice | `research` | `codebase-design` | VERIFICATION rows Verified |
| App UI, or a change to an existing screen | `ux-ui` | `modern-web-guidance` before any HTML, CSS or client JS; the `better-*` skill that owns each domain (accessibility, layout, writing, typography, colors, ui, motion); `ux-motion` when an interaction or state change is added, at the DBD §5 motion level; `state-machine` to build every state; `product-spec` Step 5 when logic changes | `interface-review`, then `better-interface` with every HIGH fixed and `Approve`; `break-ui` on each changed component; browser at 390 and 1440 |
| Marketing page | `design-taste-frontend` | `modern-web-guidance`, `antislop-copywriting`, `ux-motion`, the `better-*` domain skills | `interface-review`, then `better-interface` `Approve`; `fix-layout-shift`; Core Web Vitals |
| Copy, emails, documents | `antislop-copywriting` | `domain-modeling` | copy gate (`METHOD.md` §5) |
| Clone a UI 1:1 | `antislop-pixel` | `modern-web-guidance` | its pixel gates |
| Backend, data, API | `tdd` | `codebase-design`, `codebase-memory`, `create-formal-verification-skill` (concurrency, retries, state machines, money) | `security-audit` for money, auth, permissions, webhooks, keys |
| App has no `verify-<app>` | `create-verification-skill` | — | the generated skill ran once end to end |
| Bug or slowness | `diagnosing-bugs` | `codebase-memory`, `tdd` | `ponytail-review` |
| Before merge | `deslop` | `thermo-nuclear-code-quality-review` (verdict clean); only when screens changed: `interface-review`, then `better-interface` (`Approve`, every HIGH fixed), `break-ui` on changed components; only when the diff adds comment lines: `no-comments`; `build-design` from a design image when Doop is not signed in | `security-audit` (focused) for money, auth, permissions, data integrity, or medium+ size; CI green |
| End of phase | `ponytail-audit` | `burn-down`, `ponytail-debt`, `improve-codebase-architecture` (you pick the candidate; DECISIONS rows are its ADRs, `docs/GLOSSARY.md` its glossary, never a root `GLOSSARY.md`; no owner question) | audit, stand-in gates |
| Release and operations | `wizard` | `pr`, `diagnosing-bugs` | RUNBOOK drills |
| Agent docs (CLAUDE.md, AGENTS.md, skills) | `writing-for-agents` | — | — |

Helpers: `pr` (PR body), `caveman-commit` (commit subject), `variant` (UI options to pick from; replaces `prototype`), `handoff` (hand work to another agent), `no-comments` (code comments).

Stacks: `STACKS.md`. Pins: `versions.json`; `bun <kit>/scripts/freshness.ts` at the start of each project.
