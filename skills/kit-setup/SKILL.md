---
name: kit-setup
description: "Sets the owner-only OMP settings: the model budget per role and the session cost warning. Use when the owner asks to set models, budget, cost warning, or first-time kit setup. Never run by a plain install."
---

# Set models and cost warning

Kit install sets only kit-owned settings. Models and the cost warning are the owner's: this skill asks, shows the diff, then writes.

There is no cost cap. Spend never stops work. The warning only sends a notice once per session (OMP `src/session/cost-gate.ts`).

## 1. Ask once

Use one `ask` form, plain words, recommendations preselected:

- **Budget**: small, medium (recommended), large.
  - small: default and slow on sonnet high, task sonnet low, smol haiku low.
  - medium: default and plan opus high, slow opus high, task sonnet medium, smol and commit haiku low, vision sonnet low.
  - large: default and task opus xhigh, slow and smol opus high.
- **Warn cost** per session in USD: 8 (recommended, provisional from P0a).
- **Autonomy** for this project: L2 (recommended), L1. L3 only when DECISIONS holds an owner row for it (see below).
  - L1: the owner merges each release PR; the agent opens it.
  - L2: the agent merges the release PR when CI and the verifier's clean verdict are in; the production deploy waits for the owner's one-click approval in the `production` environment.
  - L3: as L2, with no reviewer on `production`; the deploy job rolls back on a failed live drive.
  - L3 needs a DECISIONS row by the owner that names N clean L2 releases. Without it, refuse L3 and say why.
- On a yes, write the chosen level into the project's `CLAUDE.md` as `Autonomy: <L>` (replace the line if present). The guard blocks agents from the `production` environment command and from `gh variable set|delete AUTONOMY_LEVEL`, so do not run them. Give the owner the METHOD §6 `production` environment command with the owner as reviewer for L1 and L2, or with `"reviewers":[]` for L3, and the `gh variable` command for the level, to run in their own terminal. Then wait for the owner to confirm.

Roles a budget does not list (judge, advisor) keep their current model.

## 2. Show the diff

Run without `--apply`. It writes nothing and prints `current -> new` for each changed key, and `session.maxCost: <value> -> (unset)` if a cap is still set:

```bash
bun scripts/install.ts --budget <small|medium|large> --warn-cost <n>
```

Show the diff to the owner in the reply.

## 3. Apply after a yes

Only when the owner approves the diff:

```bash
bun scripts/install.ts --budget <b> --warn-cost <n> --apply
```

Then run `bun scripts/doctor.ts --budget <b> --warn-cost <n>` and report its owner-setting lines.

## Limits

- The warn cost is provisional until the owner picks it from real usage.
- Doctor's `--probe` makes one paid call per role. Run it only when the owner asks.
