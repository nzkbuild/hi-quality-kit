---
name: deslop
description: "Remove AI-generated slop from the branch diff: needless defensive code, casts that dodge types, deep nesting, wrappers and patterns foreign to the file. Use on every PR diff before review, and when code reads as machine-written."
---

# Deslop

Adapted from [cursor/plugins `cursor-team-kit/skills/deslop`](https://github.com/cursor/plugins/blob/2b8ae2ee306f823d54879d3da7f8496b73c31d5d/cursor-team-kit/skills/deslop/SKILL.md) (MIT, `LICENSE` in this folder).

Scope: the diff against the merge base with `staging` (or `main` when there is no `staging`), working tree included. Comments are `no-comments`' job; skip them here.

Remove, in the diff only:
- `try`/`catch`, null checks, fallbacks and retries on trusted internal paths. Keep them at trust boundaries (input, network, files, env, third-party calls).
- Casts and `as` assertions that only silence a type error; fix the type or parse at the boundary.
- Nesting deeper than two levels where an early return flattens it.
- Wrappers, helpers and options with one caller that add no behaviour; inline them.
- Logging, `console` calls and debug leftovers the task did not ask for.
- Names, error handling, imports or file layout that differ from the surrounding file; match the file.
- Code paths for states that cannot occur.

Rules:
- Behaviour stays the same, except for a bug you fix and name.
- Smallest edits that remove the slop; no rewrite of untouched code.
- Run `bun run check` and the tests of every touched file after the last edit.
- Commit the result. Report in at most three sentences: what was removed, the checks run and their results. End the report with the line `Deslop: <sha>` naming that commit; the skills hook remembers the pass for that commit, so a review of it in a later session skips the deslop hold.
