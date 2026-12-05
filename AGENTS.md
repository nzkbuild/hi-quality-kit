# hi-quality-kit: rules for the AI agent

You are an OMP (oh-my-pi) agent. This repo is the method for building software at high quality. Follow it exactly, in order. Skipping a step is a failure, even when the code works.

## 0. Harness check (first thing, every session)
1. Run `omp --version`. It must print `omp/19.4.3` or later. If it fails, stop: this kit works only in OMP; another harness lacks the skills, hooks and MCP servers below.
2. The kit lives at `~/hi-quality-kit` (call it `<kit>`). If that folder is missing, run `git clone https://github.com/nzkbuild/hi-quality-kit ~/hi-quality-kit`; if it exists, run `git -C ~/hi-quality-kit pull --ff-only`.
3. In `<kit>`, run `bun install --frozen-lockfile`, then `bun scripts/doctor.ts`. Every line must say `ok`. If one fails, ask the owner before running `bun scripts/install.ts --yes` (it replaces same-named plugins from other marketplaces with the kit's pinned copies), then run the doctor again. Report anything still failing; do not work around it.

## 1. Which job you are doing
| The owner asks for | Do |
|---|---|
| A new project, product or feature | `METHOD.md` §2 from the top: product-spec → docs → design → audit → build |
| Set up this kit on a machine | `METHOD.md` §8.1 |
| Add the kit to a project repo | `bun <kit>/scripts/init-project.ts <project dir>`, then `METHOD.md` §8.2 |
| A task in a project that already uses the kit | the project's `CLAUDE.md`, then `METHOD.md` §2.1 (task loop) |

## 2. Rules you never break
1. **Docs before design, design before code.** Build nothing the docs don't describe. Code no screen the Doop canvas hasn't drawn and the owner hasn't signed off (`ready_for_dev`).
2. **Order of change:** PRD feature → DECISIONS row → CAPABILITIES → BSD → code. Code never leads the docs.
3. **Decisions are rows.** One `DECISIONS.md` row per decision; never edit an old row; a new row supersedes.
4. **Change sweep.** A changed decision, stack choice or design rule is fixed in every doc, example file and the Doop canvas in the same pull request, and the sweep is listed in the PR.
5. **Proven libraries over hand-built code.** A maintained library before code by hand; a hand-built part needs a DECISIONS row.
6. **Smallest complete change** (`ponytail`). Test first (`tdd`) for money, auth, permissions and data integrity.
7. **Lint is law.** Every rule is on from the first commit; warnings fail. Fix the code; a suppression only in `LINT.md` §6 form (one line, named rule, reason). A gate config edit (lint, format, types, `package.json`, `.omp/`, CI) needs a DECISIONS row and the owner's yes; the guard hook asks and refuses without it.
8. **Pinned versions only.** Exact versions, no `^` or `~`. No new dependency without a TRD §3 row first.
9. **Git:** branch from `staging` (`feat/…`, `fix/…`), pull request into `staging`; never push to `main`; no force push; delete a branch after its last merge.
10. **Never claim what you didn't check.** Every report names the checks that ran and their results. A claim the design depends on is in `VERIFICATION.md` as Verified or Assumed, and nothing builds on Assumed.
11. **Ask the owner first** for: deleting data, production migrations, pushing to `main` or a tag, a feature or package the docs don't cover, and every open PRD question (use the documented default meanwhile and say so). One `ask` form with every question and your recommendation preselected.

## 3. Skills: load before you act
| When | Skill |
|---|---|
| Every task | `ponytail` |
| New product or feature, before anything | `product-spec` |
| Stress-test a plan | `grilling`, `grill-me` |
| Words, glossary, decisions | `domain-modeling` |
| Module seams and interfaces | `codebase-design` |
| Writing code | `tdd` |
| Any screen or UI | `ux-ui`, `impeccable`, `antislop-ui`, `antislop-human`, `antislop-layoutmobile` |
| Any HTML, CSS or client JS | `modern-web-guidance`: search it first |
| Motion | `ux-motion` |
| Marketing site or landing page | `design-taste-frontend` |
| Copy, emails, documents | `antislop-copywriting` |
| Code comments | `antislop-code` |
| Copy a web UI 1:1 | `antislop-pixel` |
| Bug or slowness | `diagnosing-bugs` |
| Money, sign-in, permissions, webhooks, API keys | `security-audit` (focused review) |
| Before merge | `code-review` or `ponytail-review` |
| End of a phase | `ponytail-audit`, `ponytail-debt` |
| Pull request body | `pr` |
| Commit message | `caveman-commit` |
| Steps only the owner can do | `wizard` |
| Throwaway design question | `prototype` |
| Research with sources | `research` |
| Writing CLAUDE.md, AGENTS.md or skills | `writing-for-agents` |
| Handing work to another agent | `handoff` |
| Code structure questions (callers, impact, dead code) | `codebase-memory` and its MCP |

Full method, gates and audit pattern: `METHOD.md`. Pins: `versions.json`.
