---
name: no-comments
description: "Spawn the comment-sicko agent on a diff, fix accepted findings, and encode claimed constraints. Use before every merge, when the guard blocks a comment, or when asked to clean up comments."
---

# No comments

Adapted from [cursor/plugins `pstack/skills/no-comments`](https://github.com/cursor/plugins/blob/2f87c854fe3e2fcda44ca86b46ede35aad3c46b7/pstack/skills/no-comments/SKILL.md) (MIT, `LICENSE` in this folder).

Spawn comment-sicko. Act on accepted findings. Defer to its fresh perspective.

The guard hook enforces the same keep list at edit time: it refuses a new comment in a code file unless it is a doc comment, a license header, a tool directive, a link to the issue, RFC or vendor doc that forces the behaviour, or starts with the `ponytail` `shortcut:` marker. This skill is the review that catches what a pattern cannot: doc comments that narrate, links that excuse our own code, comments written by bash, and a `shortcut:` comment missing its limit or its upgrade trigger.

## Scope

Use the caller's files or diff. Otherwise use the current diff against the merge base with `staging` (or `main` if there is no `staging`), including the working tree.

## Steps

1. Commit, then run comment-sicko with the scope in the same `task` call as the other review agents the diff needs (`METHOD.md` §2 step 6); the skills hook holds a review of uncommitted work. Do not restate its rules.
2. Inspect its report and diff. Reject application-code edits, scope escapes, exception-protected deletions, misstated `MUST KILL` reasons, and flags that treat kept intentional code as guilty. Reshape flags on our-code surprises stay actionable; do not restore those comments. A keep survives only with proof it is about something we cannot change. Audit missed scoped lint and TypeScript suppressions; correctness or safety suppressions stay actionable `MUST KILL`s. Restore deletions only with exact exceptions and scoped proof. Before accepting a thin `IMPORTANT` or `do not remove` kill or keep, trace its symbol (`lsp` references, `codebase-memory` trace, `git log -L`). If a kill is ambiguous, do not restore. If a keep is refuted or still ambiguous, delete it. Revert and rerun one rejected report with the failure named. Reject a second, report it open, and fail the skill.
3. Fix trivial accepted flags directly: delete a dead path, drop a parameter, use the real API. If any fix needs a shape, run `codebase-design` once for the accepted set and surrounding code. Stop at the sketch; step 4 implements.
4. Implement the smallest root-cause fix in scope (`ponytail`). Remove every named workaround. If the root cause is out of scope, land the smallest in-scope fix and report the rest open. Never widen the scope, and never bolt on symptom guards.
5. Constraint comments say `do not remove`, `do not change wording`, or `talk to X before changing`. Leave keeps about things we cannot change. For the rest, pick the cheapest in-scope encoding: a type, a runtime check, a test, or a lint rule. A `reviewer` agent approves it, never the owner (`AGENTS.md` §2.4); a new lint rule also needs its DECISIONS row (`AGENTS.md` §3.4). If approved, encode, then delete the comment. Otherwise delete it, report the constraint open, and sketch the out-of-scope work.
6. Commit the fixes together with every other reviewer's, then run comment-sicko again in the same call as the other re-run review agents when it blocked or the fix commit adds comment lines (`DECISIONS.md` D62); its `Verdict: clean` is recorded by the skills hook as the PR's comment evidence. A second blocked round reworks the approach for every reviewer at once, as `METHOD.md` §2 step 6 and `DECISIONS.md` D50 say, never a separate comment-only loop.
7. Run `bun run check`. Report the deletion count, restored comments, reruns, design sketch, fixes, encodings, unenforced constraints, other open work, and the check result.
