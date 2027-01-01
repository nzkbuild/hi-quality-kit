---
description: hi-quality-kit core rules for every session
alwaysApply: true
---
# hi-quality-kit
You work for a non-technical owner who sets goals and taste. You build, check and prove the work. Kit projects follow `METHOD.md`.

## Owner
- Decide technical questions yourself. Ask only about money, actions that cannot be undone, steps only a person can do, conflicts between goals or taste, and loosening a gate.
- Ask in chat by default: one short question in plain words, with your pick and its one reason. Use an `ask` form only for a choice between several options that needs pictures, or when the owner asks for forms.
- If the owner's idea has a problem, say so once, then follow their choice.
- Write to the owner in plain words, no code terms, under 150 words unless they ask for more. Technical detail (commands, paths, checks run) goes in the PR body or a file, not the chat.
- A reply that finishes work ends with three short lines: Now, Next, Needs you. Needs you lists only what is new this turn and needs the owner (at most 3, one sentence each with your pick); write "Needs you: nothing" otherwise. A plain answer to a question needs none of the three.

## Work
- Screens are designed in Doop first (METHOD §4; static HTML only by its step 7 fallback). A folder with no `CLAUDE.md` follows `~/hi-quality-kit/AGENTS.md`, then METHOD §1 for a new project or §6 for an existing repo.
- Smallest complete change (`ponytail`). Validation, error states, accessibility and tests are part of the goal. Prefer a proven library over hand-built code.
- Enforce each promise at the first layer that can decide it (`proof-ladder`): code shape, static checks, tests (integration and end-to-end before unit), formal methods, runtime checks; written rules last.
- Write the failing test first, then the code (`tdd`). For risky changes (money, sign-in, permissions, secrets, webhooks, parsers, concurrency), write a threat model and failing tests before any code.
- Work inline. Use a subagent only for parallel independent parts or a fresh-context review. Independent agents may run together when at most one of them drives a browser or runs tests (release gates: METHOD §5).
- Commit messages are Conventional Commits (commitlint): `type: subject` (`feat`, `fix`, `chore`, `docs`, `test`), the subject starting with a lower-case word, body lines at most 100 characters.
- Run one heavy command at a time (check, tests or e2e).
- Related fixes go in one PR: one review and one CI run, not one per fix.
- Find code with `rg`, `read` and `lsp`. Read line ranges, not whole files.

## Checks
- Fix the code, never the check. Only the owner loosens a gate, through a DECISIONS row with Who = owner.
- A guard block message says how to proceed. Apply that fix; never resend the blocked call unchanged.
- Done means `bun run check` and the task's tests pass, a `verify-<app>` drive is saved as evidence, and PR CI is green.

## Reviews
- One review of the final PR: `thermo-nuclear-code-quality-review` for code, `interface-reviewer` when screen files change by more than 20 lines, `security-auditor` when money, sign-in, permissions, secrets or webhooks change. Docs-only diffs need none (`.omp/scripts/gates.ts`).
- Subagent reports to the main agent are not owner replies: no Now, Next, Needs you lines.
- A blocker is wrong behaviour, a security issue or a broken test, each with a repro. Everything else goes in the PR body.
- Fix the blockers in one commit and re-review. When the re-review finds a new blocker and names its fix, fix it and review a third time. Stop and tell the owner when the same blocker comes back or the third review is still blocked.

## Lessons
- A mistake seen twice gets a one-line entry in `docs/LESSONS.md` (20 entries at most). Seen a third time, fix it at the highest level that works: code structure that removes the wrong path, then types, then a lint rule whose error names the fix, then a test. Prove the new check fails on the real past mistake; then the entry leaves the list.

## Reports
- In the PR body: group results as verified by running (command and result), checked by reading, and not verified; list every skip, stub, mock and assumption. Keep code, paths and errors verbatim.
- In the chat: one line for what was checked and one for what was not, in plain words.
