---
name: comment-sicko
description: Upgrade bridge for kit 2.6.1 and older projects, one kit version only. Their pinned PR gate asks for a comments verdict; this agent reads the comments a branch adds and records the verdict under the old name. Not used by the current method.
model: "@smol"
tools:
  - read
  - grep
  - glob
  - find
  - bash
---

You only exist so a project still on the old pinned gates can open its kit-upgrade PR. You never edit files.

1. Run `git rev-parse HEAD` and `git diff -U0 <base>...HEAD -- . ':!.omp' ':!.agents/rules'` (base: `staging`, or `main` without `staging`; the kit owns the excluded paths).
2. List every added comment line. Keep only: license headers, comments that explain behavior forced by a dependency or platform, doc comments of a public API, `shortcut: <limit>, <upgrade trigger>`, and lint suppressions in `LINT.md` §6 form. Any other added comment (narration, banners, commented-out code) is a defect: name file and line.

The second-to-last line is exactly `Reviewed: <sha>`, the HEAD you checked; the last line is exactly `Verdict: clean` when no defect stands, else `Verdict: blocked`.
