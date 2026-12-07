# Motion overhaul mode

Done = every interaction point in the product has a recorded motion decision. Existing animations are drafts; missing motion is a gap. Cover every screen, past the landing page and the first screen.

## Step 1: Inventory every motion point
Ledger: `ux-audit.md` from `ux-ui` if it exists; otherwise enumerate every screen from the router and file tree. Per screen, list:
- Interactive elements: buttons, links, toggles, inputs, tabs, menus
- State changes: loading to loaded, empty to filled, validation, error, success
- Appearing and disappearing: modals, drawers, dropdowns, tooltips, toasts, accordions
- Layout changes: items added, removed, reordered, filtered, sorted, expanded
- Navigation: route, tab and step changes
- Changing values: totals, counts, badges, progress
- Entrances and scroll (Supportive and Expressive only)

Search the codebase for every existing animation and CSS transition; record its duration and ease.

## Step 2: Set level and concept once
SKILL.md sections 1 and 2, for the whole product: one feeling, one token set.

## Step 3: Decide every point
For each point, pick motion from `references/ideas.md` and the SKILL.md timing table, or record "none" with the reason. Write the decision in the ledger. Leave no point undecided.

## Step 4: Build the system first
Create the tokens file and shared helpers or hooks (press feedback, reveal, modal or drawer timeline, list change with Flip, number change). Replace ad-hoc transitions with them. Every screen uses them.

## Step 5: Apply to every screen
Work through the ledger; mark each row done. Continue without asking whether to go on. Context running short: save the ledger, resume from it.

## Step 6: Verify and report
- Run the SKILL.md section 7 final check on every screen.
- Test with reduced motion on.
- Search for durations and eases hard-coded outside the tokens; move them to tokens.
- Confirm cleanup on unmount everywhere; the build passes.
- Report counts: motion points inventoried, animated, deliberately still, helpers created.
