# Design direction: questions and references

Use before a new product, a new set of screens, or an overhaul. Skip for a small change to an existing screen.

## Design questions

Skip any question the `product-spec` decision interview, the DBD or the conversation already answers.

**Format:** the decision in plain words; 2–4 options, each with what it means; your recommendation first with the reason; the default if skipped. Use the `ask` tool; without it, number questions so the user can reply "1a, 2b" or "go with your recommendations". At most 5 questions per round.

1. **Direction:** 2–3 visual directions that differ (dense and utilitarian; calm and spacious; bold and branded), each one line tied to a reference; recommend one.
2. **References:** apps or sites they like and dislike; ask for screenshots.
3. **Brand:** existing colors, fonts, logo, design system.
4. **Device and setting:** device first; where used (counter, warehouse, desk, on the move).
5. **Density:** compact (trained daily users) or comfortable (occasional users).
6. **Theme:** light, dark or both.
7. **Existing work:** what must stay, what they are unhappy with.

Preference hurts usability (low-contrast text, a trend that misfits users, several primary actions): say so, show the alternative, recommend it.

"You decide" or nobody answers: take your recommendations and record them in the DBD as assumptions.

## References

Gather 3–5 references for the main screens and flows.

### Sources, in order
1. **From the user:** screenshots, links, competitor names, brands. These outrank everything else.
2. **Connected tools:** Mobbin (`search_screens`, `search_flows`, `search_sections`), Doop (`search_inspiration`, `view_website`), 21st (components). Open real products in the browser.
3. **Web search** for how leading products of this type handle the screen.
4. **None available:** say so in one line, ask for 2–3 screenshots of apps they like, continue from Part 1 meanwhile, and note it in `VERIFICATION.md`.

### Source per job

| Source | Examples | Use for | Never use for |
|---|---|---|---|
| Shipped products | Mobbin, Page Flows, the competitor's app | Flows, navigation, screen patterns, states, user expectations | Copying a layout whole |
| Component libraries | 21st.dev, shadcn/ui, Radix | Accessible components to install and re-theme to the project tokens | Deciding the look |
| Concept and mood | Pinterest, Dribbble, Behance | Color, type, mood | Flows and usability (untested concept work) |
| Award showcases | Awwwards, Godly, Land-book, Lapa Ninja | Landing, brand, marketing pages | Operational tools, dashboards, forms |
| Platform guidelines | Apple HIG, Material Design 3, GOV.UK Design System, Nielsen Norman Group | Platform conventions, proven patterns | Brand personality |

Design a POS, ERP screen or B2B portal from shipped products of the same kind, never from award sites.

### Use each reference
In one or two lines each: what works and its cause (layout, hierarchy, spacing, color, wording, interaction); the principle underneath; how it applies to this product's brand, content and users. For competitors, check layout, navigation, button placement, forms and flows; note what confuses as well as what works.

- Never copy a design pixel for pixel; never reuse another product's logo, illustrations, photos or text. Take the pattern and the reason, build it in this product's system.
- Packaging, menus, signage and print count as references for hierarchy and spacing.
- Precedence: Part 1 rules → shipped-product patterns → concept shots → trends. A reference that breaks a Part 1 rule loses.
- Record each reference in the DBD (`docs/DESIGN.md`) §1 Direction: source, what was taken, why.
