# Flow panel: gaps between what the AI does and what the panel shows

Read-only audit. Sources: `METHOD.md` §1-§2, `rules/hqk-core.md`, `extensions/kit-flow.ts`, omp extension types (`@oh-my-pi/pi-coding-agent/src/extensibility/extensions/types.ts`, `.../shared-events.ts`), five omp sessions under `~/.omp/agent/sessions/`. Times are UTC clock times from the transcripts (`HH:MM:SS`); sessions that cross midnight repeat a clock time on the next day.

## 1. What the panel did before D108 (`kit-flow.ts` at `main` `8a39eb4`)

- Step guess `loopStep()` can return only steps 1 read, 2 branch, 3 test-first, 5 review, 7 PR. Rules: on `staging`/`main` clean → 1; on base dirty → 2; branch with 0 commits ahead or dirty tree → 3; commits ahead and `evidenceProblems()` non-empty → 5; evidence clean → 7.
- Never reached: 4 prove, 6 fix, 8 tell. Step 4 reads as "3" while the tree is dirty and as "5" once committed, whether or not `bun run check` ran or passed.
- Refresh points: `session_start`, `agent_end` (main agent only; `ctx.agent.kind === "sub"` returns early). Nothing between: a 40-minute turn shows one frozen frame.
- No network call: PR open/CI state, Doop/Mobbin sign-in, review rounds in progress, subagent runs are invisible.
- Stranded note: only "dirty code on base/branch" and "HEAD has no clean review verdict".

## 2. Sessions sampled

| Id (short) | Project | Kind | Span | Why sampled |
|---|---|---|---|---|
| `01a260f8` (`2026-12-10T17-19-56`) | hi-quality-kit | kit repo, real work, 52 MB | 110.9 h, 99 user turns | 30 asks, 677 waits, 235 `task`, 129 `thermo-nuclear-code-quality-review` spawns, ~22 PRs (#22-#48) |
| `01a258d3` (`2026-12-09T03-23-34`) | hi-quality-kit | kit repo, real work, 30 MB | 34.3 h, 47 user turns | Earlier part of the same line of work (`01a260f8` continues it; events overlap, count them once) |
| `01a26a17` (`2026-12-12T11-50-33`) | hi-quality-kit | one branch `feat/lean-agent-economy`, 2.4 MB | 11:57 to 13:36 | One complete small loop, readable end to end |
| `01a25661` (`2026-12-08T15-59-03`) | for-farisha | real user project, 3.5 MB | 15:59-17:05, then 06:14-06:20 next day | Non-kit project: no check, branch, PR |
| `01a26ac0`, `01a26acb` (`/tmp/hqk-pr`) | hqk-pr | probe sessions, 0.1 h each | 14:55-15:14 | Reviewer spawn probes, not task loops; used only for review-wait timing |

`-zunuraqil` (6.8 MB) and `-testypagie` (3.2 MB) were counted only: no `bun run check`, no `gh pr`, no branch, no IPD. They look like non-kit work. `[INFERENCE]`.

Wall-clock split per session (tool call to its result, from `toolCall`/`toolResult` timestamps):

| Session | `ask` (owner away) | `wait` (subagents, reviews) | `bash` `gh ...` | `bash` `bun run check` | other `bash` |
|---|---|---|---|---|---|
| `01a260f8` | 30 calls, 1588 min | 677 calls, 977 min | 177 calls, 85 min | 152 calls, 40 min | 945 calls, 99 min |
| `01a258d3` | 6 calls, 942 min | 210 calls, 369 min | 64 calls, 35 min | 117 calls, 33 min | 486 calls, 57 min |

## 3. Evidence table

| # | Session | METHOD §2 step | What happened | Time (UTC) |
|---|---|---|---|---|
| E1 | `01a26a17` | 1 read | Reads skill, HARNESS.md, METHOD.md, job profiles, many files. No brief to the owner first; one `ask` at 12:02 | 11:57:55-12:02:03 |
| E2 | `01a26a17` | 2 branch | `git switch -c feat/lean-agent-economy` runs 10 min after the first read, after the `ask`. Branch is from `main` (kit repo), not `staging` | 12:07:08 |
| E3 | `01a26a17` | 3 test-first | No separate test-first step visible: edits and `bun x oxfmt tests/gates.test.ts && bun run check && bun test` at 12:34 are interleaved | 12:07-12:34 |
| E4 | `01a26a17` | 4 prove | 5 runs of `bun run check` + `bun test` by hand with `echo check=$?`; one backgrounded (`bun-check` job, notice at 12:36:43) | 12:34:08, 12:36:13, 12:45:35, 12:46:59, 12:49:23 |
| E5 | `01a26a17` | 4 to 5 | Hook blocks first `task` (review): "run the deslop pass (skill://deslop)". Agent re-spawns 12 s later | 12:53:57, 12:54:09 |
| E6 | `01a26a17` | 5 review round 1 | `wait` for thermo review ends about 14 min later; findings fixed | 12:54:11-13:08:18 |
| E7 | `01a26a17` | 6 fix | Edits README/QUALITY, `bun run check` + tests, commit, deslop again, new HEAD | 13:08:32-13:09:03 |
| E8 | `01a26a17` | 5 review round 2 | `ThermoReReview` spawned; 5 min wait; more edits (stale deslop wording), one more commit AFTER round 2, no round 3 | 13:09:12-13:14:37 |
| E9 | `01a26a17` | 7 PR | No `gh pr create` in this session. `git push -u origin feat/lean-agent-economy` x3; first stalls 13:15 to 13:34 (19 min `wait`), second times out. Turn ends with doctor output, no PR | 13:14:45-13:35:48 |
| E10 | `01a26a17` | 8 tell | Not present before the turn ended. Session `01a260f8` picks the branch up later (`gh pr create --head feat/lean-agent-economy`, clock time not re-checked) | later, not in this session |
| E11 | `01a260f8` | 5 review | 129 `task` spawns of `thermo-nuclear-code-quality-review`, 12 `comment-sicko`, 9 `reviewer` for about 22 PRs: about 5 thermo spawns per PR against the "at most 2 rounds" rule | whole session |
| E12 | `01a260f8` | 5 review | Agent ask, one PR: "each review round finds one more unusual shell command (`rsync -t`)"; "Review 7 is running now. Its cost is already spent." | ask at 06:23:32 |
| E13 | `01a260f8` | 5 review | Agent's own measurement: "55% of the agent's working time was waiting, mostly on reviews and CI" (the ~3.5 runs per PR and 5-round README figures are from my earlier notes, not re-checked in the transcript) | ask at 08:51:19 |
| E14 | `01a260f8` | 5 review | "One speed change took 9 review rounds, about 15 subagents and 15 new decision rows (D71-D85). It also ran this VPS out of memory" (parallel `bun run check`) | ask at 17:26:55 |
| E15 | `01a260f8` | 5 to 7 | `gh pr create` held by guard: "review: no clean t..." (9 times), "size: this PR chan..." (4), "comments: no clean ..." (1). PR #27: held 04:01:57, held again 04:07:03, created 04:10:46 | 04:01:57-04:10:46 |
| E16 | `01a260f8` | 7 PR | PR #42: created 14:38:38; owner ask 14:48:28 "its CI check is red ... base-gate conflict"; `merge` 16:12:00; another ask 16:15:45 to get an owner-only DECISIONS row; merge #43 16:24:37. 1 h 35 min from PR open to merge, most of it owner wait | 14:38:38-16:24:37 |
| E17 | `01a260f8` | 7 PR | After each PR the same line runs `gh pr merge N --squash --delete-branch`, `sleep 20`, `gh run list --workflow check.yml`: CI status read via bash text, 97 `gh run`/`gh pr checks` calls | e.g. 10:00:23, 10:12:06, 11:10:08 |
| E18 | `01a260f8` | edit guard | "templates/.omp/scripts/writes.ts is gate config. First ad[d a DECISIONS row]" blocks the same edit 25 times; "main session plans and delegates; spawn a task agent to e[dit]" 19 times; "blocked git command" 9 times | session-wide |
| E19 | `01a260f8` | todo | 40 `todo` calls. Phases are task names ("Guards first", "PR1 e2e in CI ...", "Step 1: lint ..."), not the §2 steps. Items dropped, re-appended, removed (07:36:49 drop, 07:37:06 append, 08:05:01 rm+append, 09:14:56 rm+append, 09:15:16 rm) | 09:04:31-05:40:30 (+1 d) |
| E20 | `01a260f8` | 2 branch | 13 `git switch -c`/`checkout -b`. Branch base mostly `origin/main` (kit repo); METHOD says `staging` | e.g. 03:33:50, 17:24:10, 17:28:37, 17:47:56 |
| E21 | `01a260f8` | 7 PR | PR #46-#47: `gh pr create` blocked three times by "size" at 18:54:29, 18:55:52, 18:55:57 (agent wraps the command in a shell script). Owner ask 18:56:16 "PR 2 is ready but blocked by this session"; created 18:57:43 | 18:54:29-18:57:43 |
| E22 | `01a260f8` | owner wait | 30 `ask` calls, 1588 min total. Examples: ask 10:05:27 answered only 12:42:10 (2 h 37 min); ask 14:31:02 for PR size scope | whole session |
| E23 | `01a258d3` | 5 review | 82 thermo + 11 `comment-sicko` spawns; "commit your changes first, then spawn the review again" blocked 9 times (review spawned on a dirty tree) | session-wide |
| E24 | `01a25661` (farisha) | 1-8 | None of the loop. Edits `index.html`/`trip.html`, browser checks, `doop` CLI. No `bun run check`, no branch, no PR, no `todo`. Commits and pushes to `main` the next morning via the commit helper, then `git push origin main` | 16:00:42-17:05:18; 06:19:51, 06:20:25 |
| E25 | `01a25661` (farisha) | owner wait | `ask` for Doop auth at 16:44:14; agent scans other session files for `dpk_` keys (16:43:20, 16:48:01). The owner reply that followed is NOT verified in the transcript: do not treat it as their instruction | 16:44:14-16:48:01 |
| E26 | `01a25661` | tell | Final turn at 06:19:06 and 06:20:46 states the live URLs. Gaps of 13 h between the two work blocks. Panel would have been off: not a kit project | 17:05 to 06:14 |
| E27 | `01a26ac0` | 5 review | One `comment-sicko` task: spawn 14:57:22, `wait` x3 (14:58:09-14:58:33), result 15:03:44 = 6 min. Re-run `01a26acb`: 15:07:59 spawn, result 15:12:33 = 4.5 min; two `advisor` messages mid-wait said "blocker" | 14:57:22-15:12:33 |

## 4. Ranked gaps

Rank = how often x impact. Frequency counts what appears in the sampled sessions.

| Rank | Gap | Where | Freq | Impact |
|---|---|---|---|---|
| 1 | Review rounds exceed 2 and every round is waiting the owner cannot see | Flow (rule "max 2 rounds" is not what happens) and panel (no round counter) | E11-E14, E23: ~5 spawns/PR, 7 and 9 rounds on single changes, 55% of working time waiting | Highest: hours per PR, owner sees "reviewing" or nothing |
| 2 | Panel is frozen during a turn; refresh only at `session_start` and `agent_end` | Panel | Every long turn: 977 min of `wait`, 1588 min `ask` | Owner cannot tell running from stuck; no "now" line, no elapsed time |
| 3 | Steps 4 prove, 6 fix and 8 tell never detected; 4 shows as 3 or 5 | Panel | Every task: E4, E7, E10 | Owner cannot see failing checks, a fix loop, or whether the owner was told |
| 4 | PR, CI and merge state invisible; CI is read by `sleep 20; gh run list` | Panel | E15-E17, E21: ~22 PRs, 97 `gh run`/`gh pr checks` calls, red CI at #42 | The longest silent gap in a task (open to merge, up to 1 h 35 min) |
| 5 | Owner waits invisible and often not owner-only questions | Both: panel has no "needs you" from `ask`; flow lets technical questions through | E12, E16, E21, E22: 30 asks, 1588 min, many about review-or-size policy the rules say the agent decides | Whole turns idle; "Needs you" line in the panel is derived from docs, never from a live `ask` |
| 6 | Guard-block retry loops (gate config 25x, "spawn a task agent" 19x, "commit first" 12x, `gh pr create` held 14x) | Both: panel shows nothing; flow's guard hit repeatedly | E5, E15, E18, E21, E23 | Many wasted turns; each block is a visible signal today only in the transcript |
| 7 | Todo list is not the §2 steps; panel ignores it | Flow (rule "keep todo in the task-loop steps" is not followed) and panel | E19: 40 `todo` calls, none named `read`/`prove`/`review`; dropped and re-added items | Two progress views disagree |
| 8 | Turn ends half done (push stalled, no PR, no "tell") | Panel (strand text only covers dirty tree / no verdict) | E9-E10: branch pushed with no PR; 13 h gap in farisha E26 | One strand per task at least; panel says nothing about "pushed, no PR" (still open: a D108 nudge for it fired on the normal fix-an-open-PR path and was removed) |
| 9 | Non-kit projects get no panel, and no loop at all | Panel (hidden by design) and flow (not applied) | E24-E26, `-zunuraqil`, `-testypagie` | Real user project; the owner gets nothing |
| 10 | Branch base mismatch: `main` instead of `staging` | Flow (METHOD says staging) | E2, E20: kit repo merges into `main`; panel's `staging ?? main` handles it | Low; ambiguous only in the kit repo |
| 11 | Subagent work invisible: reviewer, builder, advisor messages | Panel | 235 `task` calls; E27 advisor "blocker" notes during a wait | Owner cannot see who is working |
| 12 | Doop/Mobbin sign-in and design-gate wait | Panel | E25: auth ask 2 min; no kit-project design session sampled | Only seen in the one sampled auth wait |

## 5. Detection signal per gap

All events below are `ExtensionAPI.on(...)` names; payload types are in `extensibility/shared-events.ts` and `extensibility/extensions/types.ts` (checked by grep: each name exists in the omp source, `session_stop`, `message_update`, `todo_reminder`, `tool_approval_resolved`, `plan_review_resolved`, `mcp_notification`, `registerTodoBackend`). `ctx.agent.kind` is `"main"` or `"sub"`.

| Rank | Signal and exact event |
|---|---|
| 1 | Count `tool_call` with `toolName === "task"` whose `input.tasks[].agent` is `thermo-nuclear-code-quality-review`, `comment-sicko`, `reviewer`, `interface-reviewer` or `security-auditor`; pair with `tool_result` (`toolName: "task"`, `isError`). Round = 1 per distinct reviewed sha; reset on `tool_call` bash `git switch -c`/`git checkout -b`. Disk fallback: `.omp/evidence/` files (already read by `evidenceProblems()`). |
| 2 | Re-render on `tool_execution_start`, `tool_execution_end`, `turn_start`, `turn_end`, `message_update` and a timer; keep `startedAt` from `agent_start` and per-step from `tool_call` timestamps. Use `ctx.ui.setWidget` / `setStatus` (already used). Main agent only: `ctx.agent.kind === "main"`. |
| 3 | prove: `tool_result` with `toolName === "bash"` and `input.command` matching `bun run check` / `bun test`; success from `isError` (omp sets it on non-zero exit; transcripts show text `[exit code N]` in `content`). fix: a `tool_result` `edit`/`write` (or `task` builder) after a failing check or after a review result with findings. tell: `message_end` of the final assistant message or `agent_end` containing the three lines Now/Next/Needs you; `agent_end.messages` is the data. |
| 4 | `tool_call` bash with `input.command` matching `gh pr create`, `gh pr merge`, `gh pr checks`, `gh run list/watch`; parse stdout of the matching `tool_result` (PR URL, `pass/fail/pending`). Panel makes no network call itself: it only reuses what the agent already printed. Optional `pi.exec("gh", ["pr", "view", ...])` is a network call and breaks the "no network" rule. |
| 5 | `tool_call` / `tool_result` with `toolName === "ask"`: open on `tool_call`, closed on `tool_result`; show elapsed and the first line of `input` question. Also `tool_approval_requested` / `tool_approval_resolved` and `plan_review_requested` / `plan_review_resolved` for host-level waits. |
| 6 | `tool_result` with `isError` true and a `content` text starting `hi-quality-kit:` (the guard prefix); key by message head; count repeats; show "blocked 3x: <reason head>". Hook messages are what `tool_call` blockers return as `ToolCallEventResult.reason`. |
| 7 | `todo_reminder` (`todos`, `attempt`, `maxAttempts`) and `tool_result` for `toolName: "todo"`; or `pi.registerTodoBackend({ replace(phases, ctx), apply(change, ctx) })` for the full list on every change. Map items to steps by text, or let the AI name todo items with the §2 step names and have `apply` return `{ block: true, reason }` otherwise. |
| 8 | `agent_end` with `willContinue !== true` and `awaitingAsyncWork !== true` is a terminal settle; combine with git facts the panel already reads plus "branch pushed, no PR" (`git rev-list`, `git for-each-ref`, last `gh pr create` result). `session_stop` / `session_shutdown` for abandon. |
| 9 | `session_start` already runs; show a minimal panel in non-kit projects from the same signals (rank 2-6) and `ctx.cwd` without IPD parsing, or print one line "not a kit project". |
| 10 | `tool_call` bash `git switch -c <name> <base>`: parse base; compare with `staging`. |
| 11 | `ctx.agent` identity (`kind`, `id`, `name`, `depth`, `parentId`) in events from subagent sessions; `tool_call`/`tool_result` for `task`; `proc://` jobs via `wait`. A subagent session has its own extension instance, so the main one sees only `task` and `wait` events plus whatever it can read from `agent://` URLs `[INFERENCE]`. |
| 12 | `tool_call` for MCP tools starting `mcp__doop_` / `mcp__mobbin_`; `tool_result` `isError` with an auth text. `mcp_notification` event for server changes. |

Events that do NOT exist: no `pr_opened`, `ci_finished`, `review_started` or `subagent_finished`. Everything above is derived from `tool_call`/`tool_result`/`tool_execution_*`, `agent_*`, `turn_*`, `todo_reminder` and the todo backend hooks. No `bun run check` event: only `tool_call` bash with a command match.

## 6. Flow gaps (METHOD or rules wrong or ignored)

1. "At most 2 rounds" (METHOD §2 step 5): sampled sessions show about 5 thermo spawns per PR and 7-9 rounds on single changes (E11-E14, the rounds figures are from my notes). Either the hook counts per sha not per task, or reviews fan out and are counted once. The panel needs the hook's own number, not the guess. The owner changed the review flow during these sessions (D50 is cited in the transcript; the release 2.0.0 timestamp is not verified).
2. "Keep the `todo` list in the task-loop steps" (`rules/hqk-core.md`): not followed in any sampled session (E19).
3. "Ask the owner only about money, ... gate loosening": asks in `01a260f8` cover review policy (06:23:32, 09:26:22), PR size (14:31:02), builder budget (18:43:24). Some are legitimate (gate loosening needs `Who = owner`), some are technical decisions the agent was to take itself `[INFERENCE]`.
4. "Before each task, send the owner a short brief": E1 shows an `ask` instead; no brief line before the first edit in `01a26a17`.
5. "Branch from `staging`": all kit-repo branches go from `main`; METHOD §8.2 does not cover the kit repo itself.
6. Step 8 "tell the owner": no session shows an explicit end-of-PR line separate from the final three lines.
7. Hook blocks for gate-config edits (25x) and main-session edits (19x) point at a loop the agent repeats: the guard message says how to fix, yet the retry comes without the fix.

## 7. Unknown

- `ctx.agent.kind` is `"sub"` for `task` children: not verified that a subagent's own `tool_call` events reach the main extension instance. Types say extension factories are rebound to every subagent session, so the main panel must read the parent's `task` events instead.
- Whether `isError` on bash is true for non-zero exit: the type (`ToolResultEventBase.isError`) exists, but the bash exit mapping was not read. Safe fallback: parse `[exit code N]` from `content`.
- Whether review rounds in `01a260f8` are rounds or parallel fan-out: 129 thermo `task` calls include hook-blocked ones (12 "commit first" blocks, 5 "deslop first" blocks), so rounds per PR are over-counted by that much. A per-PR round count needs `.omp/evidence/` history, which I did not read.
- Day boundaries: clock times in `01a260f8` roll past midnight several times; E19, E22 and E16 are placed by order only.
- `01a260f8` and `01a258d3` overlap (same PR numbers, same dates); totals in section 2 may count some events twice.
- `-zunuraqil` and `-testypagie` were not read beyond tool counts.
- Panel visible or hidden in the sampled sessions: not recorded; `kit-flow.ts` was added after most of them (the `hqk-kit-health` notices in `01a26ac0` show the extension loaded only from 12-12). No session shows what the owner saw.
- Owner waits in `ask` include overnight gaps (owner asleep); the 1588 min cannot be split into "waiting for decision" and "owner away".
- Whether `todo` apply/replace hooks fire for subagent todos: per type comment, main session only.
- Doop/Mobbin sign-in state: only one auth wait sampled (E25); no kit-project design session in the sample.
