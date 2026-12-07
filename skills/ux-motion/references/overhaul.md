# Motion overhaul mode

Done = every motion point on every screen has a recorded decision, past the landing page and the first screen. Audit, additions and cuts follow the pinned skills' gates and values; this mode adds the ledger, the GSAP system and the build. Their read-only and report-format rules give way to the build in Steps 4-5.

## Step 1: Inventory every motion point
Ledger: `ux-audit.md` from `ux-ui` if it exists; otherwise enumerate every screen from the router and file tree. Per screen, record:
- Existing motion: `improve-animations` Phase 1 recon (stack, where motion lives, tokens, frequency tier per surface).
- Missing motion: the `find-animation-opportunities` hunt list, every seam class yielded or cleared.

## Step 2: Set level and concept once
SKILL.md sections 1 and 2, for the whole product: one feeling, one token set.

## Step 3: Decide every point
- Existing motion: the `remove-animations` gate (delete, reduce, keep), then the `improve-animations` AUDIT.md categories for what stays.
- Missing motion: the `find-animation-opportunities` gate, its cap of 5-7 additions per app, then a GSAP mapping from `references/ideas.md`.
- Values: SKILL.md section 3.
Write each decision, "none" with its reason included, in the ledger. Leave no point undecided.

## Step 4: Build the system first
Create the tokens file and shared helpers or hooks (reveal, modal or drawer timeline, list change with Flip, number change). Replace ad-hoc transitions with them. Every screen uses them.

## Step 5: Apply to every screen
Work through the ledger; mark each row done. Deletions follow the `remove-animations` Removal Hazards and Cleanup. Continue without asking whether to go on. Context running short: save the ledger, resume from it.

## Step 6: Verify and report
- Run the SKILL.md section 6 final check on every screen.
- Test with reduced motion on.
- Search for durations and eases hard-coded outside the tokens; move them to tokens.
- Confirm cleanup on unmount everywhere; the build passes.
- Report counts: motion points inventoried, animated, removed, deliberately still, helpers created.
