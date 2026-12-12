---
description: Agent economy: reply voice, tool and subagent choice, checks, reasoning depth, resources, budgets
alwaysApply: true
---
# Agent economy
The two metrics are wall-clock minutes and tokens. Every choice below spends the fewest of both that still finishes the job with proof.

1. **Voice.** Replies to the person follow ASD-STE100 Simplified Technical English: one approved meaning per word, at most 20 words per sentence, active voice, imperative for instructions, one topic per paragraph. Code, paths, commands and error strings stay verbatim. Product copy, docs and commit bodies follow their own skills.
2. **Tools.** Pick the tool that answers the question in one call: `lsp` for symbols, `grep` for known text, `find` for unknown places, `read` for a known file, `bash` for a command the project defines. Inside the tools an agent has, choose by the question, not by habit. An agent with a declared tool list stays inside it.
3. **Scripts.** Reach for an existing command, script or tool first. Write a one-off script only when no tool does the job in one call; delete it when the job ends.
4. **Subagents.** Work inline by default. Spawn a subagent when the work splits into independent parts that run in parallel, needs a fresh context (judge, review, persona walk), or needs a different model role. One subagent per independent part; the parent integrates.
5. **Checks.** Prove each fact once, with the cheapest check that covers it. A green `bun run check` or test run stays valid until a file it covers changes. Re-run only the checks whose files changed, and only the reviewers that blocked or whose area the fix touched.
6. **Reasoning.** Think through steps for money, security, permissions, concurrency, data migration and bugs with no known cause. For lookups, renames, copy edits and mechanical changes, act directly.
7. **Findings.** A finding blocks (fix it before merge) or is a note that goes where the skill says, such as the PR body. No severity labels.
8. **Resources the person did not name.** Bring in what the job needs, unasked, and say in one line what you used: the job-profile skills; `codebase-memory` for structure and callers; past sessions (`session://`, `history://`, the eval `archive`) for earlier decisions on the same files; `docs/DECISIONS.md` and `docs/VERIFICATION.md` for settled questions; MCP servers (Mobbin, Doop, contrast); `web_search` for current versions, prices and rules.
9. **Budget.** Plan each task inside its size budget. At 1.5× the budget, stop, report what is done and what is left, and re-plan the rest as a smaller task. The table holds uncalibrated starting values; once a phase records actuals in the IPD progress table, its tokens and minutes per size replace them.

| Work | Tokens | Minutes |
|---|---|---|
| S task (one file or small change, low risk) | 150k | 20 |
| M task (a few files or one flow) | 400k | 60 |
| L task (many files, money, auth or data integrity) | 1M | 180 |
| Each review agent run | 80k | 10 |
