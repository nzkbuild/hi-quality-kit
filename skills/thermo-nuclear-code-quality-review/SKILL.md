---
name: thermo-nuclear-code-quality-review
description: "Strict maintainability review of a branch diff: structural simplification, file sprawl, spaghetti branching, type and layer boundaries. Use as the per-PR review in the task loop, or when asked for a deep or harsh code quality review."
---

# Thermo-nuclear code quality review

Adapted from [cursor/plugins `cursor-team-kit/skills/thermo-nuclear-code-quality-review`](https://github.com/cursor/plugins/blob/2b8ae2ee306f823d54879d3da7f8496b73c31d5d/cursor-team-kit/skills/thermo-nuclear-code-quality-review/SKILL.md) (MIT, `LICENSE` in this folder).

## Run
1. Commit first: `gh pr create` accepts only a clean verdict on the current HEAD with no uncommitted changes. Scope: the diff against the merge base with `staging` (or `main`).
2. Spawn it once on the final committed HEAD (`METHOD.md` §2 step 5), passing the base ref and the changed file list. It reads the diff and files itself, through `codebase-memory` first. A re-review also gets the last reviewed sha, that review's blockers and the repro test names. The reviewer checks each blocker is fixed, applies the Rubric to `git diff <last sha>..HEAD`, and runs a parent-vs-HEAD differential probe on the fix delta: only the named repro test files and edge inputs on both shas (old sha in a `git worktree add --detach` with the main checkout's `node_modules` symlinked only when `package.json` and the lockfile are identical between the shas, else `bun install --frozen-lockfile` inside the worktree), flagging any behaviour the fix changed that no finding asked for. A re-review reads only files in `git diff <last sha>..HEAD` and runs no full suite, lint or doctor.
3. Every blocker the fix addresses first gets a test that reproduces it and fails on the reviewed sha; for a maintainability blocker the test pins behaviour, and for parser, lexer or path logic prefer a property test (fast-check). Repros from earlier rounds stay in the suite and must pass before the re-review spawn. Fix every blocker in one commit, run `bun run check` and the touched tests, then re-run the reviewer that blocked and any reviewer whose area the fix touched. At most 2 rounds; still blocked after the second, start a new branch from the base carrying only the part to keep, or a redesign, and tell the owner in one line (`DECISIONS.md` D104). Blocker 9 needs a repro through a plausible call or input (a missing test counts when the changed behaviour is reachable), else it is a note; blockers 1–8 are pinned by a behaviour test as above.
4. Findings that are not blockers go in the PR body, unfixed.

## Rubric (the agent applies it)
Search for the "code judo" move: a restructuring that keeps behaviour and deletes branches, helpers, modes or layers instead of moving them. A cleaner version of the same messy idea fails when a simpler idea is visible.

Blockers 1–8 block unless the PR body justifies each one in one line; 9 and 10 always block; nothing else blocks:
1. A plausible restructuring deletes complexity the diff keeps.
2. The diff pushes a file past the `eslint/max-lines` limit, or grows a file the lint baseline already lists.
3. New ad-hoc conditionals, one-off flags or nullable modes bolted onto an existing flow or a shared path.
4. Feature logic in a shared path, logic in the wrong layer, or a bespoke helper duplicating a canonical one.
5. A wrapper, identity abstraction or generic mechanism that adds indirection without removing complexity.
6. Casts, `any`, `unknown`, optional parameters or silent fallbacks hiding the real contract where an explicit typed boundary fits.
7. Independent work run in sequence for no reason, or related updates that can leave state half-applied.
8. Copy-pasted logic, condition chains that signal a missing model, and "temporary" branches.
9. Wrong behaviour, a security hole, or a broken or missing test for behaviour the diff changes.
10. A claim in a doc that the code or repo contradicts.

Clarity, wording and naming findings never block, in code or docs, unless blocker 9 or 10 applies; they go in the PR body.

Remedies, preferred in this order: delete the layer; reframe the state model so the conditionals disappear; move the logic to the module that owns the concept; turn special cases into one default flow; extract a pure function or a focused module; replace condition chains with a typed model or a dispatcher; reuse the canonical helper.

## Output
Findings ordered: structural regressions; missed simplifications; branching growth; boundary and type problems; file size; modularity; legibility. Each finding: file and line, the problem in one sentence, the remedy in one sentence. Few high-conviction findings beat many nits. The second-to-last line is exactly `Reviewed: <sha>` (`git rev-parse HEAD` at review time); the last line is exactly `Verdict: blocked` (any blocker) or `Verdict: clean`. Correct behaviour alone never earns `clean`.
