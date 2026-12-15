---
name: maintain-formal-verification-skill
description: "Bring a project's formal verification (a TLA+ model, a property harness, a proof) back in line with the code after the code changed without a recheck: read the commits that touched verified code, update the model to describe the code as it is now, rerun, and say whether each failure is drift in the model or a bug in the code. Use at every phase exit, after merges or refactors that touched verified code, or when asked whether a model is still true to the code."
---

# Maintain a formal verification skill

Adapted from [cursor/plugins `pstack/skills/maintain-formal-verification-skill`](https://github.com/cursor/plugins/tree/f15e96d3151566e00c8b23b9d1fc5b0a449015a3/pstack/skills/maintain-formal-verification-skill) (MIT, `LICENSE` in this folder).

A formal check proves a property of what it describes. When the code changes and the model does not, the check keeps passing on code that no longer exists. That pass is the dangerous case, because it looks like a proof. This is the upkeep loop for the `verify-<area>` skills that `create-formal-verification-skill` generated. Those skills handle a change an agent makes while using them; this skill handles the changes that skipped them: merges, edits made without the skill, and drift across many commits.

## Outcomes

Give each check one outcome, and say which:

- **in sync**: no change since the sync commit alters what the check describes, and the check passes.
- **updated**: the code changed, the model now describes the new code, and the check passes.
- **bug**: the model describes the current code, and the code breaks the property. This is a finding about the code, not drift.
- **blocked**: the check could not be brought back in line or could not run. Say exactly why.

A check can be both updated and bug.

## Edit scope

Edit only the verification: models, configs, harnesses, property files and the `verify-<area>` skill. Never edit product code here; a bug goes through the task loop (`METHOD.md` §2) as a failing test first. Never weaken a property or a model to make it pass.

## Pass

1. **Find the checks.** Every `.omp/skills/verify-*` skill that runs a model checker, prover or property harness against named code. For each: the property, the covered code, bounds and assumptions, the command, and the sync commit. No such skill: stop and point at `create-formal-verification-skill`. No sync commit recorded: use the last commit that changed the verification files, and say so.
2. **Run it as it is.** Run each check once before changing anything and record the result. A pass says only that the old description still holds. Do not judge a failure until step 5.
3. **Read every change to covered code.** Diff the covered files from the sync commit to `HEAD` and read each commit message. Follow code that moved (renamed, split, moved file) and new code that writes the state a check guards. Classify each change:
   - **No effect:** nothing the model describes changed. Check this against the model, not the commit message.
   - **Model out of date:** a step that was one indivisible action is now two, a branch was added or removed, a check moved, a new path reaches the guarded state, or a value range changed.
   - **Promise changed on purpose:** evidence in the change (tests, PRD, a DECISIONS row, the commit message) says the new behaviour is intended. The property changes; cite the evidence.
   - **Promise may be broken:** the code changed and nothing says the promise did. A failure that follows is a bug candidate.
4. **Update from the code, not from the result.** Each changed part of the model again points to code a reviewer can open; one indivisible step in the code stays one step in the model. Write the update before rerunning. Change a property only for a promise that changed on purpose: record old wording, new wording and the evidence. Keep the bounds; a smaller bound is reported.
5. **Rerun and judge.**
   - **Pass:** break the new code the way the property guards against (remove a new check, reorder a new step) and confirm the check catches it. Then drop the break.
   - **Fail:** replay the counterexample against the real code, step by step. A step that cannot happen in the code means the model is wrong: fix it and say what was wrong. Every step possible means a bug: name the commit that introduced it, tell the counterexample as steps in the code's words, state the harm in one sentence, and attach a cheap reproducing test as evidence without committing it to product code.
6. **Update the verify skill.** Covered code, commands, bounds, assumptions, and the sync commit, set to the commit you checked. Never move the sync commit of a blocked check. Then follow the verify skill once as the next agent would.

## Report

Record the run in `docs/VERIFICATION.md`. Tell the owner in one plain line per check: its outcome, and any bug as the harm in their words. In the PR body, per check: the commits read, what changed in the model and why, the rerun result and the break used to show it can still fail, each bug with its counterexample and introducing commit, and what the model still does not cover. Say which failures were drift and which were bugs; a check that passed before the update and fails after means the old pass was on a stale description. Verification updates ship in their own commit, apart from any product fix.
