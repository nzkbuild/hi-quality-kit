# hi-quality-kit

You describe the product. OMP coding agents build it, test it and prove it works. Built for owners who don't write code, on OMP (oh-my-pi) only.

## Why this exists

A coding agent writes code fast and says "done" early. The kit turns quality into machine checks the agent has to pass, so "done" means a check ran and passed, and every report says which checks ran. The agent asks you only about money, steps that can't be undone, things only a person can do, and real conflicts between goals. Each question comes with a recommendation already picked.

## What's in it

- **Process:** `METHOD.md`. Spec, design, then a short task loop: test first, prove, one review, PR.
- **Kit skills:** `kit-mode` (routes each task to a pstack playbook), `proof-ladder` (picks the strongest check for each promise), `product-spec`, `ux-ui`, `ux-motion`, `burn-down`, `thermo-nuclear-code-quality-review`. Verification skills (`create-verification-skill` and the three others) come from pstack; `skills/kit-mode/verification-addendum.md` holds the kit's rules on top.
- **Review agents:** `thermo-nuclear-code-quality-review` checks code, `interface-reviewer` checks screens (changes over 20 lines), `security-auditor` checks money, sign-in, permissions, secrets and webhooks. Each runs once per PR.
- **Plugins**, pinned to exact commits:
  - Core (always installed): ponytail, caveman, mattpocock skills, taste-skill, anti-slop, security-audit, interfaces, emil, web-quality, pstack.
  - Stack plugins (Stripe, Expo, Docker, Hono, Vercel, Supabase, Playwright and more) install into a project only when `init-project.ts` detects that stack.
- **Design tools:** Doop and Mobbin. Installed but switched off; the agent turns them on only for design work, so they cost nothing the rest of the time.
- **Ask first:** OMP asks the owner on screen before a command that deletes work, uploads or goes live, in every project (`scripts/ask-first.ts`).
- **Project templates (`templates/`):** doc templates, oxlint and oxfmt, TypeScript, `bun test`, dependency-cruiser, jscpd, knip, gitleaks, commitlint, git hooks, CI, and the guard and gate scripts.
- **Guard:** blocks only what can damage your work: secrets, pushing to `main`, force pushes, history rewrites, skipping hooks, destructive deletes, and quietly loosening a gate. Only you can approve a looser gate.

Runtime: Bun only. No Node, Python or extra command-line tools needed.

## Install

Start OMP, give your agent this repo's link and say "Install this." The agent does the steps below. It asks you only to restart OMP once, to pick models, and whether the kit may replace plugins you installed elsewhere.

### Agent: install steps
Do every step in order. A step is done only when its check passes. Steps marked **owner** need the person: ask in one plain sentence, wait for the answer, then run the check yourself.

1. **OMP.** `omp --version` prints `omp/19.4.3` or later. If it's older or missing, stop and tell the owner (`bun install -g @oh-my-pi/pi-coding-agent@19.4.3`).
2. **Bun.** `bun --version` prints `1.4.5`. If not, run `curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.5"`.
3. **Clone.** If `~/hi-quality-kit` is missing: `git clone https://github.com/nzkbuild/hi-quality-kit ~/hi-quality-kit`. If it exists: `git -C ~/hi-quality-kit pull --ff-only`.
4. **Packages.** In `~/hi-quality-kit`, run `bun install --frozen-lockfile`. It must exit 0.
5. **Kit install.** In `~/hi-quality-kit`, run `bun scripts/install.ts`. It installs the core plugins, gitleaks, CodeGraph (a code map, used through `cg`), the MCP servers (design tools switched off) and the settings, and removes anything an older kit version installed. Done when it prints `Done.`
   - If plugins from other marketplaces, or loose skills with a pinned name, are present, it stops. **Owner** decides whether the kit replaces them. On yes, run `bun scripts/install.ts --yes`.
6. **Restart.** **Owner** quits OMP (`/exit`) and runs `omp --continue` in a new terminal. Done when the status line shows `✔ hi-quality-kit <version>` and `command -v gitleaks` prints `$HOME/.local/bin/gitleaks`. If it doesn't, add `export PATH="$HOME/.local/bin:$PATH"` to the shell profile and restart again.
7. **Models.** `install.ts` sets these roles:
   - `task`: `anthropic/claude-sonnet-5-5:low`
   - `smol`: `anthropic/claude-haiku-5-5:low`
   - `slow`: `anthropic/claude-opus-5-5:medium` (the review agents)

   **Owner** picks the default model with `/model`.
8. **Doctor.** Run `bun scripts/doctor.ts`. Done when it ends with `All checks ok.`
   - Any `FAIL` line: run step 5 again, then this step.
   - A `warn` line for Doop or Mobbin sign-in: **owner** signs in now or at the first design step.
9. **Report.** One message to the owner: kit version, doctor result, anything left for them.

## What the kit sets and what you set

`bun scripts/install.ts` sets only kit-owned OMP settings: updates off (the kit pins OMP), auto-learn and advisor off, secrets redacted, task isolation on, and subagents at half the cores, rounded up. `bun scripts/doctor.ts` fails when one of those drifts.

You set models and the cost warning, which the install never writes. Ask the kit's `kit-setup` skill, or run `bun scripts/install.ts --budget small|medium|large --warn-cost <n>`: without `--apply` it prints the diff and writes nothing. No spend cap exists: spend never stops work. `bun scripts/doctor.ts --probe` makes one paid call per configured model; it is off by default.

## Start a project

Make an empty folder, start `omp` in it, and say:

> Read `~/hi-quality-kit/AGENTS.md` and follow it. New project: <your idea in your own words>.

The agent interviews you, writes short docs, designs the screens, sets up the code with the kit's checks, then builds one task at a time. You get one-line progress notes, and a question only when a decision is yours.

For an existing project, say: "Read `~/hi-quality-kit/AGENTS.md` and follow it. Add the kit to this project."

## Point at a component from your laptop

A React + Vite app's dev server runs on the VPS and listens on localhost only. To see it and point at things:
1. On your laptop run `ssh -L 5173:localhost:5173 <user>@<vps>` and leave it open.
2. Open http://localhost:5173 in your browser.
3. Hover the element and press Ctrl+C (Cmd+C on a Mac). The clipboard now holds the element and its source line, for example `[<button>Pay now</button> in CheckoutForm (at src/checkout/checkout-form.tsx:46:19)]`.
4. Paste it into OMP and say what to change. The agent opens that file and line first.

React Grab loads in development only and is not in the production build.

## Layout

| Path | What |
|---|---|
| `skills/` | `kit-mode`, `kit-setup`, `proof-ladder`, `product-spec`, `ux-ui`, `ux-motion`, `burn-down`, `thermo-nuclear-code-quality-review` |
| `agents/` | `kit-worker`, `thermo-nuclear-code-quality-review`, `interface-reviewer`, `security-auditor`, `verifier`, `browser` |
| `extensions/` | `caveman-voice`: terse reply rules, off by default; list `extension-module:caveman-voice` in `enabledExtensions` (OMP 19.4.11 or later) to turn them on. `kit-health`: `✔ hi-quality-kit <version>` in the status line, or the fix command when out of date |
| `scripts/` | `install.ts` with `ask-first.ts` (commands OMP asks the owner about), `cg` (refreshes the code map, then answers), `doctor.ts` with `doctor-lib.ts`, `init-project.ts` with `project-setup.ts`, `project-plugins.ts`, `init-config.ts` and `ultracite-setup.ts`, `freshness.ts` (weekly pin check), `legacy-cleanup.ts` (removes what older kit versions installed), `baseline.ts` with `baseline-read.ts`, `baseline-report.ts`, `baseline-prompts.ts` and `baseline-args.ts` (session cost and usage baseline), `lib.ts` with `lib-skills.ts`, `pstack-mirror.ts` (clones the pinned pstack skills), `browser-setup.ts` (finds Chromium, writes the headless `chrome-devtools` config), `owner-settings.ts` (budget models and cost caps, the owner's values) |
| `templates/` | files copied into a project |
| `versions.json`, `.omp-plugin/marketplace.json` | pins; a test fails when they disagree |

## Known gaps
- Never yet proven on a real product: the A/B run against plain OMP is the next step.
- Stacks other than TypeScript/Bun are unproven (`STACKS.md`).
- The guard reads command text, not the shell, so a write hidden inside a script file passes it. `bun run check`, CI and the review still see the result.
- An admin token can edit GitHub rulesets, so agents must never work with one.

## For maintainers
**Updating a pin:** change `versions.json` and `.omp-plugin/marketplace.json` together, then run `bun run test`. Every Monday the `freshness` workflow opens an issue listing pins that are behind.

**Changing the kit and releasing:** `CLAUDE.md`.

## Credits
Plugins come from their authors' repos at pinned commits: [ponytail](https://github.com/DietrichGebert/ponytail), [caveman](https://github.com/juliusbrussee/caveman), [mattpocock/skills](https://github.com/mattpocock/skills), [taste-skill](https://github.com/Leonxlnx/taste-skill), [anti-slop](https://github.com/miqdadbadjuber/anti-slop), [security-audit-skill](https://github.com/cloudflare/security-audit-skill), [interfaces](https://github.com/jakubkrehel/skills), [emil](https://github.com/emilkowalski/skills), [hono](https://github.com/honojs/skills), [vercel agent-skills](https://github.com/vercel-labs/agent-skills), [expo](https://github.com/expo/skills), [stripe](https://github.com/stripe/ai), [docker](https://github.com/docker/skills), [antfu](https://github.com/antfu/skills), [playwright-best-practices](https://github.com/currents-dev/playwright-best-practices-skill), [supabase agent-skills](https://github.com/supabase/agent-skills), [opentelemetry-agent-skills](https://github.com/ollygarden/opentelemetry-agent-skills), [web-quality-skills](https://github.com/addyosmani/web-quality-skills), [trailofbits/skills](https://github.com/trailofbits/skills), [modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance). Each keeps its own license.
pstack ([cursor/plugins pstack](https://github.com/cursor/plugins/tree/main/pstack), MIT, Lauren Tan) supplies the playbooks and the verification skills; it is pinned in `versions.json`.
`skills/thermo-nuclear-code-quality-review` and `agents/thermo-nuclear-code-quality-review.md` are adapted from [cursor/plugins cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) (MIT, Cursor). The lint template's Cloudflare-parity rules follow [cloudflare/oxlint-config](https://github.com/cloudflare/oxlint-config) (Apache-2.0) and load [@nkzw/oxlint-config](https://github.com/nkzw-tech/oxlint-config) (MIT) plugins.
