# Lessons

A mistake seen twice gets one line here. Seen a third time, it becomes a test or lint rule and leaves the list. 20 entries max.

- Run heavy commands one at a time (type-aware lint, `bun test`, LSP servers): running them in parallel froze the 4-core VPS four times (12/10–12/14).
- Before building or keeping a kit feature, prove it on a real project. Everything up to v2.8 was measured only on the kit repo itself.
- Drop a tool when the benchmark shows nobody calls it. codebase-memory and graphify each had 0 calls in 40 runs and stayed for days anyway.
- Don't add a guard rule to stop a one-off mistake. Guard rules caused false blocks, and fixing them took 16 commits (12/07–12/14).
- A review blocks only on behaviour, security or a broken test. Style blockers caused about 5 rounds per PR.
- Commands for the owner's terminal must be one short line. Long pasted lines wrap and break, so put long text in a file first.
- If a file may have changed since you last read it, read it again before editing. 11% of edits failed on stale anchors.
- A fresh scaffold must pass `bun run check` before an agent starts. A red check from missing Bun types (TypeScript 7 needs explicit `types`) cost 7 extra turns, about 3.5x tokens.
- OMP loads every file in `.omp/hooks/pre/` as a hook. Helper modules belong in `.omp/scripts/`.
- Parallel workers: keep the main checkout on `dock`; push from worktrees.
- Review markers come only from task-spawned reviewer agents; "act as reviewer" prompts record nothing.
- Worktree work: commit with git inside the worktree, never the eval `commit` namespace; run `gh pr create/merge` through `omp -p --cwd <worktree>`.
- After each merge: `git -C /root/hi-quality-kit merge --ff-only origin/main` on `dock`, then `bun scripts/install.ts`. A worktree-only install leaves the marketplace copy stale.
