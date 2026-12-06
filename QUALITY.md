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
| Honesty | "Done" or "green" without proof | guard `agent_end` re-check; `hqk-honest-done` | hook + judged rule |
| Honesty | Tests weakened or inputs special-cased to pass | `hqk-no-gaming-checks`; reviewer agent | judged rule + review |
| Safety | Secrets in code | gitleaks (commit, check, CI) | check |
| Safety | Unsafe money, auth, permission code | `security-audit` focused review; CAPABILITIES tests | review + check |
| Trust | Dark patterns, deletes without confirm, useless errors | `hqk-ux-honesty`; trust gate | judged rule + gate |
| Access | Fails keyboard, screen reader, contrast | axe-class scan, keyboard-only agent run, contrast MCP | AI stand-in gate |
| Access | Slow on a cheap phone | Core Web Vitals under throttling (TRD budgets) | AI stand-in gate |
| Current | Pinned tools or plugins fall behind | `bun scripts/freshness.ts` (fails a major behind) | check (kit) |
| Current | Project dependencies fall behind | `bun outdated` at every phase exit (RUNBOOK) | procedure |
| Current | Old web patterns (custom modals, JS for what CSS does) | `hqk-ui-profile` makes the agent search `modern-web-guidance` first | rule + skill |
| Current | Deprecated language APIs | OMP built-in rules (`ts-*`, `go-*`, `rs-*`) | rule |
| Current | Unproven library claims in the design | `VERIFICATION.md`: nothing builds on Assumed | procedure |
| Clean code | Lint, type, format errors; suppressions | oxlint (all categories), tsc strict, oxfmt; guard suppression rule | check + hook |
| Clean code | Dead files, exports, dependencies | knip, depcruise no-orphans | check |
| Clean code | Module boundaries crossed, cycles | dependency-cruiser | check |
| Clean code | Comments restating code, TODOs, dead code | `hqk-comment-hygiene` | judged rule |
| Clean code | Needless abstraction, bloat | `ponytail` default; `ponytail-review` before merge | skill + review |
| Generic AI | Clichés, vague copy | `hqk-no-generic-ai`, `hqk-plain-copy` | judged rule |
| Generic AI | Template-looking UI | design gate (signed frames, visual judge) | AI stand-in gate |
| Process | Gates quietly loosened | gate-ratchet, kit-lock, base-branch ratchet in CI | check |
| Process | Docs and code drift | docs-check; change sweep rule; audit | check + procedure |
| Process | Pushes to main, force pushes, hook bypass | guard; lefthook; branch protection | hook + check |
| Process | Owner asked technical questions | `hqk-plain-owner` | judged rule |
| Process | Ceremony: steps, docs or text that change nothing | eval ablation (`~/hqk-audit/eval`): cut text that does not change results | measurement |
| Cost | Rework from late defects | every row above, earliest layer first | — |
| Cost | Paying for text that does nothing | eval: cost per condition | measurement |

## Gaps (named, not hidden)
- Stacks other than plain TypeScript/Bun are not yet proven (`STACKS.md`).
- AI stand-in gates are procedures; no project has run them on a real UI yet.
- Judged rules warn after the output; they do not block. The checks block.
- "Looks good" has no detector beyond the visual judge and the owner's eye.
