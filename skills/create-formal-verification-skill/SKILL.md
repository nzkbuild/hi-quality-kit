---
name: create-formal-verification-skill
description: "Generate a project-local skill that formally verifies the code where a bug costs the most and tests reach the least (concurrency, retries, state machines, money, permissions, parsers), with whichever verification tool fits. Use when tests cannot cover every order or input of a promise the code makes."
---

# Create a formal verification skill

Adapted from [cursor/plugins `pstack/skills/create-formal-verification-skill`](https://github.com/cursor/plugins/tree/34b1b7c96f09f81a21a6c78f65b7833f7dcb5b24/pstack/skills/create-formal-verification-skill) (MIT, `LICENSE` in this folder).

A test checks the cases that someone thought to write. Formal verification checks every case in a stated scope: every order of steps in a model, every input up to a bound, or every input. This skill finds the part of the repo where that matters most, verifies one property of it, and leaves a project-local skill that lets the next agent check a change against that property. Write that skill for an agent who reads it cold, mid-change, and has never seen your work. The user must be able to trust the result and act on it without learning the verification language.

## Choose the target from the code

Answer from the codebase, and ask the user only what you cannot observe. If the user named an area or a bug, start there.

A good target is a promise the code makes, where a break harms users and tests rarely reach the case that breaks it. Choose the strongest such target in the repo, not the one that is easiest to verify.

## Let the question choose the tool

Pick the tool by the question, at the lowest cost. Bad order of events: a model checker over a small model of the design; TLA+ in any language. The code itself for every input (memory safety, overflow, a data-structure invariant): a verifier that runs on the code. No verifier for this language: say so, and test the real code with generated inputs, never a hand model of the function. A property that holds at every size, where a bound is not enough: a proof. Pick a tool the repo's developers install and run, and tell the user why.

## What makes it good

- **True to the code.** Every part of the model or proof points to code that a reviewer can open. What the verification treats as one indivisible step is one indivisible step in the code. Names come from this repo.
- **Able to fail.** A check that you have never seen fail proves nothing. Show each property failing on a broken variant of the code it guards, such as a removed check or a reordered step.
- **Findings stay findings.** When the current code breaks the property, report it with the counterexample in the code's terms. Do not weaken the property or the model until it passes, and do not change product code unless the user asks.
- **Honest about scope.** Say what is verified, under which bounds and assumptions, and what is left out. A pass covers the model or the bound, not the whole system.
- **Readable without the tool.** State the property and the harm in one plain sentence each. Tell a counterexample as a short sequence of steps in the code's words.
- **Cheap to rerun.** One command, a reproducible tool version, and a run short enough that the next agent will use it on every relevant change.
- **Kept in step with the code.** Record which files and functions each check covers, and the commit at which you last confirmed that the verification describes them. When the covered code changes after that commit, the next agent can see that the verification needs another look.

## Generate the verify skill

Write a project-local skill (`.omp/skills/verify-<area>/SKILL.md`) with frontmatter that names the area and says when to use it. Without frontmatter, the skill never registers. From the skill alone, the next agent must be able to tell whether a change touches the verified code, run the check, tell a real bug from a modeling error, and update the verification when a change is intended. Put the coverage record and the sync commit in the skill, and tell the next agent to move the sync commit forward only after it confirms that the verification describes the code at the new commit. Use this repo's real commands, paths, and nouns, and leave no placeholders. Pin the tool's version like every other tool (TRD §3, a DECISIONS row), and make its one command a step the agent runs when a change touches the covered files.

Tell the next agent to report every counterexample as the shortest sequence of steps in the code's words, and, when a model passes, to say which states and transitions it covered.

## TLA+ recipe

Proven on 2026-12-15: TLC from `tla2tools.jar` v1.8.0 on a Temurin 21 JRE checked a 6-state retry model in about 3 s and 95 MB.

- **Tools.** A Java runtime (21 is the proven one) and `tla2tools.jar` from the `tlaplus/tlaplus` GitHub releases, pinned by version and SHA-256 in TRD §3. One script downloads both into a gitignored `.tools/` folder and checks the hash, so CI and the next agent run the same jar.
- **Files.** `spec/<area>/<Area>.tla` and `<Area>.cfg`.
- **Actions in the user's words.** Write `Next` as named actions (`YouPressPay \/ ServerCharges \/ RequestTimesOutAndRetries`), so a counterexample reads as steps. A valid end state needs a no-op action (`Done == phase = "paid" /\ UNCHANGED vars`), or TLC reports a deadlock.
- **Run.** `java -Xmx512m -XX:+UseParallelGC -cp .tools/tla2tools.jar tlc2.TLC -workers 1 -cleanup -config spec/<area>/<Area>.cfg spec/<area>/<Area>.tla`. Exit 0 and `No error has been found` is a pass. `Error: Invariant <Name> is violated.` with a trace is a finding. Any other `Error:` (`Successor state is not completely specified`, a parse error) is a modeling error: fix the model. One worker keeps it a light command.
- **Parenthesize `IF … THEN … ELSE …` inside a conjunction.** An unparenthesized `ELSE` swallows the conjuncts after it, so the model no longer says what it reads as.
- **Owner chart.** Add `-dump dot,actionlabels <scratch>/states` and redraw that graph as a Mermaid `stateDiagram-v2`, states and arrows named as the user sees them ("Paying", "you press pay"), with the states on a counterexample marked. The owner checks the chart is the flow they meant: a passing check cannot catch a model that misread the intent.
- **Replay.** Turn each counterexample into a failing test against the real code, one step per action. If the test cannot reproduce it, the model is wrong until proven otherwise.

## Prove it before you hand off

Follow the generated skill once, as the next agent would, on a scratch change that breaks the property in the real code. It must catch the break. Then drop the scratch change and confirm that the check is back where it started: passing, or failing only on the findings you will report. A verify skill that was never run is a draft. If the skill misses the break or a step does not run, fix the skill or the verification, not the scratch change.

## Hand off

Tell the owner, in one plain line, what promise is now proven and what is not. Record the run in `docs/VERIFICATION.md`: what you verified, which tool and why, the bounds, what the check found in the code's words, how to run it, and what it does not cover. Suggest a second target only if you found a close one. When covered code changed without a recheck, `maintain-formal-verification-skill` brings the model back in line.
