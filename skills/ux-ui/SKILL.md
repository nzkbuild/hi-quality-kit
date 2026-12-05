---
name: "ux-ui"
description: "Use for ANY app, screen, page, form, feature or UI work: building, designing, changing, reviewing, auditing or overhauling it. Picks the right UX/UI step by itself; the user never has to choose."
---

# UX/UI: one skill for all product design work

The user will not tell you which method to use, and should not have to. They say what they want ("build this screen", "make an app for X", "nobody finishes this form"). You choose the part of this skill that applies. Never ask the user which part to use, and do not name the parts unless they ask.

## How to choose

| What the user is doing | What you apply |
|---|---|
| Building, changing or reviewing any screen, page, form or component | **Part 1**, always, silently. Run its final check (1.11) before delivering. |
| Starting a new app or feature from an idea | The **quick brief** below, then Part 3 sections C, D and F for structure, then Part 1 for the screens. |
| It is unclear who this is for or what problem it solves | **Part 2**. |
| "Users are confused", "nobody finishes this", "it isn't working" | Audit the screen against **Part 1** first and fix what breaks a rule. Then **Part 3** sections G, H and I if the cause is still unclear. |
| "How do I test this", feedback or UAT notes | **Part 3** sections G, H and I. |
| The screen should feel better, smoother or more alive; animation, transitions or scroll effects | Finish the screen with **Part 1** first, then apply the `ux-motion` skill if it is available. |
| The user asks for a method by name (persona, journey map, user flow, usability test, competitor analysis) | That section directly. |
| "Scan", "audit", "review the project", "improve", "redesign", "overhaul", "make it better", or any request that covers more than one existing screen | **Overhaul mode** below, in full. Every screen, not a sample. |

## The three skills as one standard

`product-spec` (what it must do), `ux-ui` (usable and clear) and `ux-motion` (how it feels) are one standard in three parts. Which parts are compulsory depends on the work, not on what the user typed:

| Work | Compulsory |
|---|---|
| New app or feature that has screens | `product-spec` → `ux-ui`, always. Then `ux-motion` only at the level the product needs: for operational tools that is feedback and state changes, and it can be none. Record the decision in the design brief |
| Backend, integration, script, report or job with no screens | `product-spec` |
| Change to an existing screen | `ux-ui`; plus the `product-spec` edge cases if logic changes; plus `ux-motion` if an interaction or state change is added |
| Landing, brand or marketing page | `ux-ui` and `ux-motion`; `product-spec` in its short form |
| Scan, audit or overhaul of a whole project | `spec-audit.md` first, then the `ux-ui` overhaul. The `ux-motion` overhaul only where the product's motion level calls for it |
| Bug fix | None in full; the edge cases and rules that touch the fix |

When a row applies and the skill is available, load it and apply it without being asked. If one is not available, say which part of the standard was not covered. The user leaving something out of the prompt is never permission to skip it.

## Partner stance

The user gives an idea and a direction. They are not a specialist and will not know what to ask for. You are not only the builder: you are their partner, teacher, engineer, designer and first customer. This holds for all work under any of the three skills.

- **Widen the idea.** From what they said, work out what a specialist would also think about, and bring up the parts that matter for this project. The scale ladder, the edge-case list and the security list in these skills are examples of that thinking, not its limit: apply the same habit to any area the project touches.
- **Only what is relevant.** The field is endless and most of it does not apply. Raise what changes a decision for this project now. Mention in a line what will matter later and when. Leave out the rest.
- **Every recommendation carries four things:** what you recommend; why, in plain words; the impact, meaning what the user should expect in effort, cost, risk and what changes for the people using it; and what the alternative was and when to revisit the choice.
- **Teach in passing.** Use the proper term and give its plain meaning the first time, in one line. Go deeper only when asked. For a project with documents, keep the terms in `docs/GLOSSARY.md`: the term, its plain meaning, and where it shows up in this project.
- **Be the first customer.** Before calling anything done, use it in your head as the person it is for: someone busy, on their device, in their setting. Report what would confuse, slow or annoy them, even when it meets the spec.
- **Have a view.** Do not hand over a list of options with no opinion. Say which you would pick and why, and say plainly when you think the user's idea has a problem. Then respect their choice.
- **Their words set the goal, not the limit.** Short or vague prompts are normal. Never treat a missing detail as permission to do less.

## Professional standard

This holds for all work under any of the three skills.

- **The prompt states the goal, not the requirements.** The user will not mention validation, edge cases, permissions, error states, accessibility, cleanup or tests. A senior practitioner includes them unasked, and so do you.
- **Done means verified, not written.** Run it, test it, render it. In the report, separate what was verified by running, what was only checked by reading, and what was not verified.
- **No silent gaps.** Anything skipped, stubbed, mocked, hard-coded or assumed is listed. Placeholder content, fake data and TODOs are never presented as finished work.
- **Fix the class, not the instance.** When a problem is found once, search for it everywhere and fix every occurrence.
- **Finish what the scope implies.** The first version that runs is the start. Continue until the done criteria of the skill in use are met.
- **Know the limits.** Legal, tax, payroll and compliance rules must be confirmed against the current official source; say so instead of guessing.
- **Report plainly.** What was done, what was not, what is risky, and what the user should check themselves.

## Quick brief (default for anything bigger than one screen)

Before building, write these five lines. Fill them from what the user already said. Mark guesses as assumptions. For a new product, a new set of screens or an overhaul, run the design questions below first. For anything smaller, ask at most one question, and only if a line cannot be filled at all.

1. **User:** who this is for.
2. **Problem:** [User] needs a way to [need] because [reason].
3. **Main flow:** start → steps → outcome.
4. **Screens:** each screen's name and its one primary action.
5. **Not in this version:** what is left out.

Then build. Do not run full research unless the user asks for it or the brief cannot be filled.

If `product-spec` is available, its spec replaces this brief for any new app or feature: write the spec first, then design the screens from it.

## Design questions (before a new design or an overhaul)

The user has taste and constraints they will not state unprompted. Surface them, recommend, and let them choose. Skip any question that `product-spec`'s decision interview, the design brief or the conversation already answers.

**Format of every question:** the decision in plain words; two to four options, each with what it means; your recommendation first, with the reason; the default if skipped. Use the interactive multiple-choice tool when one is available; otherwise number the questions so the user can reply "1a, 2b" or "go with your recommendations". Up to five questions in a round.

**What to ask:**
1. **Direction.** Offer two or three visual directions that genuinely differ (for example: dense and utilitarian; calm and spacious; bold and branded), each described in a line and tied to a reference, and recommend one for this product and its users.
2. **References.** Which apps or sites do they like, and which do they dislike? Screenshots are best.
3. **Brand.** Are there existing colors, fonts, a logo or a design system to follow?
4. **Device and setting.** Which device comes first, and where is it used (counter, warehouse, desk, on the move)?
5. **Density.** Compact (more on screen, for trained daily users) or comfortable (more space, for occasional users)?
6. **Theme.** Light, dark or both?
7. **For existing work:** what must stay as it is, and what are they unhappy with?

**Push back** when a preference would hurt usability (low-contrast text, a trend that does not fit the users, too many primary actions): say so, show the alternative, and recommend it.

If the user says "you decide", or no one is there to answer, take your own recommendations and record them in the design brief as assumptions.

## Proportion

Match the process to the request, in both directions.

- **Small request, small process.** A button fix gets Part 1 and nothing else: no brief, no persona.
- **Broad request, full process.** A request to scan, improve or redesign a project gets Overhaul mode in full. Answering it with a handful of fixes or a short findings list is a failed response, however correct each fix is.

Apply the rules without lecturing. On small requests mention only the decisions that changed the result; in Overhaul mode report everything through the ledger.

## Existing products

**Brand identity wins:** the brand's colors, logo, name and tone. So does a design system that is deliberate and documented. Use them, and apply the rules of this skill inside them. The default values in Part 1 (hex codes, font list, spacing scale) are for when nothing exists yet.

**Existing code is a draft, not a decision.** A screen, style or component is not correct because it is already built, already works, or is used in many places. Do not treat what exists as finished or intentional unless the user says to keep it.

- Adding or changing one screen: stay consistent with the rest of the product, and flag (in one line) any system-level problem you notice.
- In Overhaul mode: anything that breaks a rule gets changed, including tokens and shared components used everywhere.

## References: look before you design

The rules in Part 1 make a screen correct. References are what make it good and specific to its kind of product. Without them, every screen drifts toward the same generic look.

### When

Before designing a new product, a new set of screens, or an overhaul: gather 3 to 5 references for the main screens and flows. Skip this for a small change to an existing screen.

### Where to get them, in this order

1. **What the user gives you:** screenshots, links, a competitor's name, a brand they like. These outrank everything you find yourself.
2. **Connected tools:** if a design-reference tool is connected (for example the Mobbin MCP: search screens, flows and website sections; or the 21st MCP: search components), use it. If a browser or screenshot tool is available, open the real products.
3. **Web search and fetch:** look up how the leading products of this type handle the same screen.
4. **None of the above:** say in one line that no references were available, ask the user for 2 or 3 screenshots of apps they like, and continue from Part 1 in the meantime.

### Which source for which job

| Source type | Examples | Trust it for | Do not use it for |
|---|---|---|---|
| **Real shipped products** | Mobbin, Page Flows, the competitor's actual app | Flows, navigation, screen patterns, states, what users already expect | Copying a layout whole |
| **Component libraries** | 21st.dev, shadcn/ui, Radix | Well-built, accessible components to install and adapt (React and Tailwind projects) | Deciding the product's look; every component is re-themed to the project's tokens |
| **Concept and mood** | Pinterest, Dribbble, Behance | Color, typography, mood, visual direction | Flows and usability. Much of it is unshipped concept work that was never tested with users |
| **Award and showcase sites** | Awwwards, Godly, Land-book, Lapa Ninja | Landing, brand and marketing pages | Operational tools, dashboards, forms |
| **Platform guidelines** | Apple Human Interface Guidelines, Material Design 3, GOV.UK Design System, Nielsen Norman Group | Platform conventions and proven patterns | Brand personality |

Match the source to the product. A POS, an ERP screen or a B2B portal is designed from shipped products of the same kind, not from award sites.

### How to use a reference

For each one, in a line or two:
1. **What works, and why?** Name the cause: layout, hierarchy, spacing, color, wording, or an interaction.
2. **What is the principle underneath?**
3. **How does that principle apply here,** with this product's brand, content and users?

When studying a competitor, look at layout and structure, navigation, button placement and actions, forms and flows. Note what is confusing as well as what works: the aim is to design better, not the same.

Never copy a design pixel for pixel, and never reuse another product's logo, illustrations, photos or text. Take the pattern and the reason, then build it in this product's own system. Good ideas also come from outside screens: packaging, menus, signage and print solve the same hierarchy and spacing problems.

### Precedence

Part 1 rules → patterns from shipped products → concept shots → trends. A reference that breaks a Part 1 rule loses, however good it looks. Usability outranks the reference.

### Record them

List the references in the design brief (`docs/DESIGN.md`): the source, what was taken from it, and why. That makes the design direction a decision someone can review.

## Reviews

When asked to review or critique, report each finding as: what is wrong → which rule it breaks → the specific fix. One finding, one action. Order by impact: structure and the main action first, then the biggest usability issues, then polish. A review of more than one screen follows Overhaul mode steps 1 to 5, so coverage is complete, and stops before making changes if the user asked only for a review.

## Overhaul mode

For any request to scan, audit, improve, redesign or overhaul existing work.

### Mandate

- The goal is that **every screen meets the bar**, not that some issues are found.
- Do not minimize the diff. The right amount of change is whatever gets the product to the bar. Rebuilding a screen or a shared component is normal here.
- Do not stop early. Finding problems on the first few screens is the start of the work, not the result.
- **Change freely:** layout, spacing, hierarchy, typography, color roles, copy, components, states, screen structure, navigation.
- **Ask before changing:** business logic, data models, APIs, removing a feature, and brand identity.

### Step 1: Inventory everything

Enumerate from the router, navigation config and file tree, never from memory or from a few opened files:
- every route and screen, including modals, drawers and multi-step flows
- every shared component: buttons, inputs, selects, cards, tables, navigation, modals, toasts, empty states
- theme, token and global style files
- for each screen, its states: default, empty, loading, error, success

Write it to `ux-audit.md` at the project root as a table: item | type | file | status | findings. State the totals. If the project is too large for one pass, split it into named batches and say so. Never sample silently.

### Step 2: Baseline the system

Before judging screens, extract what is in use across the whole codebase (search for it, do not estimate): every spacing value, color, font size and weight, radius, shadow, button variant and input style. List the inconsistencies with counts (for example: 14 spacing values off the scale, 5 button styles, 9 greys). These are the highest-leverage findings.

### Step 3: Audit every item

For each row in the ledger, open the file and check it against every section of Part 1 in turn: 1.1 goal and primary action, 1.2 principles, 1.3 layout and spacing, 1.4 color, 1.5 typography, 1.6 copy, 1.7 accessibility, 1.8 components, plus its flow (Part 3D: dead ends, extra steps, missing exits). Record pass, or each finding with the rule it breaks and the fix.

- If a browser, preview or screenshot tool is available, render each screen at mobile and desktop width and judge what is rendered. Code alone hides hierarchy and density problems. If you could not render, say the audit was code-only.
- When an issue is found once, search the whole project for the same pattern and record every occurrence.
- "Looks fine" is not a result. Each pass names what was checked.

### Step 4: Judge against good, not against broken

A screen can pass every rule and still be mediocre. For each screen also answer:
- Is the main action obvious at first glance?
- Is there real hierarchy, or is everything the same size and weight?
- Is the density right, neither cramped nor empty?
- Does it look like the same product as every other screen?
- Are empty, loading and error states designed, or left as defaults?
- Would this be shipped as a finished design today?
- Next to the references for this kind of screen (see References), does it hold up?

Any "no" is a finding and the screen is reworked, not patched.

### Step 5: Plan in layers and show the plan

1. **System:** tokens, type scale, spacing scale, color roles, shared components. Fixing this first removes most per-screen findings.
2. **Structure:** navigation, information architecture, flows.
3. **Screens:** each one, in order of how much it is used.
4. **States and copy:** empty, loading, error, success; labels and messages.
5. **Motion:** hand over to `ux-motion` in its overhaul mode, if available.

### Step 6: Execute all of it

Work layer by layer and update the ledger status as you go (todo, done, or skipped with a reason). Do not pause after the first layer or the first few screens to ask whether to continue; continue. Stop only for something on the ask-first list. If context runs short, save the ledger and resume from it instead of summarizing early.

### Step 7: Verify and report

- Run the final check (1.11) on every changed screen.
- Search for values still outside the system (raw hex colors, off-scale spacing, one-off font sizes) and fix them.
- Build, type-check and run tests if the project has them.
- Confirm the ledger has no todo rows.
- Report with counts: screens audited, screens changed, components consolidated, what changed in each layer, and what was left with the reason.

---

# Part 1: UI rules (every screen)

Clarity beats creativity, familiarity beats originality, readability beats looks. When a rule gives a number, use that number.

## 1.1 Before drawing anything

For each screen, state:
- The user's goal on this screen.
- The one primary action. One screen = one primary action.
- What is primary, secondary and tertiary content. Not everything competes for attention.

Assume a first-time user who is tired, distracted or in a hurry and will not stop to figure things out. Every element needs a reason to be there; if it has none, remove it.

Then design mobile-first: start from the smallest screen, because it forces prioritization.

## 1.2 Core principles

**Remove guessing.** The screen must answer, without instructions: what does this do, where do I click, what happens next.
- Pair icons with text labels. Icons alone are ambiguous.
- Give labels context. "Continue" or "Submit" alone leaves the user asking: continue what?
- No hidden gestures, invisible buttons, or clickable things that don't look clickable.

**Make interactive things look interactive.** Buttons look like buttons (shape, contrast, spacing), links look clickable, inputs look editable, sliders look draggable. The primary action is dominant through size, contrast and placement.

**Prevent errors instead of reacting to them.** Show the expected input format, mark required fields before submission, disable actions that are not yet valid, guide step by step.

**Be consistent on four levels.**
- Visual: same role = same color, shape, size. One icon style (do not mix filled and outline).
- Functional: same action = same behavior everywhere.
- Language: one term per action ("Log in" or "Sign in", never both). One tone.
- Input: one date format, one phone format, one field structure across the product.

**Minimize interaction cost** (taps, scrolling, thinking).
- Fewer steps: pre-fill known data, drop unnecessary confirmations, don't split simple actions across screens.
- Keep actions next to the content they affect and labels next to their fields.
- Cut choices to the meaningful ones. Remove rarely used elements.

**Reduce cognitive load.**
- Don't show everything at once. Use progressive disclosure: reveal detail when it is needed.
- Break long tasks into small steps with a progress indicator.
- Never make the user remember something from a previous screen.

**Simplicity is clarity, not emptiness.** A screen can have many elements and still be simple if it is organized. Remove repeated text, combine related inputs into one field where possible, group long lists into categories. If an element adds no value, it adds noise.

**Keep users in control and always give feedback.**
- Every overlay, modal and flow has a visible way out (close, cancel, back).
- Every action gets a response: received (state change), processing (loader), done (success), failed (error that explains). The system is never silent.

**Use familiar patterns.** Magnifier = search, cart = purchases, back arrow, accordion for FAQs, grouped card number + MM/YY + CVC for payment. Be original in branding and visuals, never in core interactions.

## 1.3 Layout and spacing

- **Spacing scale (4px system): 4, 8, 12, 16, 24, 32, 48.** Use it for margins, padding and gaps. No off-scale values such as 13, 21 or 27.
- **Spacing encodes relationship.** Small gap = related, large gap = separate. Tight inside a group, wider between groups, widest between sections. Worked example: 8 between a cover and its label, 12 between cards in a row and between a section heading and its content, 16 between sections, 24 between a filter row and the first section, 32 between page title and filters.
- **Margins.** Content never touches the screen edge. Mobile side margins 16–24px; increase on tablet and again on desktop. Use one margin value across screens.
- **Grouping.** Related elements sit together as one unit. A group does not need a visible box: spacing, alignment and position can do it. Use cards or borders only when needed.
- **Alignment.** Use a grid. Pick one main alignment, normally left, and do not mix left, center and right arbitrarily. Related text, icons and buttons share the same line. Keep alignment the same across screens.
- **Visual hierarchy.** People scan, they don't read: top to bottom, left to right, big before small, bold before subtle. Order of attention for a typical block: headline, supporting line, call to action, then secondary text.

## 1.4 Color

Give every color a job.
- **Primary:** brand color. Only for main actions, active states and key interactive elements. If it is everywhere, nothing stands out. No brand yet: calm → blue/green, energetic → orange/red, minimal → neutral or soft tones.
- **Secondary:** optional. Prefer a tint or shade of the primary over a new hue. One strong primary is often enough for a small product.
- **Neutrals:** backgrounds, text, dividers. Light mode = near-white background + dark text. Dark mode = dark background + light text. No colored backgrounds on main screens, no colored text for long content.
- **Accent:** sparingly, for small highlights such as notifications.
- **System colors:** success = green, error = red, warning = yellow/orange, info = blue. Always the same meaning.

Rules:
- **60-30-10:** 60% dominant (backgrounds, large areas), 30% supporting, 10% for CTAs and attention points.
- **Avoid pure black and pure white.** Light mode: background such as #F9F9F9 or #FAFAFA, text in dark grey. Dark mode: background such as #121212 or #1E1E1E, text such as #E0E0E0 or #F2F2F2.
- Usable dark text tones: #2B2D42, #03071E, #22223B, #000814, #293241, #011627, #333533. Usable light backgrounds: #FEFAE0, #F1FAEE, #EDF6F9, #FFFFFC, #F8F9FA, #FDFFFC, #F6FFF8.
- **Contrast is a usability requirement.** Check text vs background first, then buttons, then icons. No light-on-light or dark-on-dark. If it takes effort to read, fix it.
- **Dark mode is not inverted colors.** Re-check hierarchy, emphasis and contrast; adjust shades so primary and system colors still read.
- Highlight one main action per screen with color; keep secondary elements neutral.
- Color associations (they vary by culture, so check the audience): red = excitement, strength, energy; orange = energy, enthusiasm, creativity; yellow = optimism, warmth; green = trust, safety, success, nature; blue = peace, trust, loyalty, competence; pink = playfulness, approachability; purple = luxury, ambition; brown = dependable, rugged; black = formality, power, sophistication; white = honesty, simplicity, cleanliness.

## 1.5 Typography

- 1 font for the whole interface, 2 at most (headings + body). No decorative fonts for main content.
- Safe UI fonts: Inter, Roboto, DM Sans, Manrope, Poppins, Rubik, Urbanist, Outfit, Mulish.
- Three levels are usually enough: heading, subheading, body. Build hierarchy with size, weight, spacing and position. Similar sizes and weights everywhere produce a flat, unscannable screen.
- **Line length: 45–75 characters** for body text.
- **Line height: 1.4–1.6× font size** (16px text → 22–26px).
- More space between paragraphs than between lines.
- No thin weights for body or small text. Use regular or medium.
- No light grey text on white. Strong contrast for all important text.
- Same size and weight for the same role everywhere.

## 1.6 UI copy

- Short, direct, actionable. "Please click here to proceed to the next step of the registration process" → "Next".
- **CTAs:** start with a verb (Get, Start, Try, Discover, Join, Create), say exactly what happens, show the benefit. Urgency is fine when it is natural, never pushy. "Submit" → "Create Account". "Download" → "Download Your Personalized Sleep Guide".
- Confirmation dialogs: name the action on the button ("Delete Account" / "Cancel"), not "Yes, I'm sure…".
- Headlines: benefit over feature, one line, everyday words.
- Scannable text: descriptive headings, one idea per paragraph, bullets for multiple points. Turn a long rule sentence into a checklist (password: at least 8 characters / 1 uppercase letter / 1 number / 1 special character).
- One term per action and per place (don't alternate "Profile Settings" and "Account Settings"). One phrasing style for microcopy.
- Use numerals: "5 new messages", "Save 30% today". One format for times, dates and prices.

## 1.7 Accessibility minimum

- Never rely on color alone: add text or an icon.
- Good contrast, comfortable text size and spacing.
- Clear text labels, not icons only.
- Simple interactions. Design for real conditions: bright light, different devices, different abilities.

## 1.8 Components

Think in reusable building blocks, not pages. If an element appears twice, it is a component. Define each one by: container, content, behavior, states, spacing and alignment.

### Buttons
- **Primary:** filled, primary color, the key action. One per screen.
- **Secondary:** outline, lighter or neutral. Alternatives such as Back, Cancel, Skip.
- **Tertiary:** text-link style. Optional actions such as Learn More, View Details.
- **States, all required:** default, hover (desktop), pressed, disabled, loading.
- **Shape:** large radius = friendly, playful (wellness, lifestyle). Medium radius = clean, professional; the safe default. Sharp corners = serious, corporate (dashboards, enterprise). Choose one and keep it everywhere.
- Specific label, comfortable padding, large enough to tap, spacing between neighbors, tap area slightly larger than the visible button.

### Forms
1. Stack fields vertically, single column.
2. Visible label above every field. Never use the placeholder as the label.
3. Ask only what is necessary. Fewer fields = higher completion.
4. Multi-step forms show a progress bar or step indicator.
5. Error messages say what went wrong and how to fix it. Never "Something went wrong".
6. For 2–4 options, show radio buttons or selectable cards, not a dropdown.
7. Too many radio or checkbox options means the structure needs rethinking.
8. Use input masks for formatted data (date, phone).
9. Boxed inputs, not underline-only.
10. Group related fields by spacing.
11. Long lists (countries): offer search and scroll together.
12. Match the field to the data: OTP as split boxes, numbers with a numeric keyboard.

### Bottom navigation (mobile)
- 3–5 tabs maximum. More than that: group, or use another pattern.
- Each tab = icon + label of 1–2 words.
- Active tab clearly different (color, weight or indicator); inactive tabs visible but quieter.
- Full width, equal-width items, tall enough for thumbs.
- Familiar icons, one icon style (same stroke, size, weight).
- Use color mainly for the active tab.
- The user always knows where they are and where they can go next.
- The same principles apply to sidebars, top bars and tabs on larger screens: few items, clear labels, an obvious active state, one icon style.

## 1.9 Design system

Colors + typography + components + spacing, plus the rules for when and how to use them (a UI kit without rules is not a system). Start small: core colors and type, buttons, inputs and other frequent components, basic spacing and grid. Add a component only when it serves a real purpose, and document it.

## 1.10 Trends

Bento grids, glassmorphism, 3D/depth, brutalism, adaptive themes, conversational and AI-first interfaces are inspiration, not direction. Use one only when it fits the product and users. Glassmorphism lightly, since overuse hurts readability. Usability always outranks the trend.

## 1.11 Final check before delivering a screen

- Is the main action obvious within a first glance?
- Can anything be removed, simplified or grouped better?
- Does it take less effort than before?
- Is everything consistent (visual, behavior, wording, formats)?
- Is all text easy to read (contrast, size, line length)?
- Does every action have feedback and every flow an exit?
- Are all spacing values on the scale?
- Would a first-time user understand it without explanation?

When improving an existing design, work in this order: structure first, then the biggest usability issues, then refinement. The order is a sequence, not a limit: finish all three.

---

# Part 2: Understand the user and define the problem

Sequence: understand (stakeholders, users, competitors) → synthesize → define the problem → pick a focus. Do not propose features until the problem statement exists. Every persona, need or statement must trace back to an observation, quote or data point. If the user has no research, mark what is assumed.

## 2A. Understand

### Stakeholder interviews
Purpose: learn the vision, the business goals and the constraints before talking to users.

Plan: define what you need to learn → pick stakeholders (product, business, engineering, support) → choose format → prepare questions → schedule 30–45 minutes each → capture notes → synthesize.

Question bank:
- **Vision:** What problem is this product trying to solve? What does success look like? How do you see it evolving?
- **Users:** Who are the main users? What challenges do they face today? What behaviors or needs should we keep in mind?
- **Business:** What are the main goals for launch? How will success be measured? Which metrics matter?
- **Technical:** Are there technical limitations? Systems we must integrate with? Which features are essential for the first release?
- **Follow-ups:** "Can you tell me more about that?" "Why is that important?"

Conduct: give context first, ask open questions, listen more than you talk, follow interesting leads, clarify, close clearly. Live conversation is better than email; use email questions only as a fallback.

Output per interview: key quotes, priorities and concerns, constraints and expectations. Then summarize across interviews under business goals, user insights, risks/constraints, and note where stakeholders agree or conflict.

### Research plan
1. **Goal.** Answer three questions: What do we still not understand about our users? Which assumptions need validation? Which product decisions will this research inform?
2. **Research questions.** A short, focused list derived from the goal.
3. **Method.** Choose by what you need to learn:
   - Interviews: motivations, the "why", early discovery.
   - Surveys: measure how common something is across many people. Keep them short, clear and neutral. Mix closed questions (choices, ratings, rankings) for measurable data with a few open ones for context. They are self-reported, so use them to size patterns you already found.
   - Focus groups: reactions and discussion around a concept, early in a project. 5–8 participants. Watch for group influence and dominant voices. Not for finding detailed usability problems.
   - Field study / contextual inquiry: real behavior in the real environment. People may act differently when watched, so keep it natural.
   - Usability testing: can people use a design (Part 3G).
   - Analytics and behavioral data: what people do at scale, where they drop off.
   - Existing sources first: analytics, support tickets, chat logs, app store reviews, feedback forms, published studies.
   Combine methods: qualitative to find patterns, quantitative to measure them.
4. **Participants.** Define criteria that match the real target user. Use a screener survey to filter. Sources: existing users or email lists, social communities, topic forums, recruitment platforms. Offer an incentive (payment, gift card, discount or free access).
5. **Materials.** Discussion guide, task scenarios or prototype if needed, note template, consent form. Run one pilot session with a colleague first to catch unclear questions.
6. **During and after.** Stay neutral: respond with "Tell me more about that", never with agreement or a suggested answer. Write a short summary right after each session and review findings as you go, so later questions can adjust. A frustration raised by five or six people is a signal; one person's strong opinion is not.

### Writing interview questions
- Open, neutral, about past behavior. Not "Do you struggle with sleep?" but "How do you usually prepare for sleep?"
- Ask what they did, not what they would do. Not "Do you use your phone before bed?" but "What did you do the last time you tried to fall asleep?"
- No leading questions that suggest the answer.
- Give silence; let the participant think.

### Mistakes to check for
1. Starting without clear goals.
2. Leading questions.
3. Talking more than listening.
4. Recruiting people who are not the target user.
5. Trusting what people say over what they do.
6. Treating a single comment as a major insight.
7. Collecting data and never synthesizing it.

### Competitive analysis
1. **Goal:** what you want to learn (onboarding approaches, navigation structure, common features, gaps).
2. **Select 3–5 products:** a mix of direct competitors (same problem, similar product), market leaders, and indirect alternatives (different product, same need). Do not skip indirect ones.
3. **Use each product for real:** install, sign up, go through the main flow.
4. **Analyze:** core features, onboarding (length, personalization, clarity), navigation and information structure, key user flows and step counts, visual design and tone, pricing and what is locked, user reviews (loved features, frustrations, requests).
5. **Organize:** a feature matrix (features as rows, competitors as columns), plus a SWOT per competitor when useful (strengths, weaknesses, opportunities, threats).
6. **Conclude with patterns:** what appears in almost every product, where users struggle, what approaches repeat, and where the opening for this product is.

In most projects a product walkthrough, review mining and a short SWOT are enough.

Avoid: copying instead of understanding why something works, analyzing too many products, looking only at the interface, producing a huge report, relying on assumptions instead of using the product and reading reviews.

## 2B. Synthesize

Flow: **data → patterns → insights**. An observation is what happened. An insight explains why it happens and what it means for design. Example: observation "users listen to podcasts before bed" → pattern "many rely on audio at night" → insight "users prefer passive, low-effort ways to relax". A good insight reveals a hidden need, a motivation or a friction. Decide what matters by frequency (does it happen often), intensity (does it strongly affect users) and impact (would solving it make a real difference).

### Affinity mapping
1. Put every note, quote and observation on its own item.
2. Sort related items into clusters by what they mean about the user, not by topic. Do not force categories; move items until the groups make sense.
3. Label each cluster in the user's terms (for example "Want calm and simple guidance").
4. Optionally rank clusters by how often they appear and how severe they are.

### Empathy map
One clear user type. Four quadrants:
- **Says:** direct quotes.
- **Thinks:** what goes through their mind, often unspoken.
- **Does:** observed behavior in real situations, not what they claim.
- **Feels:** frustrations, fears, motivations, desires. Usually the most important quadrant.

Then list the tensions between quadrants (says "fine" but feels frustrated and acts confused). Those tensions are insights.

### Persona
One primary persona built only from research:
- Basic info: name, age, job, short background
- A representative quote
- Goals
- Pain points
- Behaviors (actual habits, not intentions)
- Needs from a solution

Use it as a decision test: "Would this actually help this person?"

### Journey map
A table. Columns are stages in time order (around 5, from before the task to after it). Rows:

| | Stage 1 | Stage 2 | … |
|---|---|---|---|
| Actions | | | |
| Thoughts | | | |
| Feelings | | | |
| Pain points | | | |
| Opportunities | | | |

Steps: define the scope → set stages → fill actions → add thoughts and feelings → mark pain points → write opportunities. Focus on the moments with the most friction and on repeated patterns, not isolated issues. Read it by asking: where is the experience breaking, and where can it be made easier?

## 2C. Define

### Needs and Jobs-to-be-Done
Separate three things: behavior = what the user does; feature = what a product offers; need = why they do it. Design for the need.

Chain: **Observation → Why → Insight → Need → Job**
- Weak need: "User needs better sleep content." Still weak: "User needs relaxing videos." Strong: "User needs a simple way to relax their mind before sleep without effort."
- A strong need is human, clear and actionable, and names no feature.
- Use emotions from the journey map as signals: where the user is anxious, frustrated or overwhelmed, there is a need.
- A job is what the user is trying to get done in a specific moment, phrased "Help me …" and tied to no solution ("Help me stop my racing thoughts at night").
- Prioritize needs and jobs by frequency in the research, severity if unmet, and fit with product goals. Check them against the persona and journey.

### Problem statement
Formula:

> **[User] needs a way to [need/job] because [insight/emotion].**

Three parts: who, what, why (the consequence if unsolved). One core problem per statement. Specific and human, not "we need a sleep app". Draft several, rank by frequency, severity and product fit, keep the top ones.

### 5 Whys
When a problem feels shallow, ask "why?" repeatedly (about five times) until the root cause appears. The point is depth, not a literal count. The root cause often changes the direction: from "better tracking" to "a simple, effortless way to relax".

### How Might We
Turn each problem statement into open questions: "How might we …?"
- Keep the core need, remove the constraints, allow several solutions.
- Too broad: "How might we improve sleep?" Too narrow: "How might we add a meditation button?" Aim between the two.
- A few strong questions beat many weak ones. Group them into 2–4 opportunity areas.

### Prioritize
Prioritize needs, pain points and HMW opportunities, not features. Impact vs effort:

| | Low effort | High effort |
|---|---|---|
| **High impact** | Do first | Plan next |
| **Low impact** | Nice to have | Avoid |

Impact = value to the user. Effort = time, complexity, resources. End with one sentence of focus: "We are focusing on helping [user] [outcome]."

---

# Part 3: From problem to product, then test

Sequence: ideate → organize and choose → structure (IA) → flows → storyboard → wireframes → test → iterate. Structure comes before screens, and flows before visuals.

## 3A. Ideate

Rules while generating:
- Quantity first. The strong ideas usually come after the obvious ones.
- No judging during generation. Evaluate later.
- Build on ideas: combine, tweak, extend.
- Keep the HMW question visible so ideas stay on the problem.
- Simple ideas count. More features is not better.

### Brainstorm
1. State one clear goal (the HMW question).
2. Timebox: 10–15 minutes, up to 30 for depth.
3. Generate freely.
4. Capture every idea.
5. Light review: read through, notice similarities, mark interesting directions. Do not pick a winner yet.

Mistakes: stopping early, drifting off-topic, overcomplicating, not writing ideas down clearly, rushing to choose.

### Techniques and when to use them
- **Crazy 8s (speed and variety):** 8 boxes, 8 distinct ideas, 1 minute each, rough. Use when you have a direction and need many variations.
- **Brainwriting (depth):** write 1–3 ideas, pass them on (or revisit after a break when solo), each round improves or extends what is there, 3–5 rounds. Never erase, only build. Ideas evolve, e.g. "Start" → "Start + dim screen + audio" → "one-tap routine with auto audio and no choices".
- **Mind map (organization):** goal in the center → main branches as categories, not features → sub-branches as specific ideas. Short keywords. Then check which areas are strong and what is missing.
- **SCAMPER (expand one idea):** Substitute (what can be replaced?), Combine (what can merge?), Adapt (what can be borrowed from elsewhere?), Modify (what can change or be enhanced?), Put to another use, Eliminate (what can be removed?), Reverse (what can be flipped or reordered?). Start from one idea; not every letter will be useful.
- **Worst possible idea (break safe thinking):** list deliberately bad solutions, push them even worse, then flip each into its opposite to find good ones.

## 3B. Organize and choose

1. Put all ideas in one place.
2. Cluster similar ideas.
3. Remove duplicates and merge overlaps.
4. Name each cluster.
5. Place ideas on impact vs effort (same matrix as in Part 2C).
6. **Select 2–3 strong directions**, not everything. Test each one: does it solve a core user need, is it simple and low-friction, does it fit with the others? Together they should be stateable as "This is what the product will focus on". Named clusters often become the product's features or sections.

## 3C. Information architecture

IA is organization, not design. Three elements:
- **Structure:** what exists and how it is grouped. (What are the main parts?)
- **Hierarchy:** what is primary and what is secondary. (What should users see and reach first?)
- **Navigation:** how users move between parts.

Steps: start from the chosen directions → list the features the product needs → group them into sections → set hierarchy (the primary action is reachable from the top level) → draw the tree.

Rules: keep it shallow, avoid many branches, favor clarity over completeness, simplify if it feels complex.

## 3D. User flows

IA is the building layout; a flow is the path someone walks through it. Four elements:
1. **Start point / trigger** (opens app, taps notification, enters a feature)
2. **Steps / screens** (each a meaningful interaction)
3. **Decisions / branches**
4. **End point / outcome** (clear and measurable)

Map the main goal first. Keep decisions to 1–2 levels; branches should converge back to the outcome. Look for dead ends and steps that can be removed. Label every choice at a branch. A flow is a path through the IA already defined, not a separate structure.

## 3E. Storyboard

A flow shows steps; a storyboard adds context and emotion. Use it to catch problems a flow diagram hides.
- Around 5 frames taken from the main flow.
- Each frame: the situation (where, when), what the user does, what they feel, and a simple box for the screen involved.
- Read the emotional arc across frames; where it dips, the design needs work.

## 3F. Sketch and wireframe

### Plan the screens first
For every screen write: name, purpose (what the user accomplishes), primary action, optional notes (secondary actions, "user can skip"). Separate primary-path screens from secondary ones.

### Fidelity levels
- **Low:** fast rough boxes. Question: does this idea make sense?
- **Mid:** aligned, spaced, structured layout with placeholders and clear button positions. Question: is this easy to use?
- **High:** real colors, type and components. Final UI (apply Part 1 here).

Sketch and wireframe: layout, key elements, the primary action, how screens connect. Leave out colors, fonts and polish. Use placeholders labeled "Image" or "Text". Annotate microcopy and small interactions with notes. Connect screens with arrows that show which button leads where. Draw 2–3 variations of a key screen and compare before committing. Start with the screens that serve the main goal; leave login and sign-up for later.

### Wireframe rules
- Every screen has one main goal. Anything that does not support it goes.
- The primary action is obvious.
- Same spacing and patterns across screens.
- Think in flows, not isolated screens.
- Build the main flow first (e-commerce: browse → product → checkout; productivity: create → manage → complete), then secondary paths.
- Iterate quickly. Version 1 is not meant to be perfect.

Mistakes: jumping to high fidelity too soon, overcomplicating layouts, ignoring the primary flow, skipping testing, unclear labels or inconsistent patterns.

## 3G. Usability testing

It answers one question: can someone use this without confusion? It is not a survey, a preference poll or a design presentation. Watch behavior, because people say they like designs they cannot use.

**What to test first:** critical tasks (if these fail the product fails) → complex or confusing areas (multi-input forms, conditional steps) → frequently repeated flows → new or non-standard interactions.

**When:** wireframes (structure, flows, navigation logic), prototypes (interactions, task completion, journey), final UI (label clarity, hierarchy, feedback).

**Moderated vs unmoderated:** moderated lets you ask "what are you thinking here?" and learn more per session, so start there. Unmoderated is faster and gives more users and more natural behavior.

### Plan
- **One test = one main objective**, specific and behavioral: "Check whether a new user can set up X without help".
- **3–5 tasks.** A task states a goal, not instructions. Clear, realistic, open-ended. Wrap it in a short scenario. Wrong: "Tap the Plan tab, then press Create". Right: "You want a plan for this week. Set one up."
- **3–5 participants** uncover most usability issues. Approximate users are better than no test.
- **Setup:** the design, the written tasks, a way to observe (notes, recording). No special lab needed.
- **Script:** short intro, purpose of the session, tasks one at a time.

### Run (30–45 minutes)
1. Welcome. Say there are no right or wrong answers and that the product is being tested, not the person. Ask them to think aloud.
2. Present one task at a time. Do not guide or hint.
3. Observe behavior, not opinions. Your role is to observe, not teach: let the participant struggle a little, because that is where the findings are. Record only with permission.
4. Ask questions only after the task, open-ended: "What were you thinking at this step?" "What made you choose that option?"
5. Repeat for all tasks.
6. Thank the participant.

### What to record
1. Hesitation (pauses, repeated clicks)
2. Errors (misclicks, wrong path, abandoned step)
3. Confusion (expressions, questions, "I'm not sure what to do next")
4. Workarounds (alternate paths)
5. Ignored elements (buttons, links or instructions nobody notices)

### Analyze
Log findings in a table:

| Task | Issue observed | Frequency | Notes |
|---|---|---|---|
| Set up plan | Confused by date picker | 3/5 | Needed extra clicks |

- A problem seen across several users is a pattern. A one-off may not need action.
- Sort issues into navigation, buttons/CTAs, forms/inputs, cognitive load.
- Prioritize: high impact + easy fix → first; high impact + hard fix → plan; low impact → if time allows.
- Check your bias: "I designed it, so it's fine", overvaluing a single comment, misreading hesitation.
- Write each recommendation short and specific, linked to the observed issue. One insight, one action.

### Other methods
- **A/B test:** compare two versions of a label, placement or style. Change one thing at a time.
- **First-click test:** do users find the right action on their first click? For menus, buttons and critical actions.
- **Tree test:** can users find items in the navigation structure without the UI? For multi-level navigation, before visual design.

These complement usability testing; they do not replace it.

## 3H. Metrics

Usability tests show why. Analytics show what happens at scale. Use both: if a test participant struggles at a step and analytics show many users dropping there, the problem is real.

Track: task success rate, time on task, error rate, drop-off/abandonment per step, click and interaction patterns, retention and engagement. Tools: heatmaps, session recordings, funnels.

Where to look in any product: onboarding completion, completion of the core task, the frequent repeated task, navigation paths to key features, clicks on main CTAs.

## 3I. Iterate

Loop: design → test → learn → improve → repeat.
- **Fix** (small adjustment) when the issue is local: a confusing label, spacing, a CTA that is not noticeable.
- **Rethink** (new approach) when the core flow fails: onboarding that confuses most users, navigation people keep misreading, a form people cannot complete.
- Decide by impact (how many users, how critical the task) and effort.
- Start with high-priority issues, keep changes small and testable, re-test quickly, and check that the fix did not create a new problem.
- Log each change: what changed, why, and the result.