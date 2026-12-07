# Part 3A–3F: From problem to product

Order: ideate → organize and choose → information architecture → flows → storyboard → wireframes, then test (`testing.md`). Structure before screens; flows before visuals.

## 3A. Ideate

While generating:
- Quantity first; strong ideas come after the obvious ones.
- Judge nothing until generation ends.
- Build on ideas: combine, tweak, extend.
- Keep the HMW question visible.
- Simple ideas count; more features is not better.

### Brainstorm
1. One goal: the HMW question.
2. Timebox 10–15 minutes, up to 30.
3. Generate freely and capture every idea.
4. Light review: mark similarities and interesting directions; pick no winner yet.

### Techniques
- **Crazy 8s** (variety within a direction): 8 distinct rough ideas, 1 minute each.
- **Brainwriting** (depth): write 1–3 ideas, pass on or revisit, each round extends, 3–5 rounds; never erase. "Start" → "Start + dim screen + audio" → "one-tap routine with auto audio and no choices".
- **Mind map** (organization): goal in the center, categories as branches, specific ideas as sub-branches, short keywords; then find weak and missing areas.
- **SCAMPER** (expand one idea): Substitute, Combine, Adapt, Modify, Put to another use, Eliminate, Reverse; skip letters that yield nothing.
- **Worst possible idea** (break safe thinking): list bad solutions, make them worse, flip each into its opposite.

## 3B. Organize and choose

1. Put all ideas in one place; cluster; remove duplicates and merge overlaps; name each cluster.
2. Place ideas on impact vs effort (matrix in `research.md` 2C).
3. **Select 2–3 directions.** Each solves a core need, is simple and low-friction, and fits the others. State them as "This is what the product will focus on". Named clusters become features or sections.

## 3C. Information architecture

- **Structure:** what exists and how it is grouped.
- **Hierarchy:** what users see and reach first.
- **Navigation:** how users move between parts.

Steps: chosen directions → features needed → group into sections → set hierarchy (primary action reachable from the top level) → draw the tree. Keep the tree shallow with few branches; simplify any part that feels complex.

## 3D. User flows

A flow is a path through the IA, not a separate structure:
1. **Start point / trigger** (opens app, taps notification, enters a feature)
2. **Steps / screens** (each a meaningful interaction)
3. **Decisions / branches**, each choice labeled
4. **End point / outcome**, clear and measurable

Map the main goal first. Keep decisions to 1–2 levels and converge branches back to the outcome. Remove dead ends and removable steps.

## 3E. Storyboard

About 5 frames from the main flow. Each frame: situation (where, when), user action, feeling, a box for the screen. Where the emotional arc dips, rework the design.

## 3F. Sketch and wireframe

### Plan the screens
Per screen: name, purpose, primary action, notes (secondary actions, "user can skip"). Separate primary-path screens from secondary ones.

### Fidelity
- **Low:** rough boxes. Does the idea make sense?
- **Mid:** aligned, spaced layout with placeholders and button positions. Is it easy to use?
- **High:** real colors, type, components; apply Part 1.

Sketch layout, key elements, the primary action and screen connections only; no colors, fonts or polish. Label placeholders "Image" or "Text". Annotate microcopy and small interactions. Draw arrows from each button to the screen it opens. Draw 2–3 variations of a key screen and compare. Start with main-goal screens; login and sign-up last.

### Wireframe rules
- One main goal per screen; remove what does not support it.
- Primary action and spacing: `better-layout`.
- Same patterns across screens.
- Build the main flow first (e-commerce: browse → product → checkout; productivity: create → manage → complete), then secondary paths.
- Version 1 is a draft; iterate fast.

Check for: high fidelity too soon, overcomplicated layouts, ignored primary flow, skipped testing, unclear labels, inconsistent patterns.
