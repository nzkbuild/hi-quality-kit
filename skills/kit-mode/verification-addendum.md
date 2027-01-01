# Verification addendum (kit)

Read after `create-verification-skill`, `maintain-verification-skill`, `create-formal-verification-skill` or `maintain-formal-verification-skill` from pstack. These are the kit's rules on top of them.

## Paths and evidence

- Verify skills live at `.omp/skills/verify-<app>/` (or `verify-<area>/` for formal checks).
- Every drive writes its output to `.omp/scratch/<run>/`. Only a proof that a `docs/VERIFICATION.md` row or a PR cites is copied to `evidence/`.
- `.omp/evidence/<kind>-<sha>` review verdicts are separate and unchanged.
- The feature map is part of the change sweep (`METHOD.md` §2): a PR that changes a user-facing feature updates its feature file and drives it before merge.
- Journeys: add a `journeys` script to `package.json` that runs every scripted drive headless and exits non-zero on failure. CI runs `bun run journeys` after the build.
- Playwright: set `fullyParallel: true` in `playwright.config.ts`, so tests inside one file share the workers. A test that loops over many screen sizes or routes is one test per size or route, never one long loop.
- Record each proving run in `docs/VERIFICATION.md` with its evidence path.

## Proof standards

- Drive the real user path. No internal setters or test-only endpoints.
- Capture the action and the resulting state, not only the final screen.
- Check side effects (files, rows, sent messages) with what is visible.
- Mock only at a production boundary that already isolates the external system.
- Mask sign-in codes, links, 2FA secrets, backup codes, tokens and passwords before any artifact is written.

## Tools pinned

- Pin every verification tool by exact version and hash in TRD §3, with a DECISIONS row. The `proof-ladder` mutation command carries its own pin and needs neither.

## TLA+ recipe (D123)

- Proven 2026-12-15: TLC from `tla2tools.jar` v1.8.0 on Temurin 21 checked a 6-state retry model in about 3 s and 95 MB.
- One script downloads the jar and the JRE into the gitignored `.tools/` folder and checks the SHA-256.
- Files: `spec/<area>/<Area>.tla` and `<Area>.cfg`.
- Name each `Next` action in the user's words, so a counterexample reads as steps. Add a no-op `Done` action for valid end states.
- Run: `java -Xmx512m -XX:+UseParallelGC -cp .tools/tla2tools.jar tlc2.TLC -workers 1 -cleanup -config spec/<area>/<Area>.cfg spec/<area>/<Area>.tla`.
- Exit 0 with `No error has been found` is a pass. `Error: Invariant <Name> is violated.` is a finding. Any other `Error:` is a modeling error.
- Parenthesize `IF … THEN … ELSE …` inside a conjunction.
- Draw the owner chart from `-dump dot,actionlabels`, as a Mermaid `stateDiagram-v2`, in the user's words.
- Replay each counterexample as a failing test against the real code.

## Subagents and workers

- Read-only source passes go to `scout`, one at a time.
- Keep a heavy check (TLC, e2e, journeys) to one command at a time, under `flock`.
