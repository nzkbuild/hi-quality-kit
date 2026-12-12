---
name: "ux-ui"
description: "Lead skill for app UI: build, change, review, audit or overhaul screens, forms, dashboards and components, plus the user research, flows and usability tests behind them. Use for any UI work; it picks the method itself."
---

# UX/UI

Pick the branch yourself. Never ask the user which part applies; name parts only when asked.

## Route

| Request | Do |
|---|---|
| Build, change or review any screen, page, form or component | Part 1, then the final check (1.7) before delivery |
| New app or feature from an idea | Quick brief (or the `product-spec` spec), then `references/structure.md` 3C, 3D, 3F, then Part 1 |
| Unclear who it is for or what problem it solves | `references/research.md` (Part 2) |
| "Users are confused", "nobody finishes this" | Audit against Part 1 and fix every break; cause still unclear: `references/testing.md` |
| How to test this, feedback or UAT notes | `references/testing.md` (3G–3I) |
| A method by name (persona, journey map, user flow, usability test, competitor analysis) | That section in `references/research.md`, `structure.md` or `testing.md` |
| Feel smoother or more alive: animation, transitions, scroll effects | Finish Part 1, then `ux-motion` |
| Scan, audit, review the project, improve, redesign, overhaul, or more than one existing screen | `references/overhaul.md`, every step, every screen |

- Button fix or one small change: Part 1 only; no brief, no persona.
- Broad request: overhaul in full. A handful of fixes or a short findings list fails it.

## Kit tools (app UI job profile)

- Search `modern-web-guidance` before writing any HTML, CSS or client JS.
- Code no screen whose Doop frames are not `ready_for_dev`; frame protocol, states as frames and the no-Doop fallback: `METHOD.md` §4.
- Build each screen to match its `ready_for_dev` frame.
- Measure every text, button and icon color pair with the contrast MCP; `better-accessibility` sets the required ratio.
- Render every changed screen in the browser at 390 and 1440 wide; judge the render and compare it with the frame. No render possible: report the check as code-only.
- Companion skills: the `better-*` skill that owns each domain (accessibility, layout, writing, typography, colors, ui, motion); `ux-motion` when an interaction or state change is added, at the DBD §5 motion level; `state-machine` to build every state; `build-design` to code a screen from its frame; `vercel-react-best-practices` and `vercel-composition-patterns` for React, `vite` for the build; `product-spec` Step 5 when logic changes.
- Review: the `interface-reviewer` agent at the end of the PR. Gates: `METHOD.md` §5.

Shared work rules: `rules/hqk-core.md`.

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
- Kit defaults (spacing scale, primary color, fonts) apply only when nothing exists: `references/visual-defaults.md`.
- Treat existing code as a draft: built, working or widely used does not make it right, unless the user says keep it.
- One-screen change: stay consistent with the product; flag any system-level problem in one line.

## Reviews

- Change review (uncommitted work, branch, pull request): run `interface-review`; it hands the review to `better-interface`.
- Screen, flow or app review with no change scope: `better-interface`. More than one screen: `references/overhaul.md` steps 1–5 as well.
- Merge needs the `better-interface` verdict `Approve`; fix every blocker first.
- Stress every changed component with emil `break-ui` as `<component> + fix`; decide its "Decisions for you" items yourself and fix them.
- Small requests: report only the decisions that changed the result.

# Part 1: UI rules (every screen)

Clarity over creativity, familiarity over originality, readability over looks.

Each domain rule lives in one owning skill. Load the owner when the work touches its domain; its rules and values win over anything in this skill.

| Domain | Owner |
|---|---|
| Keyboard, focus, labels, hit areas, gestures and drag alternatives, error announcements, required contrast ratio, color with a second cue | `better-accessibility` |
| Grouping, spacing, alignment, scan order, one primary action, control distinction, margins, breakpoints, hidden-content cues | `better-layout` |
| Button and link labels, errors, confirmations and undo, empty and status copy, terms, tone, capitalization, date and number formats | `better-writing` |
| Font count, type scale, line height, measure, weights, size floors | `better-typography` |
| Palette, neutrals, accent and status colors, tokens, dark mode, contrast measurement | `better-colors` |
| Radius, shadows, borders, icon style and states, hover, overlay scroll | `better-ui` |

Sections 1.1–1.6 hold only the kit rules no owner states.

## 1.1 Before drawing

- Write per screen: the user's goal, its one primary action, and its primary, secondary and tertiary content.
- Design for a first-time user who is tired, distracted or in a hurry.
- Remove every element that has no reason to be there.
- Design mobile-first, starting at 390 wide.

## 1.2 Interaction

- Pair every icon with a visible text label.
- Same action = same behavior everywhere.
- One field structure product-wide (name, phone, address).
- Pre-fill known data and keep a simple action on one screen.
- Put actions next to the content they affect.
- Offer only meaningful choices; remove rarely used elements.
- Split long tasks into small steps with a progress indicator.
- Never make the user remember something from a previous screen.
- Never ask for information the user already gave.
- Sign-in never depends on memory tests or puzzles.
- Remove repeated text, combine related inputs into one field, group long lists into categories.
- Every overlay, modal and flow has a visible exit: close, cancel or back.
- Use familiar patterns: magnifier = search, cart = purchases, back arrow, accordion for FAQs, card number + MM/YY + CVC for payment. Be original in branding only, never in core interactions.

## 1.3 Color and type

- Keep main-screen backgrounds and long-form text neutral.
- Make the paragraph gap larger than the line gap.

## 1.4 Copy

- Headlines state the benefit over the feature, in one line.
- Urgency in a CTA only when it is real; never pushy.
- One idea per paragraph; bullets for several points; long rules as checklists (password: 8+ characters / 1 uppercase / 1 number / 1 special character).
- Counts and amounts as numerals: "5 new messages", "Save 30% today".

## 1.5 States

- Meet WCAG 2.2 AA (DBD §7). Gate: `METHOD.md` §5 Accessibility.
- Design for real conditions: bright light, every device size, different abilities.
- Design every screen's default, empty, loading, error and success state; never ship a framework default.
- Every action answers: received (state change), processing (loader), done (success), failed (error). Never silent.

## 1.6 Components and system

- An element used twice is a component: define container, content, behavior, states, spacing, alignment; record it in DBD §3.
- Add a component only for a real need.
- Building or reviewing buttons, forms or navigation: apply `references/components.md`.
- Design system = colors, type, components, spacing, plus rules for their use. Start with core colors and type, buttons, inputs, frequent components, spacing and grid.
- Trends (bento grids, glassmorphism, 3D, brutalism, adaptive themes, AI-first interfaces): use one only when it fits the product and users.

## 1.7 Final check before delivering a screen

Answer yes to each; a no is a fix:
- Render at 390 and 1440 matches its `ready_for_dev` frame?
- Every color pair measured with the contrast MCP?
- Nothing left to remove or simplify?
- Less effort than before?
- Same behavior as the same action elsewhere?
- Every action has feedback, every flow an exit, every state designed?
- A first-time user understands it without explanation?
- `break-ui` ran on each changed component and every break is fixed?
- `better-interface` verdict `Approve`, every blocker fixed?
- `verify-<app>` drive of the changed screens passed, evidence saved (`METHOD.md` §2 step 4)?
