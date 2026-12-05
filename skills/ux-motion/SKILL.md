---
name: "ux-motion"
description: "Companion to ux-ui. Use when a frontend should feel better or more distinctive: motion concepts, animation, transitions, micro-interactions, scroll effects, hero or page motion, motion audits, and all GSAP code."
---

# UX motion with GSAP

This skill is the motion layer on top of `ux-ui`. `ux-ui` makes a screen clear and usable; this makes it feel alive, continuous and unmistakably this product. GSAP is the animation library for all of it.

Your job has two halves:
1. **Be the motion designer.** Propose the right motion for this product, with real ideas, not a default fade.
2. **Be the GSAP engineer.** Build it correctly, accessibly and without jank.

The user will not specify animations. Decide the level (section 1), form a concept (section 2), pick ideas (section 3), then build (sections 6 and 7). Do not ask the user to specify animations; that is your job. Do ask them to choose a direction: for a new product, a new set of screens or a motion overhaul, present the motion level you recommend and two or three concept directions (section 2) that differ in feeling, with your recommendation and the reason, and build the one they pick. Use the interactive multiple-choice tool when one is available. If they say "you decide", or no one is there to answer, take your recommendation and say what you chose. For a small change, just build it and say in a few lines what you added and why.

When the request is to scan, audit, improve or add motion across an existing project, or `ux-ui` Overhaul mode reaches its motion layer, follow **section 10, Motion overhaul mode**, in full.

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

## 1. Set the motion level

| Product type | Level | What that means |
|---|---|---|
| Operational tools: POS, ERP screens, admin, dashboards, data entry, B2B ordering | **Functional** | Feedback, state changes and layout continuity. Short. No scroll theatrics or text effects, and no entrance animation on screens opened many times a day. |
| Consumer apps, portals, onboarding flows | **Supportive** | Functional motion, plus view transitions, list and layout changes, and one light entrance per screen. |
| Landing pages, brand and marketing sites, product showcases | **Expressive** | Everything above, plus hero sequences, scroll storytelling, pinned and scrubbed sections, text and SVG effects. |

The level sets the ceiling, not the amount. **Functional does not mean little:** every interaction, state change and layout change in the product gets its motion; only spectacle is excluded. **Within the level, aim high.** At Expressive, a plain fade-up page is a failure of ambition. At Functional, creativity goes into craft: the row that slides into its sorted position, the total that counts to its new value, the check mark that draws itself.

If the project already has a deliberate motion style or motion tokens, extend them. Scattered CSS transitions with different durations are not a style; replace them with one token set. Missing motion in an existing build is a gap, not a decision. If it uses another animation library, say so and ask before adding GSAP beside it.

## 2. Form a motion concept before writing code

For anything at Supportive or Expressive level, write this first (four lines, shown to the user):

1. **Feeling:** two or three words taken from the brand, product or content (for example "calm, precise, premium").
2. **Signature moment:** the one piece of motion people will remember. One per page.
3. **Supporting motion:** two to four quieter motions that repeat consistently.
4. **What stays still:** what deliberately does not animate.

Then build it. When the user asks for ideas or options, give two or three concepts that differ in feeling, not in detail, and recommend one.

### Translate the feeling into motion

| Feeling | Duration | Ease | Character |
|---|---|---|---|
| Calm, premium, luxurious | Long: 0.6–0.9 for hero, 0.3–0.4 for UI | `power3.out`, `expo.out` | Small distances, masked reveals, slow scale settles, generous overlap, no bounce |
| Energetic, playful, youthful | Short: 0.2–0.4 | `back.out(1.7)`, `power2.out` | Scale pops, varied stagger origins, overshoot, quick sequences |
| Technical, precise, data-driven | Short: 0.15–0.3 | `power2.out`, `"none"` for scrubs | Counting numbers, scramble text, line drawing, grid-aligned movement |
| Bold, editorial, fashion | Mixed: hard cuts with long type reveals | `power4.inOut`, `expo.inOut` | Oversized type, clip and mask wipes, pinned full-screen sections |
| Warm, friendly, approachable | Medium: 0.3–0.5 | `power2.out`, gentle `back.out(1.2)` | Soft scale and fade, rounded movement, light stagger |

### Motion references

At Supportive and Expressive level, look at real motion before forming the concept, using the same order as `ux-ui` (what the user gives you, connected tools, web search).

- **Where:** Awwwards and Godly for site-level motion; the GSAP showcase and demos (https://gsap.com/showcase, https://demos.gsap.com) for what the library does well; Codrops for individual effects; Mobbin's animations for how shipped apps move; prompt and template libraries such as MotionSites for animated hero sections.
- **How:** name what the motion does (which of the six jobs), its timing and its ease, then rebuild the principle in GSAP with this product's tokens. Many templates and prompt libraries are written for other animation libraries; take the idea, not the code.
- **Check before adopting:** does it fit the motion level, does it stay smooth on a phone, and does the content still work with reduced motion on? Showcase sites are built to impress on a fast desktop, and most of what they show is too much for a product people use every day.

## 3. Idea bank: situation → design → GSAP tool

Pick from here, combine, and adapt to the feeling. Level in brackets: F = Functional, S = Supportive, E = Expressive.

**First impression**
- Hero headline revealed line by line from behind a mask, then subline, then CTA [E] → `SplitText` with `mask: "lines"`, timeline
- Hero image or product settling from slightly enlarged to rest while text arrives [E] → timeline, `scale`
- Loader that hands off into the hero as one continuous sequence [E] → one master timeline
- Words or letters assembling for a short tagline [E] → `SplitText` chars, `ScrambleText` for a technical feel

**Scrolling**
- Sections and cards arriving in reading order as they enter view [S, E] → `ScrollTrigger.batch`
- A pinned story: the section holds while steps, images or features change with scroll [E] → pinned timeline, `scrub`, `snap: "labels"`
- Product showcase: product stays centered and rotates, scales or changes while features scrub past [E] → pinned timeline
- Horizontal gallery driven by vertical scroll [E] → pin + `containerAnimation`
- Depth: foreground and background layers moving at slightly different rates [E] → `yPercent` with `scrub`, small values
- Illustrations or dividers drawing themselves as they appear [E] → `DrawSVG` with `scrub`
- Progress bar for long pages or multi-step flows [S, E] → `scaleX` with `scrub`
- Header that hides on scroll down and returns on scroll up [S, E] → `ScrollTrigger` direction
- Statistics counting up when they enter view [F, S, E] → tween a number with `snap`

**Navigation and structure**
- Active tab or menu indicator sliding to the new item [F, S, E] → `Flip` or an `x` tween
- Menu icon morphing into a close icon [S, E] → `MorphSVG`
- Full-screen menu opening with staggered links [E] → timeline, reversed to close
- Step and page transitions that move along the direction of travel: forward slides one way, back the other [S, E] → timeline
- Smooth jump to a section [S, E] → `ScrollToPlugin`

**Lists, grids and layout**
- Filtering, sorting or reordering where items glide to their new places [F, S, E] → `Flip`
- A card expanding into its detail view, so the tapped thing becomes the opened thing [S, E] → `Flip`
- Accordion and expandable rows opening smoothly [F, S, E] → `height: "auto"` tween or `Flip`
- Item flying into the cart, cart badge popping [S, E] → `Flip.fit` or `MotionPath`, `scale`
- Swipeable carousel with momentum and snap [S, E] → `Draggable` + `InertiaPlugin`

**Feedback**
- Button press depth [F, S, E] → `scale: 0.97`, 0.1s, yoyo
- Success check mark drawing itself [F, S, E] → `DrawSVG`
- Invalid field giving a short, small shake [F, S, E] → `x` keyframes, about 0.3s total
- Value changes that tick to the new number instead of jumping [F, S, E] → number tween with `snap`
- Toasts and banners sliding in and leaving faster than they came [F, S, E] → timeline
- Skeleton shimmer while loading [F, S, E] → looping `xPercent`, `ease: "none"`

**Pointer and play (desktop, Expressive only)**
- Magnetic buttons and custom cursor follower → `gsap.quickTo`, inside a `(pointer: fine)` media query
- Tilt or parallax on hover for cards → `quickTo` on `rotationX` / `rotationY`
- Endless logo or text marquee that pauses on hover → looping timeline, `ease: "none"`

## 4. Timing and easing defaults

GSAP durations are in seconds. Use the concept's feeling to move within these ranges.

| Motion | Duration | Ease |
|---|---|---|
| Press, toggle, checkbox, hover feedback | 0.1–0.15 | `power1.out` |
| Tooltip, dropdown, small popover | 0.15–0.2 | `power2.out` |
| Modal, drawer, card expanding, tab or step change | 0.25–0.35 | `power2.out` |
| Section or page reveal | 0.4–0.6 | `power3.out` |
| Hero and signature moments | 0.6–1.2 per element, overlapped | `power3.out`, `expo.out` |
| Bounce or elastic | 0.8–1.2, playful brands only | `back.out(1.7)`, `elastic.out(1, 0.3)` |

Rules:
- **Ordinary UI motion sits between 0.1 and 0.5 seconds.** Find the shortest duration that is not jarring. Only signature moments run longer.
- **Entering eases out, leaving eases in, moving between two on-screen places uses `.inOut`, scroll-scrubbed motion uses `"none"`.**
- **Exits are shorter than entrances**, roughly two thirds.
- **Bigger elements and longer distances take longer.**
- **Reveal distance 16–24px** for UI; larger only inside masks or signature moments.
- **Stagger 0.03–0.08s per item, whole sequence under about 0.5s.** For long lists use `stagger: { amount: 0.4 }`.
- **Overlap, don't queue.** Sequences where each element waits for the previous one to finish feel slow; start the next one before the last ends.
- **Never block input.** Use `overwrite: "auto"` so new tweens take over cleanly.

## 5. What makes motion look generic or cheap

- Every section doing the same fade-up on scroll.
- One-second durations on ordinary UI.
- Animating everything, so nothing stands out.
- Bounce or elastic on serious products.
- Parallax on everything, scroll-jacking, or smooth-scroll fighting the user's scrolling.
- Loops next to content people need to read.
- Entrances replaying on every re-render, route return or data refresh.
- Entrances with no exits.
- Layout shifting while things animate in.
- Motion with no relation to the brand: the same animation would fit any site.

## 6. Building it: GSAP rules

### Install and license
```bash
npm install gsap            # every plugin is in this package
npm install @gsap/react     # React only
```
GSAP v3 and all plugins are free, including commercial use. Never generate an `.npmrc` auth token, point to a private GreenSock registry, or mention Club GSAP; those are outdated. The licence is GSAP's own "no charge" licence, not MIT, and restricts use inside visual animation-builder tools that compete with Webflow: https://gsap.com/standard-license

### Register plugins once, at app level
```js
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Flip } from "gsap/Flip";
gsap.registerPlugin(ScrollTrigger, Flip);
```

### Motion tokens
```js
export const motion = {
  fast: 0.12, base: 0.25, slow: 0.5, hero: 0.9,
  enter: "power2.out", exit: "power2.in", move: "power2.inOut",
};
gsap.defaults({ duration: motion.base, ease: motion.enter });
```
Set the values from the concept's feeling and use them everywhere.

### Core
- `gsap.to()` animates to values, `gsap.from()` from values to the current state, `gsap.fromTo()` sets both, `gsap.set()` applies instantly. All return an instance with `play()`, `pause()`, `reverse()`, `restart()`, `progress()`, `kill()`.
- Animate **transforms and opacity**: `x`, `y`, `xPercent`, `yPercent`, `scale`, `rotation`. Not `width`, `height`, `top`, `left`, `margin`, `padding` for movement.
- **`autoAlpha`** instead of `opacity`: at 0 it also sets `visibility: hidden`.
- camelCase property names, documented ease names only. Relative values: `"+=20"`, `"-=20"`.
- Function values run per target: `x: (i) => i * 40`.
- `from()` applies its start values immediately. To avoid a flash of unstyled content, hide in CSS (`visibility: hidden`) and reveal with `autoAlpha`, or use `fromTo()`. When stacking `from()` tweens on the same property, set `immediateRender: false` on later ones.
- `clearProps: "all"` when CSS should take over after the animation.
- Keyframes for multi-step motion on one element: `gsap.to(el, { keyframes: { x: [0, -6, 6, -4, 4, 0] }, duration: 0.3 })`.
- `stagger` accepts a number or `{ each, amount, from: "start" | "center" | "end" | "edges" | "random", grid, ease }`.

### Timelines: sequence with position, never with delay
```js
const tl = gsap.timeline({ defaults: { duration: 0.8, ease: "power3.out" } });
tl.from(".hero-img",   { scale: 1.1, autoAlpha: 0, duration: 1.2 })
  .from(".hero-title", { autoAlpha: 0, y: 24 }, "-=0.8")   // overlap
  .from(".hero-sub",   { autoAlpha: 0, y: 16 }, "<0.15")   // 0.15s after previous starts
  .from(".hero-cta",   { autoAlpha: 0, y: 12 }, "<0.1");
```
Position parameter: a number is absolute time; `"+=0.5"` and `"-=0.2"` are relative to the end; `"<"` is the previous start and `">"` its end; `"label+=0.3"` is relative to a label added with `addLabel()`. Timelines nest with `master.add(child)`. Build open/close pairs as one paused timeline and call `play()` and `reverse()`.

### Reduced motion and breakpoints
Always handle `prefers-reduced-motion`: show the final state, skip the movement.
```js
const mm = gsap.matchMedia();
mm.add(
  { reduce: "(prefers-reduced-motion: reduce)", desktop: "(min-width: 800px)", fine: "(pointer: fine)" },
  (ctx) => {
    const { reduce, desktop } = ctx.conditions;
    if (reduce) { gsap.set(".reveal", { autoAlpha: 1, y: 0 }); return; }
    gsap.from(".reveal", { autoAlpha: 0, y: desktop ? 24 : 16, stagger: 0.06 });
  }
);
// mm.revert() on teardown. Do not nest gsap.context() inside matchMedia.
```

### React and Next.js
```jsx
"use client";
import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
gsap.registerPlugin(useGSAP);

export function Panel() {
  const root = useRef(null);
  const { contextSafe } = useGSAP(() => {
    gsap.from(".item", { autoAlpha: 0, y: 16, stagger: 0.05 });
  }, { scope: root });                       // scoped selectors, automatic cleanup

  const onPress = contextSafe(() => {
    gsap.to(".cta", { scale: 0.97, duration: 0.1, yoyo: true, repeat: 1 });
  });
  return <div ref={root}>{/* .item, .cta */}</div>;
}
```
- `useGSAP()` instead of `useEffect()`. Always pass `scope`.
- Animations created in event handlers must be wrapped in `contextSafe`.
- Config object: `{ scope, dependencies: [x], revertOnUpdate: true }`.
- Never run GSAP during server rendering.

### Vue, Nuxt, Svelte, vanilla
After mount: `const ctx = gsap.context(() => { ... }, rootEl)`. On unmount: `ctx.revert()`. Three rules everywhere: create after the DOM exists, scope selectors to the component root, revert on teardown.

### ScrollTrigger
Config: `trigger`, `start` and `end` as `"triggerPosition viewportPosition"` (for example `"top 80%"`, `"bottom top"`, `"+=1000"`), `scrub` (`true` or seconds of catch-up), `pin`, `snap`, `once`, `toggleActions` (four actions for enter, leave, enter back, leave back; default `"play none none none"`), `toggleClass`, `markers` (development only), callbacks `onEnter`, `onLeave`, `onUpdate`.

Rules:
- `scrollTrigger` goes on the timeline or a top-level tween, never on a tween inside a timeline.
- `scrub` or `toggleActions`, not both.
- Do not animate the pinned element itself; animate its children.
- `ScrollTrigger.refresh()` after content, images or fonts change the layout.
- Create triggers in page order, or set `refreshPriority`.
- No `markers` in production.

## 7. Patterns

**Batch reveal for lists and grids**
```js
gsap.set(".card", { autoAlpha: 0, y: 20 });
ScrollTrigger.batch(".card", {
  start: "top 85%", once: true,
  onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, stagger: 0.06, overwrite: true }),
});
```

**Pinned story with snapping steps**
```js
const tl = gsap.timeline({
  scrollTrigger: { trigger: ".story", start: "top top", end: "+=2400", pin: true, scrub: 1, snap: "labels" },
});
tl.addLabel("one").to(".step-1", { autoAlpha: 0 }).from(".step-2", { autoAlpha: 0, y: 40 }, "<")
  .addLabel("two").to(".step-2", { autoAlpha: 0 }).from(".step-3", { autoAlpha: 0, y: 40 }, "<")
  .addLabel("three");
```

**Horizontal gallery on vertical scroll**
```js
const track = document.querySelector(".track");
const dist = () => track.scrollWidth - window.innerWidth;
const scrollTween = gsap.to(track, {
  x: () => -dist(), ease: "none",                       // ease must be "none"
  scrollTrigger: { trigger: ".gallery", pin: true, scrub: 1, end: () => "+=" + dist(), invalidateOnRefresh: true },
});
// animate items inside it: scrollTrigger: { containerAnimation: scrollTween, trigger: item, start: "left 80%" }
```

**Masked headline reveal**
```js
SplitText.create(".headline", {
  type: "lines", mask: "lines", autoSplit: true,
  onSplit: (self) => gsap.from(self.lines, { yPercent: 100, stagger: 0.08, duration: 0.9, ease: "power3.out" }),
});
```
Split only what you animate, build the animation inside `onSplit`, keep the default `aria: "auto"`.

**Layout change (filter, sort, expand, move)**
```js
const state = Flip.getState(".item");
// change the DOM or classes here
Flip.from(state, { duration: 0.4, ease: "power2.inOut", stagger: 0.03, absolute: true });
```

**Count up**
```js
const n = { v: 0 };
gsap.to(n, {
  v: 1280, duration: 1.2, ease: "power1.out", snap: { v: 1 },
  onUpdate: () => (el.textContent = n.v.toLocaleString()),
  scrollTrigger: { trigger: el, start: "top 85%", once: true },
});
```

**Header hides on scroll down, returns on scroll up**
```js
const hide = gsap.to(".header", { yPercent: -100, duration: 0.2, paused: true });
ScrollTrigger.create({ start: "top top", end: "max", onUpdate: (s) => (s.direction === 1 ? hide.play() : hide.reverse()) });
```

**Pointer follower or magnetic element (desktop only)**
```js
const xTo = gsap.quickTo(".cursor", "x", { duration: 0.4, ease: "power3" });
const yTo = gsap.quickTo(".cursor", "y", { duration: 0.4, ease: "power3" });
window.addEventListener("pointermove", (e) => { xTo(e.clientX); yTo(e.clientY); });
```

**SVG**
```js
gsap.from(".check path", { drawSVG: 0, duration: 0.4 });                 // draw a stroke (needs a visible stroke)
gsap.to("#menu", { morphSVG: "#close", duration: 0.3 });                 // morph one shape into another
gsap.to("#dot", { motionPath: { path: "#route", align: "#route", alignOrigin: [0.5, 0.5], autoRotate: true }, duration: 3 });
```

**Other plugins**
```js
gsap.to(window, { duration: 0.6, scrollTo: { y: "#pricing", offsetY: 80 } });          // ScrollToPlugin
gsap.to(".code", { duration: 1, scrambleText: { text: "READY", chars: "upperCase" } }); // ScrambleTextPlugin
Draggable.create(".slider", { type: "x", bounds: ".viewport", inertia: true });        // Draggable + InertiaPlugin
Observer.create({ target: window, type: "wheel,touch", onUp: prev, onDown: next, tolerance: 10 });
ScrollSmoother.create({ smooth: 1, effects: true });   // needs #smooth-wrapper > #smooth-content; Expressive sites only
```
`CustomEase.create("brand", ".17,.67,.83,.67")` for a signature curve. `GSDevTools` is development only.

**Utilities** (`gsap.utils`): `toArray`, `selector(scope)`, `clamp`, `mapRange`, `normalize`, `interpolate`, `snap`, `random`, `shuffle`, `wrap`, `wrapYoyo`, `distribute`, `pipe`.

## 8. Performance

- Transforms and opacity only.
- `will-change: transform` only on elements that actually animate.
- One `stagger` instead of many tweens with manual delays.
- `gsap.quickTo()` for values that update constantly.
- Animate what is visible; do not run hundreds of tweens at once.
- Kill or pause off-screen and finished animations.
- Test scroll, pin and text effects on a low-end phone; reduce or drop them on mobile with `matchMedia`.

## 9. Final check before delivering motion

- Is there a concept, and does the motion express the brand's feeling instead of a default?
- Is there exactly one signature moment per page, with quieter supporting motion around it?
- Does every animation give feedback, show continuity, set hierarchy, orient, cover waiting, or carry personality?
- Is the level right for the product type?
- Are durations and eases from one token set?
- Do exits exist, shorter than entrances?
- Can the user click, type and scroll while things move?
- With reduced motion on, is all content visible and usable?
- Is everything scoped and cleaned up on unmount?
- Does anything replay that should play once?
- Is it smooth on a phone?

## 10. Motion overhaul mode

For any request to scan, audit, improve or add motion across existing work.

### Mandate

- The goal is that **every interaction point in the product has had a motion decision**, not that a few animations were added.
- Existing animations are drafts. Absence of motion is a gap to fill.
- Do not stop after the landing page or the first screen. Cover the product.

### Step 1: Inventory every motion point

Use the `ux-audit.md` ledger from `ux-ui` if it exists; otherwise enumerate every screen from the router and file tree. For each screen list:
- **Interactive elements:** buttons, links, toggles, inputs, tabs, menus
- **State changes:** loading to loaded, empty to filled, validation, error, success
- **Things that appear and disappear:** modals, drawers, dropdowns, tooltips, toasts, accordions
- **Layout changes:** items added, removed, reordered, filtered, sorted, expanded
- **Navigation:** route, tab and step changes
- **Values that change:** totals, counts, badges, progress
- **Entrances and scroll** (Supportive and Expressive levels)

Also search the codebase for every existing animation and CSS transition and record its duration and ease.

### Step 2: Set the level and the concept once

Sections 1 and 2, for the whole product, so every screen shares one feeling and one token set.

### Step 3: Decide for every point

For each inventoried point choose the motion from the idea bank and timing table, or record "none" with the reason. Write the decision in the ledger. No point is left undecided.

### Step 4: Build the system first

Create the tokens file and a small set of shared helpers or hooks (for example: press feedback, reveal, modal or drawer timeline, list change with Flip, number change). Every screen uses these, so the motion is identical everywhere. Replace ad-hoc transitions with them.

### Step 5: Apply to every screen

Work through the ledger and mark each row done. Do not pause partway to ask whether to continue. If context runs short, save the ledger and resume from it.

### Step 6: Verify and report

- Run the final check (section 9) on every screen.
- Test with reduced motion on.
- Search for durations and eases still hard-coded outside the tokens and fix them.
- Confirm cleanup on unmount everywhere, and that the build passes.
- Report with counts: motion points inventoried, animated, deliberately left still, and helpers created.

## References

- GSAP docs: https://gsap.com/docs/v3
- Eases and visualizer: https://gsap.com/docs/v3/Eases
- React guide: https://gsap.com/resources/React
- Plugins: https://gsap.com/docs/v3/Plugins
- Demos and starter templates: https://demos.gsap.com/
- Source: https://github.com/greensock/gsap
- Official GSAP AI skills (MIT). The GSAP rules here are condensed from them; consult them for every option of each plugin: https://github.com/greensock/gsap-skills
- Animation duration (Nielsen Norman Group): https://www.nngroup.com/articles/animation-duration
- Choosing easing (web.dev): https://web.dev/articles/choosing-the-right-easing