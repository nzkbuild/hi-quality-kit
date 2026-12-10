---
name: thermo-nuclear-code-quality-review
description: "Strict maintainability review of a branch diff: structural simplification, file sprawl, spaghetti branching, type and layer boundaries. Use as the per-PR review in the task loop, or when asked for a deep or harsh code quality review."
---

# Thermo-nuclear code quality review

Adapted from [cursor/plugins `cursor-team-kit/skills/thermo-nuclear-code-quality-review`](https://github.com/cursor/plugins/blob/2b8ae2ee306f823d54879d3da7f8496b73c31d5d/cursor-team-kit/skills/thermo-nuclear-code-quality-review/SKILL.md) (MIT, `LICENSE` in this folder).

## Run
1. Commit first: `gh pr create` accepts only a clean verdict on the current HEAD with no uncommitted changes. Scope: the diff against the merge base with `staging` (or `main`).
2. Spawn it in the same `task` call as every other review agent the diff needs (`METHOD.md` §2 step 6), passing the base ref and the changed file list. It reads the diff and files itself, through `codebase-memory` first. A re-review also gets the last reviewed sha and that review's blockers; it applies the Rubric to `git diff <last sha>..HEAD` and checks each listed blocker is fixed.
3. Wait for every review agent's verdict, fix every blocker from all of them in one commit, then run `bun run check` and the touched tests, and re-review in one call every agent that blocked and every agent whose area the fix touched (the PR gate names the verdicts the fix voided). A second blocked round gets no third patch: rework the approach instead (the simpler design the blockers point to, or a split into smaller changes), then run one fresh full batch of every review agent (`DECISIONS.md` D50, D51, D62).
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
