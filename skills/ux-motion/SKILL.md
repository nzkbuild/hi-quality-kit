---
name: "ux-motion"
description: "Motion layer after ux-ui: sets the motion level and concept, then builds transitions, micro-interactions, scroll and hero motion in GSAP. Use when adding or auditing motion, writing any GSAP code, or when a screen feels stiff or generic."
---

# UX motion (GSAP)

Motion layer on top of `ux-ui`, built in GSAP. You choose the motion; never ask the user to specify it.

- `references/ideas.md`: read when forming a concept or choosing motion for a point.
- `references/gsap.md`: read before writing GSAP code.
- `references/overhaul.md`: follow in full for any scan, audit, improve or add-motion request across a project, or when `ux-ui` Overhaul mode reaches motion.

## Flow
1. Set the level (section 1). Supportive or Expressive: write the concept (section 2).
2. New product, new screen set or overhaul: present the recommended level and 2-3 concepts differing in feeling, with your pick and reason (multiple-choice tool when available); build the chosen one. "You decide" or no answer: build your pick and say so.
3. Small change: build it; report in a few lines what you added and why.
4. Build with sections 3-6; pass section 7 before done.

Shared work rules: `AGENTS.md` §3. Companion skills per job: `AGENTS.md` §4.

## 1. Motion level
| Product | Level | Allowed |
|---|---|---|
| POS, ERP, admin, dashboards, data entry, B2B ordering | Functional | Feedback, state changes, layout continuity; short. No scroll theatrics, text effects, or entrances on screens opened many times a day |
| Consumer apps, portals, onboarding | Supportive | Functional + view transitions, list and layout changes, one light entrance per screen |
| Landing, brand, marketing, product showcase | Expressive | Supportive + hero sequences, scroll storytelling, pinned and scrubbed sections, text and SVG effects |

- Level is a ceiling. Every interaction, state change and layout change gets motion at every level; Functional excludes only spectacle.
- Expressive: a plain fade-up page fails. Functional: put craft into feedback (row sliding to its sorted place, total counting to its new value, check mark drawing itself).
- Deliberate existing motion style or tokens: extend them. Scattered CSS transitions with mixed durations: replace with one token set. Missing motion is a gap.
- Project uses another animation library: say so and ask before adding GSAP.

## 2. Motion concept (Supportive, Expressive)
Write and show these four lines before code:
1. Feeling: 2-3 words from the brand, product or content.
2. Signature moment: exactly one per page.
3. Supporting motion: 2-4 quieter motions, repeated consistently.
4. Still: what deliberately does not animate.

Asked for ideas: give 2-3 concepts that differ in feeling, recommend one. Before the concept, study real motion per `references/ideas.md`.

| Feeling | Duration (s) | Ease | Character |
|---|---|---|---|
| Calm, premium | Hero 0.6-0.9, UI 0.3-0.4 | `power3.out`, `expo.out` | Small distances, masked reveals, slow scale settles, generous overlap, no bounce |
| Energetic, playful | 0.2-0.4 | `back.out(1.7)`, `power2.out` | Scale pops, varied stagger origins, overshoot, quick sequences |
| Technical, precise | 0.15-0.3 | `power2.out`, `"none"` for scrubs | Counting numbers, scramble text, line drawing, grid-aligned movement |
| Bold, editorial | Hard cuts + long type reveals | `power4.inOut`, `expo.inOut` | Oversized type, clip and mask wipes, pinned full-screen sections |
| Warm, friendly | 0.3-0.5 | `power2.out`, `back.out(1.2)` | Soft scale and fade, rounded movement, light stagger |

## 3. Timing and easing
| Motion | Duration (s) | Ease |
|---|---|---|
| Press, toggle, checkbox, hover | 0.1-0.15 | `power1.out` |
| Tooltip, dropdown, small popover | 0.15-0.2 | `power2.out` |
| Modal, drawer, card expand, tab or step change | 0.25-0.35 | `power2.out` |
| Section or page reveal | 0.4-0.6 | `power3.out` |
| Hero, signature moment | 0.6-1.2 per element, overlapped | `power3.out`, `expo.out` |
| Bounce, elastic (playful brands only) | 0.8-1.2 | `back.out(1.7)`, `elastic.out(1, 0.3)` |

- Ordinary UI: 0.1-0.5s, the shortest that is not jarring. Only signature moments run longer.
- Entering: `.out`. Leaving: `.in`. Moving between two on-screen places: `.inOut`. Scroll-scrubbed: `"none"`.
- Exits take about two thirds of the entrance duration.
- Bigger elements and longer distances: longer duration.
- Reveal distance 16-24px for UI; larger only inside masks or signature moments.
- Stagger 0.03-0.08s per item, whole sequence under 0.5s; long lists: `stagger: { amount: 0.4 }`.
- Overlap sequences: start the next element before the previous ends.
- Input stays live during motion: set `overwrite: "auto"`.
- Durations and eases come only from the tokens file.

## 4. Cheap motion: never ship
Same fade-up on every section. 1s durations on ordinary UI. Everything animated. Bounce or elastic on serious products. Parallax everywhere, scroll-jacking, smooth-scroll fighting the user. Loops beside content people read. Entrances replaying on re-render, route return or data refresh. Entrances without exits. Layout shift while animating. Motion that would fit any brand.

## 5. GSAP rules
- Install `gsap` (all plugins included), plus `@gsap/react` for React; register plugins once at app level. Free, commercial use included: never generate an `.npmrc` auth token, a private GreenSock registry, or Club GSAP mentions. License: GSAP's "no charge" license, not MIT; it bars use in visual animation builders competing with Webflow.
- Use `autoAlpha` for fades; camelCase properties; documented ease names only.
- `from()` applies start values immediately: hide in CSS (`visibility: hidden`) and reveal with `autoAlpha`, or use `fromTo()`. Stacked `from()` on one property: `immediateRender: false` on the later ones.
- `clearProps: "all"` when CSS takes over after the animation.
- Sequence with timeline position parameters, never `delay`. Open/close pairs: one paused timeline, `play()` and `reverse()`.
- Reduced motion: wrap motion in `gsap.matchMedia()`; under `(prefers-reduced-motion: reduce)` set the final state and skip movement. `mm.revert()` on teardown. Never nest `gsap.context()` inside matchMedia.
- Pointer effects (magnetic, cursor follower, tilt): Expressive only, inside `(pointer: fine)`.
- React and Next.js: `useGSAP()` instead of `useEffect()`, always with `scope`; wrap event-handler animations in `contextSafe`; never run GSAP during server rendering.
- Other frameworks: `gsap.context(fn, root)` after the DOM exists, selectors scoped to the component root, `ctx.revert()` on teardown.
- ScrollTrigger: put `scrollTrigger` on a timeline or top-level tween, never on a tween inside a timeline. Use `scrub` or `toggleActions`, never both. Animate the pinned element's children, never the pinned element. Call `ScrollTrigger.refresh()` after content, images or fonts change layout. Create triggers in page order or set `refreshPriority`. No `markers` in production. Horizontal scroll tween: `ease: "none"`.
- SplitText: split only what you animate, build the animation inside `onSplit`, keep `aria: "auto"`.
- `ScrollSmoother`: Expressive sites only. `GSDevTools`: development only.

## 6. Performance
- Animate only transforms and opacity (`x`, `y`, `xPercent`, `yPercent`, `scale`, `rotation`, `autoAlpha`); never `width`, `height`, `top`, `left`, `margin` or `padding` for movement.
- `will-change: transform` only on elements that animate.
- One `stagger`, never many tweens with manual delays.
- `gsap.quickTo()` for values that update constantly.
- Animate only what is visible; never hundreds of tweens at once.
- Kill or pause off-screen and finished animations.
- Test scroll, pin and text effects on a low-end phone; reduce or drop them on mobile with `matchMedia`.

## 7. Final check
- A concept exists and the motion expresses the brand feeling.
- Exactly one signature moment per page, quieter supporting motion around it.
- Every animation does a job: feedback, continuity, hierarchy, orientation, covering a wait, or personality.
- Level matches the product type.
- Durations and eases come from the tokens.
- Exits exist and are shorter than entrances.
- Click, type and scroll work while things move.
- Reduced motion on: all content visible and usable.
- Everything scoped and cleaned up on unmount.
- Play-once motion plays once.
- Smooth on a phone.
