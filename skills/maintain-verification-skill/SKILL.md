---
name: maintain-verification-skill
description: "Keep a project's verify-<app> skill and its feature map true to the app: read every feature from source, drive every feature live, ship at most one PR of proven corrections. Use at every phase exit, after a phase changed routes, commands or screens, or when asked to audit the verify skill."
---

# Maintain a verification skill

A feature map rots the moment the app changes. This is the upkeep loop for the `verify-<app>` skill that `create-verification-skill` generated. The unit of rigor is the feature: cover every feature file from source and drive every feature live.

Adapted from [cursor/plugins `pstack/skills/maintain-verification-skill`](https://github.com/cursor/plugins/tree/0a7e681e52d45436846fd182ca728e7d5b5f7435/pstack/skills/maintain-verification-skill) (MIT, `LICENSE` in this folder).

## Outcomes

Pick one and say which:

- **clean**: every feature got source and live coverage; nothing to fix. No branch, no PR.
- **changed**: one PR into `staging` ships proven fixes to the map, the doc or the harness.
- **blocked**: coverage could not finish, or a proven fix could not ship safely. Say exactly what blocked it.

## Edit scope

Edit only `.omp/skills/verify-<app>/` (its `SKILL.md`, `features/` and the harness scripts it owns). Never edit product code in this run. When the map describes behaviour the app no longer has, decide which it is: doc drift (fix the map) or a product regression (report it to the owner, never hide it in the docs).

## Pass

0. **Find the target.** The project-local skill under `.omp/skills/verify-*/` with Launch, Doctor and Drive sections and a `features/` map. Several: ask the owner which. None: stop and run `create-verification-skill` instead.
1. **Index hygiene.** Read `features/README.md` and list its sibling files. Fix missing, extra, duplicate or dead entries.
2. **Source pass.** For each feature file, explain from source how the user-facing feature works, flag likely drift with `path:line` citations, and write one live recipe. Hand a large map to read-only `scout` subagents, one at a time (`rules/hqk-core.md` "Work"). They never drive the app or edit files. Return shape: feature summary / source entry points / likely drift or none / one recipe.
3. **Reconcile.** Every feature file has a summary. Merge recipes into as few app states as practical. Spot-check cited drift; don't re-prove clean claims. Check recent commits for user-facing surfaces missing from the map; call one missing only with a concrete source path.
4. **Live pass.** Required even when the source looks clean. You do all the driving, with the skill's own launch model: one long-lived instance driven in turn for servers and UIs, or a fresh isolated PTY per drive for short-lived CLIs. Drive every feature at least once and hold three rules the whole pass:
   - Never drive an instance you have not health-checked since it last surprised you. Run Doctor before the first drive, on each fresh session, and after any failed drive. When Doctor can't see the failure (a stuck UI on a healthy process), reset to a known state or relaunch.
   - Evidence captured so far survives every cleanup: check it at its path under `.omp/scratch/<run>/` or `evidence/`, don't assume it.
   - Nothing a drive started outlives that drive. Clean up after every failed attempt; on a shared instance, clean the residue, not the instance.

   A Doctor failure caused by drift in the skill is drift: fix it within edit scope and retry once before calling the pass `blocked`. A feature you can't reach is `verified-unreachable` only with the concrete prerequisite (sign-in, entitlement, OS, outside state) and the route you tried; a prerequisite the map leaves out is drift. Re-drive every harness fix live before it ships. Tear down after the last drive, so nothing outlives the run except evidence.
5. **Triage.** A wrong or missing description of what the user sees: doc drift, fix it. Working behaviour the harness can't drive: harness gap, fix it (scripts executable, how to run them written in the skill). App behaviour that is actually broken: product gap, record it for the owner, keep it out of this PR.
6. **Ship or stop.** For **changed**: one PR of proven corrections; re-read every changed file first. For **clean** or **blocked**: no PR; report the outcome and the coverage honestly.

Keep short run notes (features covered, unreachable prerequisites, confirmed drift, outcome) under `.omp/scratch/<run>/`; don't commit them.

**Reply:** the outcome, features covered live and from source, each drift fixed, each product gap found, and each `verified-unreachable` feature with its prerequisite.
