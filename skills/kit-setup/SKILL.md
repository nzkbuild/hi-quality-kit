---
name: kit-setup
description: "Sets the owner-only OMP settings: the model budget per role and the session cost caps. Use when the owner asks to set models, budget, cost caps, or first-time kit setup. Never run by a plain install."
---

# Set models and cost caps

Kit install sets only kit-owned settings. Models and cost caps are the owner's: this skill asks, shows the diff, then writes.

## 1. Ask once

Use one `ask` form, plain words, recommendations preselected:

- **Budget**: small, medium (recommended), large.
  - small: default and slow on sonnet high, task sonnet low, smol haiku low.
  - medium: default and plan opus high, slow opus high, task sonnet medium, smol and commit haiku low, vision sonnet low.
  - large: default and task opus xhigh, slow and smol opus high.
- **Warn cost** per session in USD: 8 (recommended, provisional from P0a).
- **Max cost** per session in USD: 25 (recommended, provisional from P0a).

Roles a budget does not list (judge, advisor) keep their current model.

## 2. Show the diff

Run without `--apply`. It writes nothing and prints `current -> new` for each changed key:

```bash
bun scripts/install.ts --budget <small|medium|large> --warn-cost <n> --max-cost <n>
```

Show the diff to the owner in the reply.

## 3. Apply after a yes

Only when the owner approves the diff:

```bash
bun scripts/install.ts --budget <b> --warn-cost <n> --max-cost <n> --apply
```

Then run `bun scripts/doctor.ts --budget <b> --warn-cost <n> --max-cost <n>` and report its owner-setting lines.

## Limits

- Caps are provisional until the owner picks them from real usage.
- Doctor's `--probe` makes one paid call per role. Run it only when the owner asks.
