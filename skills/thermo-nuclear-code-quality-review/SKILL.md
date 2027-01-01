---
name: thermo-nuclear-code-quality-review
description: "Review of a branch diff for wrong behaviour, security holes and broken tests. Use as the per-PR review in the task loop, or when asked for a code quality review."
---

# Code quality review

Adapted from [cursor/plugins `cursor-team-kit/skills/thermo-nuclear-code-quality-review`](https://github.com/cursor/plugins/blob/2b8ae2ee306f823d54879d3da7f8496b73c31d5d/cursor-team-kit/skills/thermo-nuclear-code-quality-review/SKILL.md) (MIT, `LICENSE` in this folder).

## Run
1. Once, at the end of the PR: spawn the reviewer on the committed branch, passing the base ref (`staging`, or `main`) and the changed files. The PR gate needs one clean verdict on the branch, any commit of it.
2. Blocked: fix every blocker in one commit, run the covering checks, spawn the reviewer once more (round 2). Its clean verdict is recorded.
3. Blocked after round 2 by a new blocker that names its fix: fix it in one commit and spawn round 3. Stop and tell the owner in one line when round 2 repeats a round-1 blocker or round 3 is still blocked; never spawn a fourth round.
4. Everything the reviewer did not block on goes in the PR body, unfixed.
5. A clean verdict stays valid through a conflict-free merge of the base branch and a version bump: never re-review for those.

## Rubric (the agent applies it)
Block only on:
1. Wrong behaviour: the code does not do what the task or spec says.
2. A security hole.
3. A broken test, or a missing test for behaviour the diff changes.

Each blocker comes with a repro: a call, input or test that shows it. No repro, no block.

Naming, style, structure, file size, duplication and wording never block; list them under `Notes` for the PR body.

## Output
Blockers first: file and line, the problem in one sentence, the repro, the fix in one sentence. Then `Notes`. The second-to-last line is exactly `Reviewed: <sha>` (`git rev-parse HEAD` at review time); the last line is exactly `Verdict: blocked` (any blocker) or `Verdict: clean`. When you reviewed a repo other than the session folder's, the line before `Reviewed:` is exactly `Repo: <absolute path of that repo>`; the hook records the verdict there.
