# Lauren Tan's agent method, mapped to the kit (2026-12-15)

Lauren Tan (poteto): React Compiler team at Meta, then Cursor, now Grok Bot at SpaceXSI; author of the pstack plugin the kit already borrows from (D122).

## Sources
- Talk "All Code Is Slop (Except Mine)", AI Engineer CODE 2026, 2026-11-11: https://ai.engineer/code/2026/talks/lauren-tan, recording https://www.youtube.com/watch?v=O_zcc6Xl12g, official transcript https://ai.engineer/api/code/reading-download/transcripts/lauren-tan.md. Quotes below were read from the cleaned transcript at https://shared.btbytes.com/2026/all-code-is-slop-except-mine.html.
- pstack at commit `f15e96d3151566e00c8b23b9d1fc5b0a449015a3`: https://github.com/cursor/plugins/tree/f15e96d3151566e00c8b23b9d1fc5b0a449015a3/pstack (skills read: `statechart`, `maintain-formal-verification-skill`, `no-comments`, `create-formal-verification-skill`).

## Claims from the talk
1. Trust comes from the agent's environment, invested in as an inverted pyramid: the code itself (API design, architecture), then lint rules, types and tests, then runtime and formal verification, then a little prose (rules, skills, AGENTS.md) (2:02–2:58).
2. "Whenever you're correcting your agent, think about how you can make that a deterministic check instead of adding another line to your rules" (2:58).
3. The codebase is the largest input: workarounds and tech debt get copied as the established pattern, so keep it pristine (4:23).
4. Anything that needs nuance to use well gets banned outside a framework layer (`useEffect`); forbidden imports are enforced by the dependency graph (5:25–6:27).
5. Comments are where agents justify not doing the right thing; Grok Bot bans about 99% of them and uses lint errors that name the root-cause fix (6:55–8:19).
6. Review shrinks to verification artifacts: videos, screenshots, diagrams, formal verification. Runtime verification skills keep a feature map and a reusable CLI driver (9:39–10:37).
7. TLA+ model-checks major user flows (notifications across devices); Lean proves algorithms (a virtualization library). "Not a silver bullet", one more layer (10:49).
8. Property-based UI testing with Bombadil (11:34).
9. Most tokens go to verification; about 70% is a reported peer figure (12:04).
10. The `statechart` skill draws a TLA+ model as a state chart from the user's point of view, for review alongside screenshots (12:54).
11. Results: 11,000 PRs a month on the team, about 0.5% reverted, performance improved; release builds are fuzzed by agents that open and auto-merge fix PRs (13:31–16:18).
12. "If your inner coding loop produces slop, then automating that loop just produces more slop": foundations come before a factory (15:32).

## Where the kit stands

| Claim | Kit before 3.2.0 | 3.2.0 |
|---|---|---|
| 1, 2 Pyramid, corrections become checks | `rules/hqk-core.md` "Lessons" ladder (D122); oxlint, tsc, dependency-cruiser, knip, jscpd, baselines | unchanged |
| 3 Pristine codebase | `burn-down`, `ponytail-audit` at phase exit | unchanged |
| 4 Ban nuance, import boundaries | `.dependency-cruiser.mjs` module rules; lint template | unchanged |
| 6 Runtime verification, feature map | `create-verification-skill`, `maintain-verification-skill` | unchanged |
| 7 TLA+ | `create-formal-verification-skill` present but no step in `METHOD.md` ever ran it; no upkeep skill; no tested recipe | METHOD §2 step 3 runs it for order-of-events promises; §5 Phase exit runs `maintain-formal-verification-skill`; the skill has a TLA+ recipe proven with TLC 1.8.0 |
| 10 Statechart | none | the TLA+ recipe draws TLC's state graph as a Mermaid chart in the user's words for the owner |
| Release and operate (SDLC) | METHOD §1 step 6 was one line | §1 step 6 Release (release PR, tag, deploy, live `verify-<app>` drive, rollback) and step 7 Operate |

## Not taken, and why
- **pstack `statechart` itself:** about 35,000 lines with a Lean pipeline, installs Java and TLC through mise; the recipe gets the owner-facing chart from TLC's own `-dump dot,actionlabels`.
- **Comment ban (5):** no oxlint rule bans comments; the `comment-sicko` agent was removed in v3 lean (D119). Revisit when a real project shows comment slop.
- **Bombadil UI property tests (8), release fuzzing (11):** outer-loop tools; claim 12 says foundations first, and the kit has no real project yet.
- **TLC in CI:** needs a Java runtime in the project's CI and a gate edit; each project decides with a DECISIONS row when its model runs under a minute.

## TLA+ proof run (2026-12-15)
Scratch model of a pay request retried after a timeout (`/tmp/tla/Checkout.tla`, not kept), TLC from `tla2tools.jar` v1.8.0 (SHA-256 `23fd7a13617b05a86f2ed3de0d86776968fa1f4096bbff2f5db98190728d091d`) on Temurin JRE 21.0.13.1, `-workers 1`:
- Without an idempotency key: exit 12, `Error: Invariant ChargedAtMostOnce is violated.`, 5-step trace (you press pay, server charges, you press pay, server charges). 2.66 s, 95 MB.
- With the key: exit 0, `Model checking completed. No error has been found.`, 5 distinct states. 3.07 s, 95 MB.
- First fixed run failed with `Successor state is not completely specified`: an unparenthesized `IF … ELSE` swallowed the following conjuncts. The recipe now names this.
