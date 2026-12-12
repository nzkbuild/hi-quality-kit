---
name: create-verification-skill
description: "Generate a project-local verify-<app> skill that drives the real app the way a user does and captures evidence, so the agent proves its own work. Use when a project has no scripted way to prove UI, CLI or service behaviour, at IPD task 0.3, or when adding the kit to an existing project."
---

# Create a verification skill

Every serious project needs a scripted way to drive the real app and prove behavior: launch it, exercise a feature the way a user would, and capture evidence. This skill generates that as a project-local skill (`.omp/skills/verify-<app>/`) tailored to the repo. You write the generator's output for the next agent, not for a human: it will be read cold, mid-task, by an agent that has never seen the app.

Adapted from [cursor/plugins `pstack/skills/create-verification-skill`](https://github.com/cursor/plugins/tree/c49b37a2c0e7bede60a71ad7322e3f12c337a3da/pstack/skills/create-verification-skill) (MIT, `LICENSE` in this folder). In OMP, drive web and Electron apps with the eval `browser` namespace, CLIs and TUIs with `bash` `pty: true`, long-running servers as `bash` services (`name` + `ready`), and services with plain HTTP.

## 1. Interview the repo, not the user

Answer these from the codebase and only ask the user what you cannot observe:

- **Surface:** what does a user actually touch? A web UI, a CLI/TUI, a desktop app, an API, a mobile app, a library? A repo can have several; pick the primary one and note the rest.
- **Run:** how does the app start locally? Prefer the repo's own documented dev command (package scripts, Makefile, README quickstart). Note ports, env vars, seed data, auth.
- **Drive:** how can an agent interact with it programmatically? Existing harnesses first — Playwright/Cypress specs, expect scripts, PTY helpers, curl-able endpoints, a debug port. Only then pick a generic recipe: browser/CDP for web and Electron, a tmux/PTY harness for CLI/TUI, plain HTTP for services.
- **Observe:** what evidence can be captured? Screenshots, terminal transcripts, response bodies, logs, exit codes, DB state.
- **Isolate:** can two instances run side by side (ports, data dirs, profiles)? If not, say so in the generated skill: refusing to double-drive a shared instance beats corrupting the user's session.

If the checkout doesn't build or start as-is, fix that first (or report it precisely) before generating; a skill written against a broken base teaches wrong steps. When an irrelevant missing asset blocks startup (a static dir the API never serves, a sample config), the generated skill may create it, clearly marked as verification scaffolding, and remove it in cleanup.

## 2. Generate the skill

Write `.omp/skills/verify-<app>/SKILL.md` with YAML frontmatter (`name: verify-<app>` and a `description` that names the app, the surface, and when to reach for it — without frontmatter the skill never registers) and these sections, each grounded in what the interview actually found (no placeholders left):

- **Launch:** the exact command that starts the app for verification, and how to tell it's ready (a log line, a prompt). Launch must reach a usable state from an empty data dir, including any migrations and seed data. Ready means usable, not just that a process answers. A database health check can pass while its init scripts are still running. Include teardown. For a short-lived CLI or TUI there is no server to keep alive: launch means build the binary (or install deps) once, then start each drive in its own isolated PTY or tmux session.
- **Doctor:** one read-only check that answers "is this instance worth driving?" — process up, right version/build, port owned by us, auth valid. Launch the harness browser headless once and fail there, naming the missing system libraries. No root: point `PLAYWRIGHT_BROWSERS_PATH` at a writable dir, run `bunx playwright install chromium`, run `ldd` on the browser binary to list missing `.so` files, `apt-get download` those packages and unpack each with `dpkg -x` into a user dir, then set `LD_LIBRARY_PATH` to that dir. An agent runs this first whenever anything looks off.
- **Drive:** the harness recipe with real selectors/commands from this repo, not examples. Prefer stable handles (ARIA labels, data attributes, prompt strings, route paths) over coordinates and tab order.
- **Evidence:** what to capture for a proof and where it goes. Every verify and e2e run writes its output (screenshots, traces, logs) under `.omp/scratch/<run>/`; only a proof that a `VERIFICATION.md` row or the PR cites is copied into `evidence/` on purpose. The `.omp/evidence/<kind>-<sha>` review verdict files are separate and unchanged. Screenshot paths in generated tests point at scratch, never at committed files. State the proof standards: exercise the real user path, not internal setters or test-only endpoints; capture the action and the resulting state, not just the final screen; verify side effects (files written, rows inserted, messages sent) alongside what's visible; mocks only where a production boundary already isolates the external system. When the safe path is a dry-run or test mode, verify what it actually skips by observing (files, network, git refs) rather than trusting its name: some dry-runs still touch the network or open a browser.
- **Secrets:** mask before any artifact is written, by default in the generated skill and its screenshot helper: emailed sign-in codes and links, one-time codes, two-factor secrets and QR codes, backup codes, tokens, passwords. In Playwright, use `screenshot({ mask: [...] })` for the inputs and elements showing them; pass text output through a masking function.
- **Cleanup:** how to tear down instances the run created. Never kill by process name; kill what you started. Cleanup removes instances and run scratch, never the cited proofs copied into `evidence/`.
- **Helpers:** any script the skill ships is executable and its invocation is shown in the skill body. A helper the reader has to reverse-engineer is not a helper.
- **CI:** add a `journeys` script to `package.json` that runs every scripted drive headless (Playwright specs for web, the CLI or HTTP harness otherwise) against a fresh launch and exits non-zero when any journey fails. The template CI runs `bun run journeys` after the build.

## 3. Seed the feature map

Create `.omp/skills/verify-<app>/features/README.md` plus one file per user-facing feature you can identify (aim for the top 3-5 to start, from routes, commands, menus, AFD flows, or docs). Follow the shape in [`references/feature-map-example/`](references/feature-map-example/), with a README index and one file per feature. Each file answers, from the user's point of view: what the feature is, how to reach it, how to drive it with the harness, and what observable end state proves it works; it names the `journeys` spec that drives it in CI. The four H2s are `Sub-features`, `How to get to it (user POV)`, `Driving it with <harness>`, and `Gotchas`. If the seed data lacks a precondition that a journey needs, the journey reports a failure and the reason goes in that feature's `Gotchas`. Never weaken the journey to make it pass. The map is the repo's maintained verification source; a proof that drives one convenient entry point is incomplete when the map lists others.

## 4. Prove the generated skill before handing it over

Run its own instructions end to end once: launch, doctor, drive ONE mapped feature (one is enough; the map exists so later runs can cover the rest), capture evidence, clean up. After cleanup, confirm each cited proof still exists in `evidence/` — a cleanup that eats the proof fails this step. Fix what fails, and run the generated cleanup after every failed iteration too, so broken attempts don't strand processes and ports. A generated skill that was never executed is a draft, not a deliverable. If you proved it in a stand-in for the real target (a container in place of a fresh VM, a local stack in place of a remote one), list every setup step the stand-in did that the target will not. Those steps stay unverified until a run on the real target covers them.

## 5. Keep it honest

Record the proving run in `docs/VERIFICATION.md` with its evidence path. From then on the map is part of the change sweep: a PR that adds or changes a user-facing feature adds or updates its feature file and drives it before merge (`METHOD.md` §2). A feature file whose journey fails is a defect, not a doc to edit.
