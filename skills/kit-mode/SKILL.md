---
name: kit-mode
description: The kit's router for pstack playbooks. Use for any non-trivial coding task: bug fix, feature, refactor, perf issue, investigation, prototype, visual parity, PR, babysit, multi-phase plan, session pickup, shipping, or an unattended run.
---

# Kit mode

For Normal and Risky jobs (`rules/hqk-core.md` "Jobs"); a Small job needs no playbook. Pick one, read it and apply the OMP mapping below. The job type decides the steps: drop any playbook step it does not have. When the task changes behaviour or structure, pick its checks with `skill://proof-ladder` before the first edit.

## Playbooks

Read each as `skill://poteto-mode/playbooks/<name>.md`.

| Task | Playbook | Add |
|---|---|---|
| Explore or answer a question | `investigation` | |
| Fix a bug | `bug-fix` | `runtime-forensics` for live failures |
| Fix slowness | `perf-issue` | `trace-forensics` for traces |
| Improve a measured number | `hillclimb` | |
| Build a feature | `feature` | |
| New product or screens from an idea | `feature` | `product-spec` first (docs), then `ux-ui`, then design in Doop per `METHOD.md` §4, all before any scaffold or screen code |
| Restructure without behaviour change | `refactoring` | |
| Test a fork by running it | `prototype` | |
| Match a design or screenshot | `visual-parity` | |
| Open a PR | `opening-a-pr` | |
| Watch PR status | `babysit` | |
| Resume earlier work | `session-pickup` | |
| Stop cleanly mid-task | `pause-safely` | |
| Multi-phase plan | `multi-phase-plan` | |
| Land a green stack | shipping: the kit's release step | P3 verifier |
| Run unattended | `autonomous-run` | `omp --goal "<objective>"` (no token budget) or `omp -p` for scheduled runs; stop rules in Unattended runs |

Not used by the kit: `autopilot-*`, `eval`, `authoring-a-skill`, `worktree-cleanup`.

One owner per topic: `tdd` is the mattpocock skill from the kit's pinned plugins, not pstack's copy. Laziness is `ponytail`; skip pstack's `principle-laziness-protocol`.

## OMP mapping

- A playbook says to delegate the code, or to run `architect`, `arena` or `interrogate` → do the work inline. Use them only when the owner asks or two designs are still open after you compared them yourself.
- Task or generalPurpose subagent → OMP `task` tool with an agent type. Read-only work → `scout`. Code-writing work → `kit-worker`.
- AskQuestion → `ask`, one form, with the pick preselected.
- Transcripts → eval `archive`.
- Cursor `/loop` → OMP loop or goal mode.
- control-ui or control-cli → `verify-<app>` skill plus the `browser` agent.
- deslop → `ponytail-review` and `antislop`.
- Before review → no-comments: remove comments the code already says.
- The owner pastes `[<button …>Pay now</button> in CheckoutForm (at <path>:<line>:<col>)]` (React Grab) → that is their pointer: open that file at that line first, then work from it.

## Unattended runs

- Never set a goal `token_budget`, `--max-cost`, `--max-time`, `task.maxRuntimeMs` or `softRequestBudget`. Spend never stops work; there is no wall-clock kill.
- Stop and run `pause-safely` when: the guard reports the same failure again (it asks for the owner); the same gate fails 3 times; two fixes share one premise and fail the same gate (`principle-attack-the-premise`).
- Then write the owner one paragraph: what ran, what failed, the premise, the next step.

Every playbook ends at "Done" in `rules/hqk-core.md` "Checks".

Verification: use pstack's `create-verification-skill`, `maintain-verification-skill`, `create-formal-verification-skill` and `maintain-formal-verification-skill`, then read `skill://kit-mode/verification-addendum.md` for the kit's paths, proof standards, TLA+ recipe and worker rules.
