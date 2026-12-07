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
4. Build with sections 3-5; pass section 6 before done.

Shared work rules: `AGENTS.md` §3. Companion skills per job: `AGENTS.md` §4.

## 1. Motion level
| Product | Level | Allowed |
|---|---|---|
| POS, ERP, admin, dashboards, data entry, B2B ordering | Functional | Feedback, state changes, layout continuity; short. No scroll theatrics, text effects, or entrances on screens opened many times a day |
| Consumer apps, portals, onboarding | Supportive | Functional + view transitions, list and layout changes, one light entrance per screen |
| Landing, brand, marketing, product showcase | Expressive | Supportive + hero sequences, scroll storytelling, pinned and scrubbed sections, text and SVG effects |

- Level is a ceiling. Whether a point moves at all: `better-motion` (how often it is seen) and the `remove-animations` gate.
- Expressive: a plain fade-up page fails. Functional: put craft into feedback (row sliding to its sorted place, total ticking to its new value, check mark drawing itself).
- Existing motion library, tokens and curves: `better-motion`. Another library than GSAP in the project: keep it and ask before adding GSAP.

## 2. Motion concept (Supportive, Expressive)
Study real motion per `references/ideas.md`, then write and show these four lines before code:
1. Feeling: 2-3 words from the brand, product or content.
2. Signature moment: exactly one per page.
3. Supporting motion: 2-4 quieter motions, repeated consistently.
4. Still: what deliberately does not animate.

| Feeling | Character |
|---|---|
| Calm, premium | Small distances, masked reveals, slow scale settles, generous overlap |
| Energetic, playful | Scale pops, quick sequences |
| Technical, precise | Counting numbers, scramble text, line drawing, grid-aligned movement |
| Bold, editorial | Hard cuts, long type reveals, oversized type, clip and mask wipes, pinned full-screen sections |
| Warm, friendly | Soft scale and fade, rounded movement, light stagger |

The feeling picks the character; durations, eases, scale and distance stay at the `better-motion` values.

## 3. Values and choreography
- Duration, easing, springs, scale, distance, press, enter and exit, transform origin, first-render and reduced-motion fallback: `better-motion` and its reference files.
- Several elements on one event (roles, order, overlap, stagger budget, direction, interruption): `choreograph`.
- Drag, swipe, fling, snap and hold: `gestures`.
- Store every value in the GSAP tokens object (`references/gsap.md`), in seconds.
- Never ship: parallax on every section, scroll-jacking, smooth scroll fighting the user, entrances replaying on re-render or route return, motion that fits any brand.

## 4. GSAP rules
- Install `gsap` (all plugins included), plus `@gsap/react` for React; register plugins once at app level. Free, commercial use included: never generate an `.npmrc` auth token, a private GreenSock registry, or Club GSAP mentions. License: GSAP's "no charge" license, not MIT; it bars use in visual animation builders competing with Webflow.
- Use `autoAlpha` for fades; camelCase properties; documented ease names or `CustomEase` tokens only. Scroll-scrubbed tweens: `ease: "none"`.
- `from()` applies start values immediately: hide in CSS (`visibility: hidden`) and reveal with `autoAlpha`, or use `fromTo()`. Stacked `from()` on one property: `immediateRender: false` on the later ones.
- `clearProps: "all"` when CSS takes over after the animation.
- Sequence with one `stagger` or timeline position parameters, never `delay` or many tweens with manual delays. Open/close pairs: one paused timeline, `play()` and `reverse()`.
- Retrigger mid-flight: `overwrite: "auto"`, so the new tween takes over the running one.
- Reduced motion: wrap motion in `gsap.matchMedia()`; under `(prefers-reduced-motion: reduce)` run the opacity-only fallback `better-motion` and `choreograph` specify. `mm.revert()` on teardown. Never nest `gsap.context()` inside matchMedia.
- Pointer effects (magnetic, cursor follower, tilt): Expressive only, inside `(hover: hover) and (pointer: fine)`.
- React and Next.js: `useGSAP()` instead of `useEffect()`, always with `scope`; wrap event-handler animations in `contextSafe`; never run GSAP during server rendering.
- Other frameworks: `gsap.context(fn, root)` after the DOM exists, selectors scoped to the component root, `ctx.revert()` on teardown.
- ScrollTrigger: put `scrollTrigger` on a timeline or top-level tween, never on a tween inside a timeline. Use `scrub` or `toggleActions`, never both. Animate the pinned element's children, never the pinned element. Call `ScrollTrigger.refresh()` after content, images or fonts change layout. Create triggers in page order or set `refreshPriority`. No `markers` in production. Horizontal scroll tween: `ease: "none"`.
- SplitText: split only what you animate, build the animation inside `onSplit`, keep `aria: "auto"`.
- `ScrollSmoother`: Expressive sites only. `GSDevTools`: development only.

## 5. Performance
- Which properties animate, `will-change`, frame budget and jank diagnosis: `animation-performance`. GSAP names for the composite-only properties: `x`, `y`, `xPercent`, `yPercent`, `scale`, `rotation`, `autoAlpha`.
- GSAP runs on the main thread: motion that plays during navigation, fetching or hydration follows `animation-performance` "Where It Runs".
- `gsap.quickTo()` for values that update on every pointer or scroll event.
- Kill or pause off-screen and finished animations.
- Reduce or drop scroll, pin and text effects on mobile with `matchMedia`.

## 6. Final check
- A concept exists and the motion expresses the brand feeling.
- Exactly one signature moment per page, quieter supporting motion around it.
- Level matches the product type.
- Every animation passes the `remove-animations` gate.
- `better-motion` "Before you finish" table passes; slow-motion replay done with `gsap.globalTimeline.timeScale(0.1)`.
- Groups pass the `choreograph` interruption checks.
- Values come from the tokens.
- Everything scoped and cleaned up on unmount.
- Play-once motion plays once.
- Smooth on a mid-range phone (`animation-performance`).
