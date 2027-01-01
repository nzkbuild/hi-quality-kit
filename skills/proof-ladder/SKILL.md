---
name: proof-ladder
description: "Picks how a promise is enforced and proven: code shape, static analysis, tests, formal methods, runtime checks, feedback loop, and written rules last. Use when planning or building a feature or bug fix, choosing a test type, doing a repo-wide change, removing legacy code, working on money, permissions, retries or concurrency, or deciding where a repeated mistake gets fixed."
---

# Proof ladder

Name the promise in one line ("an order is charged at most once"). Start at layer 1 and stop at the first layer that can decide it. Add a later layer only for what the earlier one cannot see.

| Change | Layers |
|---|---|
| Words, looks, a simple fix | 1 and 2, plus the test that covers it |
| New behaviour | 1, 2, and an integration or end-to-end test from 3 |
| Money, sign-in, permissions, secrets, webhooks, parsers, concurrency, deleting data | 1, 2, a matching generated test and the mutation check from 3, and 5; 4 when its trigger fits |

## 1. Code shape: the right thing is the easy thing
- Make the wrong state impossible to write. One union per state machine (`{ kind: "pending" } | { kind: "paid"; receipt: string }`), never a set of booleans and optional fields.
- Parse once at the edge, then pass the parsed type. Ids, money and emails that must not mix are branded: `const userIdSchema = z.string().min(1).brand<"UserId">()` with `type UserId = z.infer<typeof userIdSchema>` (two names; lint refuses one shared name). Only the schema creates one; never cast to it.
- Deep modules: a small `index.ts` that hides a lot. A caller that must know an order of calls or an internal detail means the module is wrong.
- Repo-wide change: a codemod with `ast_edit` (syntax tree), never find-and-replace with `sd` or `sed`. Use `lsp` rename for one symbol. Read the staged proposal before `resolve`.
- Finish the migration in the same PR: move every caller, then delete the old API. Agents copy whatever is left. Old violations go through `burn-down`.

## 2. Static analysis
`bun run check` already runs types, lint, format, import boundaries, dead code and copy-paste. Extend it, do not repeat it in prose:
- A banned import or module edge goes in `.dependency-cruiser.project.mjs`.
- A banned call or pattern goes in `oxlint.project.json`, with a message that names the fix and a fixture that fails. A rule with a message has options, so the gate ratchet needs an owner DECISIONS row: ask first.

## 3. Tests
Default to integration and end-to-end tests through the module's front door or the real user path, with a real database. Write a unit test only for dense logic (parsing, pricing, dates).

| The promise | Test |
|---|---|
| A user can finish this flow | End-to-end journey (`verify-<app>`) |
| Modules, API and database work together | Integration test, no mocks inside our own code |
| Exact output matters (email, invoice, export) | `toMatchInlineSnapshot`, at most 50 lines; read the diff before updating it |
| It holds for every input; a parser never crashes | `property` (property test, fuzzing) |
| It holds after any series of actions | `commands` with `modelRun`, against a small model |
| It holds when calls overlap or finish in any order | `scheduler` with `asyncProperty`, which controls the order of async work |
| The new version matches the old one | Differential: a `property` calls both and compares; delete it with the old code |
| We and another service agree on the format | Contract: one zod schema used by both sides, plus a recorded real response with secrets masked |

`property`, `commands`, `modelRun`, `scheduler` and `asyncProperty` come from `fast-check`. Add it, pinned, when the first such test is written. What lint accepts in a project: named imports (`import { assert as checkAll, nat, property } from "fast-check"`, never `fc.` or `* as fc`), `waitIdle()` on the scheduler (`waitAll()` is deprecated), and a model that changes through its methods (`model.items.push(x)`), not by assigning to its fields. Keep a fixed `seed`; a failing case becomes a plain regression test.

**Mutation check.** It plants small bugs and lists the ones no test noticed. Commit first, then run it on the changed lines only, as the one heavy command:
```sh
TESTS="src/modules/pay/pay.test.ts" bun x @stryker-mutator/core@10.3.0 run ~/hi-quality-kit/skills/proof-ladder/stryker.config.json --mutate src/modules/pay/index.ts:20-57
```
This command is its pin; it needs no TRD §3 row. It exits 0 even with survivors, so read the list. Each `[Survived]` gets a test, or one line in the PR body saying why it cannot change behaviour. Do not chase a score.

## 4. Formal methods: when examples cannot cover it
| Trigger | Tool |
|---|---|
| Events can arrive in a bad order across processes or devices (retries, webhooks, sync) | TLA+, through `create-formal-verification-skill` |
| A rule over numbers must hold for every amount, and property tests are not enough | Z3 (`z3-solver`, 40 MB, dev only), with a DECISIONS row |
| It must hold at every size | Lean 4 proof; rare, with a DECISIONS row |

These prove a model, not the code. Replay each counterexample as a failing test on the real code.

## 5. Runtime
- The database holds the last line: `NOT NULL`, `UNIQUE`, `CHECK` and foreign keys for every promise about stored data, and a unique idempotency key for every outside write.
- Assert the promise where money, permissions or stored state change (`node:assert/strict`, server side). A broken promise stops the action and is logged; it never continues with a default.
- Pass in the clock, randomness and network, so a run can be replayed from its seed.
- Log one structured event per state change, with a request id and no personal data. Alerts come from TRD §5c.
- A risky release goes behind a flag that is off by default, with a removal task in the IPD. Canary only when there is enough traffic to compare; before that, the live `verify-<app>` drive and `rollback` do the job.

## 6. Feedback loop
- While editing: `bun test --changed`. On a clean tree it runs nothing and passes, so it is never the final proof. At the end: the checks of the job's type (`rules/hqk-core.md` "Jobs"). CI runs everything.
- Test order bug suspected: `bun test --randomize`, then replay with the printed `--seed`. Flaky: `--rerun-each=20`, then fix the cause, never add a retry.
- Same result everywhere: exact pins, `bun install --frozen-lockfile`, tests that own their data.

## 7. Agent judgment
Write a rule, skill or review question only when no layer above can decide it. When a check starts to cover a written rule, delete the rule.

## Report
In the PR body, one line per promise: the promise, its layer, and the check that failed before the change and passes now.
