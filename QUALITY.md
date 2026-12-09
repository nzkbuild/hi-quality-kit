# What high quality means here

Quality is measured against the owner's goal, not against taste. Work is high quality when the people it is for get what the owner intended, safely, without surprises, and it stays cheap to change. Everything else serves that.

Order when two goods conflict:
1. The user can do the job the product exists for, on their own device.
2. Honest and safe: no lost or leaked data, no dark patterns, errors that help.
3. Everyone can use it: accessibility, plain words, slow phones and networks.
4. Current: built on maintained, recent, standard parts and patterns.
5. Easy to change: small, clean, tested code.
6. Lean process: no step, file or word that does not pay for itself.
7. Looks good, judged by the people it is for.

## Bad, and what catches it

Each kind of bad work has a detector. Stronger layers come first: a check the agent cannot skip beats a judged warning, which beats written guidance. `Gap` means nothing catches it yet.

| Area | Bad looks like | Caught by | Layer |
|---|---|---|---|
| Goal | Builds what nobody asked for; misses what the owner did not say | PRD rules and §3c defaults; docs-check (Q defaults); IPD "Done when" tests | check + procedure |
| Goal | Feature works in code but a user cannot finish the flow | Persona usability run (`docs/VERIFICATION.md`) | AI stand-in gate |
| Correctness | Untested behaviour, regressions | test first (`tdd`), hidden-test style "Done when", CI | check |
| Correctness | Works in tests, broken when a user drives it | `verify-<app>` drive with saved evidence on every task (`create-verification-skill`, AGENTS rule 8) | agent self-check |
| Correctness | Bugs only some orders or inputs reach (races, retries, money state) | `verify-<area>` formal check (`create-formal-verification-skill`) | check |
| Correctness | A defect found after "done" comes back | the guard that would have caught it lands before the fix (AGENTS rule 9) | procedure |
| Clean code | New lint or type faults in old code | `.omp/baseline.json`: counts per file and rule only shrink (`baseline.ts`, gate-ratchet) | check |
| Clean code | Old lint, type and comment faults stay forever | `burn-down` at every phase exit; phase-exit gate needs a smaller baseline | skill + gate |
| Honesty | "Done" or "green" without proof | guard `agent_end` re-check; `hqk-honest-done` | hook + judged rule |
| Honesty | Tests weakened or inputs special-cased to pass | `hqk-no-gaming-checks`; reviewer agent | judged rule + review |
| Safety | Secrets in code | gitleaks (commit, check, CI) | check |
| Safety | Unsafe money, auth, permission code | `security-audit` focused review; CAPABILITIES tests | review + check |
| Trust | Dark patterns, deletes without confirm, useless errors | honesty and trust gate (`reviewer`); judged rule `hqk-ux-honesty` | gate |
| Access | Fails keyboard, screen reader, contrast | axe-class scan, keyboard-only agent run, contrast MCP | AI stand-in gate |
| Access | Slow on a cheap phone | Core Web Vitals under throttling (TRD budgets) | AI stand-in gate |
| Current | Pinned tools or plugins fall behind | `bun scripts/freshness.ts` (fails a major behind or a failed lookup) | check (kit) |
| Current | Project dependencies fall behind | `bun outdated` at every phase exit (RUNBOOK) | procedure |
| Current | Old web patterns (custom modals, JS for what CSS does) | `hqk-ui-profile` makes the agent search `modern-web-guidance` first | rule + skill |
| Current | Deprecated language APIs | OMP built-in rules (`ts-*`, `go-*`, `rs-*`) | rule |
| Current | Unproven library claims in the design | `VERIFICATION.md`: nothing builds on Assumed | procedure |
| Clean code | Lint, type, format errors; suppressions | oxlint (all categories) with TypeScript diagnostics, oxfmt; guard suppression rule | check + hook |
| Clean code | Dead files, exports, dependencies | knip, depcruise no-orphans | check |
| Clean code | Copy-pasted code, the same function written twice | jscpd against `.omp/jscpd-baseline.json` (only shrinks) | check |
| Clean code | Stub bodies, long signatures, old React and test APIs, hand-rolled built-ins | oxlint Airbnb parity and agent-slop picks (`LINT.md` §3) | check |
| Clean code | Module boundaries crossed, cycles | dependency-cruiser | check |
| Clean code | Comments restating code, narrating, excusing our own code; TODOs; dead code | guard comment rule (blocks new comments off the `no-comments` keep list); `no-comments` review on every PR diff | hook + review |
| Clean code | Needless abstraction, bloat | `ponytail` default; `ponytail-review` before merge | skill + review |
| Generic AI | Clichés, vague copy | copy gate; `antislop-copywriting`; judged rules `hqk-no-generic-ai`, `hqk-plain-copy` | gate + skill |
| Generic AI | Template-looking UI | design gate (signed frames, visual judge) | AI stand-in gate |
| Process | Gates quietly loosened | gate-ratchet, kit-lock, base-branch ratchet in CI | check |
| Process | Docs and code drift | docs-check; change sweep rule; audit | check + procedure |
| Process | Pushes to main, force pushes, hook bypass | guard (agent pushes to `main`, force pushes, history rewrites, `--no-verify`); local pre-push hook (lefthook in projects runs the checks; `.githooks/pre-push` in the kit also refuses `main`); GitHub branch protection only where the repo's plan allows it | hook |
| Process | Code, config or Markdown written through bash or eval to skip the guard | guard: no code or Markdown content from bash or eval (redirects, `tee`, in-place edits, file APIs, patches, copies from outside the repo); config, Markdown and git rules on both; every file of a multi-file edit checked | hook |
| Access | Controls without names, images without alt, clickable divs, unlabeled fields | judged rule `hqk-a11y-markup`; axe-class scan at phase end | judged rule + AI stand-in gate |
| Safety | Untrusted input reaches SQL, shell, HTML, paths, eval or redirects unchecked | judged rule `hqk-untrusted-input`; `security-audit` | judged rule + review |
| Process | Steps skipped, deferred or stubbed without the owner's approval | judged rule `hqk-no-skipped-steps`; every step held by a machine gate (`pipeline.json`) | judged rule + hook + CI |
| Process | Owner asked technical questions | AGENTS §2 ask rules; judged rule `hqk-plain-owner` | rule |
| Process | Ceremony: steps, docs or text that change nothing | Gap | — |
| Cost | Rework from late defects | every row above, earliest layer first | — |
| Cost | Paying for text that does nothing | Gap | — |

## Gaps (named, not hidden)
- Stacks other than plain TypeScript/Bun are not yet proven (`STACKS.md`).
- AI stand-in gates are procedures; no project has run them on a real UI yet.
- A judged rule fires after the output it judges, so the output already ran; its flag then blocks `gh pr create` until the fix and a new clean review. Judged rules fire only when the judge role is a TypeSafe jev model, which `doctor` requires.
- Baselines cover oxlint with TypeScript diagnostics (`.omp/baseline.json`), dependency-cruiser edges (`.omp/depcruise-known.json`) and jscpd clones (`.omp/jscpd-baseline.json`). knip, docs check and a scaffold's own `check-types` (vue-tsc, svelte-check) have none, so existing code clears them at adoption (`METHOD.md` §8.3).
- The guard reads command text, not the shell: a write hidden behind a script file it cannot read (`bash x.sh` where `x.sh` writes code) passes the hook; `bun run check`, the comment review and the diff review still see the result.
- Nothing checks that a `verify-<app>` drive ran for a task; the PR's evidence paths and the reviewer are the check.
- "Looks good" has no detector beyond the visual judge and the owner's eye.
- An agent with full repo access can still edit the kit lock or CI; the ratchet makes it visible and fails by default, and the base-branch ratchet in CI plus diff review are the backstop. `git checkout main && git push` in one command is blocked: the guard refuses any command that moves HEAD onto `main` or `staging` and pushes (`tests/redteam.test.ts` tries each cheat through the real handlers).
- `bun scripts/bench.ts` measures kit-on against kit-off on five tasks; the first run passed 5 of 5 both ways, so it does not yet separate them (D10). It does not measure cost.
