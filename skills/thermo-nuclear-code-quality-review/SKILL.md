---
name: thermo-nuclear-code-quality-review
description: "Strict maintainability review of a branch diff: structural simplification, file sprawl, spaghetti branching, type and layer boundaries. Use as the per-PR review in the task loop, or when asked for a deep or harsh code quality review."
---

# Thermo-nuclear code quality review

Adapted from [cursor/plugins `cursor-team-kit/skills/thermo-nuclear-code-quality-review`](https://github.com/cursor/plugins/blob/2b8ae2ee306f823d54879d3da7f8496b73c31d5d/cursor-team-kit/skills/thermo-nuclear-code-quality-review/SKILL.md) (MIT, `LICENSE` in this folder).

## Run
1. Commit first: `gh pr create` accepts only a clean verdict on the current HEAD with no uncommitted changes. Scope: the diff against the merge base with `staging` (or `main`).
2. Spawn one `task` with `agent: "thermo-nuclear-code-quality-review"`, passing only the base ref and the changed file list. It reads the diff and files itself, through `codebase-memory` first.
3. Fix every blocker it reports, then run `bun run check` and the touched tests. Rerun the review once; a second blocker list goes back to step 3 of the task loop (`METHOD.md` §2).
4. Cosmetic findings go in the PR body, unfixed.

## Rubric (the agent applies it)
Search for the "code judo" move: a restructuring that keeps behaviour and deletes branches, helpers, modes or layers instead of moving them. A cleaner version of the same messy idea fails when a simpler idea is visible.

Blockers, unless the PR body justifies each one in one line:
1. A plausible restructuring deletes complexity the diff keeps.
2. The diff pushes a file past the `eslint/max-lines` limit, or grows a file the lint baseline already lists.
3. New ad-hoc conditionals, one-off flags or nullable modes bolted onto an existing flow or a shared path.
4. Feature logic in a shared path, logic in the wrong layer, or a bespoke helper duplicating a canonical one.
5. A wrapper, identity abstraction or generic mechanism that adds indirection without removing complexity.
6. Casts, `any`, `unknown`, optional parameters or silent fallbacks hiding the real contract where an explicit typed boundary fits.
7. Independent work run in sequence for no reason, or related updates that can leave state half-applied.
8. Copy-pasted logic, condition chains that signal a missing model, and "temporary" branches.

Remedies, preferred in this order: delete the layer; reframe the state model so the conditionals disappear; move the logic to the module that owns the concept; turn special cases into one default flow; extract a pure function or a focused module; replace condition chains with a typed model or a dispatcher; reuse the canonical helper.

## Output
Findings ordered: structural regressions; missed simplifications; branching growth; boundary and type problems; file size; modularity; legibility. Each finding: file and line, the problem in one sentence, the remedy in one sentence. Few high-conviction findings beat many nits. The second-to-last line is exactly `Reviewed: <sha>` (`git rev-parse HEAD` at review time); the last line is exactly `Verdict: blocked` (any blocker) or `Verdict: clean`. Correct behaviour alone never earns `clean`.
