---
name: burn-down
description: "Clear old lint, type, import-edge and copy-paste violations recorded in .omp/baseline.json, .omp/depcruise-known.json and .omp/jscpd-baseline.json, one rule at a time, without changing behaviour. Use at every phase exit, when a task touches a listed file, or when asked to clean up existing code."
---

# Burn down the baseline

`.omp/baseline.json` holds the lint and type violations the code had when the kit was added (`{ file: { rule: count } }`); `.omp/depcruise-known.json` holds the import edges that broke a dependency-cruiser rule; `.omp/jscpd-baseline.json` holds the code clones. `bun run check` fails on anything new and lowers the lint counts when code gets cleaner. This skill clears the old ones.

1. Rank: `jq -r 'to_entries[] | .key as $f | .value | to_entries[] | "\(.value) \(.key) \($f)"' .omp/baseline.json | sort -rn | head -40`, and `jq -r '.[].rule.name' .omp/depcruise-known.json | sort | uniq -c`. Pick one rule. Order: import-edge rules, type errors (`typescript(TS…)`), correctness and suspicious, then pedantic and style; within a tier, the rule with the most hits.
2. List the rule's hits: `bun x oxlint --type-aware --type-check -f unix | grep -F '/<rule>]'` (rule as in the baseline, e.g. `eslint(no-var)`; type errors are `typescript(TS2322)`). Read the rule's docs page once.
3. Fix the cause in each hit, not the symptom: no suppression (the guard refuses most), no `any`, no `!`, never edit `.omp/baseline.json` by hand. Behaviour must not change: run the tests that cover each touched file, and write one first (`tdd`) where none covers code you change in money, auth, permissions or data.
4. Review the touched files for old comments and delete them: old comments are the other legacy pattern.
5. Run `bun run check`; it shrinks the lint baseline. Import edges: after fixing, run `bun .omp/scripts/depcruise.ts --baseline` to drop them. Clones: merge each into one shared function, then run the `jscpd … --update-baseline` command from the `check` script; gate-ratchet fails any fingerprint it adds. Commit per rule: `refactor: clear <rule> (<before> → <after>)`, the baseline files included.
6. Stop at the phase's budget (default: three rules or 20% of the baseline, whichever is smaller). Report the before and after totals and what is left by rule.
