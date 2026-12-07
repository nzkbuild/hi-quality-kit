---
name: "ux-ui"
description: "Lead skill for app UI: build, change, review, audit or overhaul screens, forms, dashboards and components, plus the user research, flows and usability tests behind them. Use for any UI work; it picks the method itself."
---

# UX/UI

Pick the branch yourself. Never ask the user which part applies; name parts only when asked.

## Route

| Request | Do |
|---|---|
| Build, change or review any screen, page, form or component | Part 1, then the final check (1.9) before delivery |
| New app or feature from an idea | Quick brief (or the `product-spec` spec), then `references/structure.md` 3C, 3D, 3F, then Part 1 |
| Unclear who it is for or what problem it solves | `references/research.md` (Part 2) |
| "Users are confused", "nobody finishes this" | Audit against Part 1 and fix every break; cause still unclear: `references/testing.md` |
| How to test this, feedback or UAT notes | `references/testing.md` (3G–3I) |
| A method by name (persona, journey map, user flow, usability test, competitor analysis) | That section in `references/research.md`, `structure.md` or `testing.md` |
| Feel smoother or more alive: animation, transitions, scroll effects | Finish Part 1, then `ux-motion` |
| Scan, audit, review the project, improve, redesign, overhaul, or more than one existing screen | `references/overhaul.md`, every step, every screen |

- Button fix or one small change: Part 1 only; no brief, no persona.
- Broad request: overhaul in full. A handful of fixes or a short findings list fails it.

## Kit tools (app UI job profile, `AGENTS.md` §4)

- Search `modern-web-guidance` before writing any HTML, CSS or client JS.
- Code no screen whose Doop frames are not `ready_for_dev`; frame protocol, states as frames and the no-Doop fallback: `METHOD.md` §4.
- Build each screen to match its signed frame.
- Check every text, button and icon color pair with the contrast MCP: 4.5:1 for body text, 3:1 for large text and UI parts.
- Render every changed screen in the browser at 390 and 1440 wide; judge the render and compare it with the frame. No render possible: report the check as code-only.
- Review checks and skills to leave off: `AGENTS.md` §4, App UI row. Gates: `METHOD.md` §5.

Shared work rules: `AGENTS.md` §3. Companion skills per job: `AGENTS.md` §4.

## Before building

Quick brief, for anything bigger than one screen (a `product-spec` spec replaces it for a new app or feature):
1. **User:** who it is for.
2. **Problem:** [User] needs a way to [need] because [reason].
3. **Main flow:** start → steps → outcome.
4. **Screens:** each name and its one primary action.
5. **Not in this version.**

- Fill the brief from what the user said; mark guesses as assumptions.
- Smaller work: ask at most one question, only when a line cannot be filled.
- Run full research only when asked or when the brief cannot be filled.
- New product, new set of screens or overhaul: run the design questions and gather 3–5 references first: `references/design-direction.md`.

Existing products:
- Use the brand (colors, logo, name, tone) and any deliberate, documented design system; apply Part 1 inside them.
- Part 1 defaults (hex codes, fonts, spacing scale) apply only when nothing exists; no brand yet: `references/visual-defaults.md`.
- Treat existing code as a draft: built, working or widely used does not make it right, unless the user says keep it.
- One-screen change: stay consistent with the product; flag any system-level problem in one line.

## Reviews

- Each finding: what is wrong → rule broken → specific fix. One finding, one action.
- Order: structure and main action, then biggest usability issues, then polish.
- Review of more than one screen: `references/overhaul.md` steps 1–5; stop before changes when only a review was asked.
- Small requests: mention only the decisions that changed the result. Overhaul: report everything through the ledger.

# Part 1: UI rules (every screen)

Clarity over creativity, familiarity over originality, readability over looks. A rule with a number uses that number.

## 1.1 Before drawing

- State per screen: the user's goal, the one primary action, what is primary, secondary and tertiary content.
- Design for a first-time user who is tired, distracted or in a hurry.
- Remove every element that has no reason to be there.
- Design mobile-first, starting at 390 wide.

## 1.2 Principles

- Pair every icon with a text label.
- Labels name the result ("Create account"); never a bare "Continue" or "Submit".
- No hidden gestures, invisible buttons, or clickable things that do not look clickable.
- Buttons look like buttons, links look clickable, inputs look editable, sliders look draggable.
- The primary action dominates by size, contrast and placement.
- Prevent errors: show the expected format, mark required fields before submit, disable actions that are not yet valid, guide step by step.
- Same role = same color, shape, size. One icon style; never mix filled and outline.
- Same action = same behavior everywhere.
- One term per action ("Log in" or "Sign in", never both) and one tone.
- One date format, one phone format, one field structure product-wide.
- Pre-fill known data, drop unneeded confirmations, keep a simple action on one screen.
- Put actions next to the content they affect and labels next to their fields.
- Offer only meaningful choices; remove rarely used elements.
- Reveal detail when it is needed (progressive disclosure).
- Split long tasks into small steps with a progress indicator.
- Never make the user remember something from a previous screen.
- Remove repeated text, combine related inputs into one field, group long lists into categories.
- Every overlay, modal and flow has a visible exit: close, cancel or back.
- Use familiar patterns: magnifier = search, cart = purchases, back arrow, accordion for FAQs, card number + MM/YY + CVC for payment. Be original in branding only, never in core interactions.

## 1.3 Layout and spacing

- Spacing scale: 4, 8, 12, 16, 24, 32, 48 for every margin, padding and gap. No off-scale values (13, 21, 27).
- Small gap = related, large gap = separate: tight inside groups, wider between groups, widest between sections. Example: 8 cover → label; 12 between cards in a row and heading → content; 16 between sections; 24 filter row → first section; 32 page title → filters.
- Content never touches the screen edge. Mobile side margins 16–24; larger on tablet, larger again on desktop; one margin value across screens.
- Group related elements by spacing, alignment and position; add a card or border only when spacing cannot show the group.
- Use a grid with one main alignment (left). Never mix left, center and right arbitrarily. Related text, icons and buttons share a line; alignment matches across screens.
- Order by scan path (top to bottom, left to right, big before small, bold before subtle): headline, supporting line, call to action, secondary text.

## 1.4 Color

- Primary (brand) color only on main actions, active states and key interactive elements.
- Secondary color: a tint or shade of the primary, never a new hue.
- Neutrals for backgrounds, text and dividers. Light mode: near-white background, dark text. Dark mode: dark background, light text.
- No colored backgrounds on main screens; no colored text for long content.
- Accent only for small highlights such as notifications.
- System colors keep one meaning: success green, error red, warning yellow or orange, info blue.
- 60-30-10: 60% dominant (backgrounds), 30% supporting, 10% CTAs and attention points.
- No pure black or white. Light: background #F9F9F9 or #FAFAFA, dark grey text. Dark: background #121212 or #1E1E1E, text #E0E0E0 or #F2F2F2.
- Color highlights the one main action per screen; secondary elements stay neutral.
- Dark mode: re-check hierarchy, emphasis and contrast, and adjust shades; never just invert.

## 1.5 Typography

- One font, two at most (headings + body). No decorative fonts for main content.
- Three levels: heading, subheading, body. Build hierarchy with size, weight, spacing and position.
- Body line length 45–75 characters.
- Line height 1.4–1.6× font size (16px → 22–26px); paragraph gap larger than line gap.
- Body and small text in regular or medium weight, never thin.
- No light grey text on white.
- Same size and weight for the same role everywhere.

## 1.6 Copy

- Short and direct: "Please click here to proceed to the next step" → "Next".
- CTAs start with a verb (Get, Start, Try, Discover, Join, Create), say what happens, show the benefit: "Submit" → "Create Account". Urgency only when natural, never pushy.
- Confirmation buttons name the action ("Delete Account" / "Cancel"), never "Yes, I'm sure".
- Headlines: benefit over feature, one line, everyday words.
- Descriptive headings, one idea per paragraph, bullets for several points. Turn long rules into checklists (password: 8+ characters / 1 uppercase / 1 number / 1 special character).
- One name per place ("Profile Settings" or "Account Settings", never both); one microcopy style.
- Numerals: "5 new messages", "Save 30% today". One format for times, dates and prices.

## 1.7 Accessibility and states

- Meet WCAG 2.2 AA (DBD §7). Gate: `METHOD.md` §5 Accessibility.
- Never convey meaning by color alone: add text or an icon.
- Every field has a visible label above it; a placeholder is never the label.
- Every interactive element works by keyboard, in visual order.
- Focus is always visible and never hidden behind sticky bars or overlays.
- Tap targets are at least 24×24 CSS px; the tap area is larger than the visible control.
- Every drag action has a non-drag alternative.
- Never ask for information the user already gave.
- Sign-in never depends on memory tests or puzzles.
- Design for real conditions: bright light, every device size, different abilities; comfortable text size and spacing.
- Design every screen's default, empty, loading, error and success state; never ship a framework default.
- Every action answers: received (state change), processing (loader), done (success), failed (error). Never silent.
- Errors say what happened and how to fix it; never "Something went wrong".
- A disabled control shows the reason it is disabled.
- Every destructive action asks for confirmation.

## 1.8 Components and system

- An element used twice is a component: define container, content, behavior, states, spacing, alignment.
- One primary (filled) button per screen; secondary is outline or neutral; tertiary is a text link.
- Buttons have default, hover (desktop), pressed, focus-visible, disabled and loading states.
- One corner radius product-wide.
- Building or reviewing buttons, forms or navigation: apply `references/components.md`.
- Design system = colors, type, components, spacing, plus rules for their use. Start with core colors and type, buttons, inputs, frequent components, spacing and grid.
- Add a component only for a real need, and record it in DBD §3.
- Trends (bento grids, glassmorphism, 3D, brutalism, adaptive themes, AI-first interfaces): use one only when it fits the product and users. Never put glass effects behind body text.

## 1.9 Final check before delivering a screen

Answer yes to each; a no is a fix:
- Main action obvious at first glance?
- Nothing left to remove, simplify or group better?
- Less effort than before?
- Consistent in visuals, behavior, wording and formats?
- All text readable (contrast, size, line length)?
- Every action has feedback, every flow an exit, every state designed?
- Every spacing value on the scale?
- A first-time user understands it without explanation?

Improving a design: structure first, then the biggest usability issues, then refinement. Finish all three.
