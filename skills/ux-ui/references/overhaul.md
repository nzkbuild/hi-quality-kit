# Overhaul mode

For any request to scan, audit, improve, redesign or overhaul existing work, or covering more than one existing screen. Goal: **every screen meets the bar**, not "some issues found".

## Mandate
- Change whatever gets the product to the bar; rebuilding a screen or shared component is normal. Never minimize the diff.
- Findings on the first screens start the work; continue to the last screen.
- **Change freely:** layout, spacing, hierarchy, typography, color roles, copy, components, states, screen structure, navigation, tokens, shared components.
- **Ask before changing:** business logic, data models, APIs, removing a feature, brand identity.

## Step 1: Inventory everything
Enumerate from the router, navigation config and file tree, never from memory or a few opened files:
- every route and screen, including modals, drawers, multi-step flows
- every shared component: buttons, inputs, selects, cards, tables, navigation, modals, toasts, empty states
- theme, token and global style files
- per screen, its states: default, empty, loading, error, success, disabled

Write `ux-audit.md` at the project root as a table: item | type | file | status | findings. State totals. Too large for one pass: split into named batches and say so. Never sample silently.

## Step 2: Baseline the system
Search the codebase (never estimate) for every spacing value, color, font size and weight, radius, shadow, button variant and input style in use. List inconsistencies with counts ("14 spacing values off the scale, 5 button styles, 9 greys"). These are the highest-leverage findings.

## Step 3: Audit every item
Open each ledger row's file and check it against Part 1 section by section: 1.1 goal and primary action, 1.2 principles, 1.3 layout and spacing, 1.4 color, 1.5 typography, 1.6 copy, 1.7 accessibility and states, 1.8 components, plus its flow (`structure.md` 3D: dead ends, extra steps, missing exits). Record pass, or each finding with rule broken and fix.
- Render each screen in the browser at 390 and 1440 wide and judge the render. Could not render: mark the audit code-only.
- Issue found once: search the whole project for the pattern and record every occurrence.
- Each pass names what was checked; "looks fine" is not a result.

## Step 4: Judge against good, not against broken
Per screen, answer:
- Main action obvious at first glance?
- Real hierarchy, not everything one size and weight?
- Density right, neither cramped nor empty?
- Same product as every other screen?
- Empty, loading, error and disabled states designed, not defaults?
- Shippable as a finished design today?
- Holds up next to its references (`design-direction.md`)?

Any "no" is a finding; rework the screen, never patch it.

## Step 5: Plan in layers and show the plan
1. **System:** tokens, type scale, spacing scale, color roles, shared components.
2. **Structure:** navigation, information architecture, flows.
3. **Screens:** in order of use.
4. **States and copy:** empty, loading, error, success, disabled; labels and messages.
5. **Motion:** `ux-motion` overhaul mode, where the DBD motion level calls for it.

## Step 6: Execute all of it
Work layer by layer; set each ledger row to todo, done, or skipped with a reason. Continue through every layer without asking whether to continue; stop only for an ask-first item. Context running short: save the ledger and resume from it.

## Step 7: Verify and report
- Run the final check (SKILL.md 1.9) on every changed screen.
- Search for values outside the system (raw hex colors, off-scale spacing, one-off font sizes) and fix them.
- Run `bun run check` and the project's tests.
- Confirm the ledger has zero todo rows.
- Report counts: screens audited, screens changed, components consolidated, changes per layer, items left with reasons.
