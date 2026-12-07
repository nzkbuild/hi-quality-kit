# GSAP recipes

Hard rules live in SKILL.md section 5. This file holds setup code, API shapes and patterns.

## Install and register
```bash
npm install gsap            # every plugin is in this package
npm install @gsap/react     # React only
```
License text: https://gsap.com/standard-license
```js
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Flip } from "gsap/Flip";
gsap.registerPlugin(ScrollTrigger, Flip);   // once, at app level
```

## Motion tokens
```js
export const motion = {
  fast: 0.12, base: 0.25, slow: 0.5, hero: 0.9,
  enter: "power2.out", exit: "power2.in", move: "power2.inOut",
};
gsap.defaults({ duration: motion.base, ease: motion.enter });
```
Set the values from the concept's feeling; every animation reads them.

## Core API
- `gsap.to()` animates to values; `gsap.from()` from values to the current state; `gsap.fromTo()` sets both; `gsap.set()` applies instantly. Each returns an instance with `play()`, `pause()`, `reverse()`, `restart()`, `progress()`, `kill()`.
- Relative values: `"+=20"`, `"-=20"`. Function values run per target: `x: (i) => i * 40`.
- Keyframes on one element: `gsap.to(el, { keyframes: { x: [0, -6, 6, -4, 4, 0] }, duration: 0.3 })`.
- `stagger`: a number or `{ each, amount, from: "start" | "center" | "end" | "edges" | "random", grid, ease }`.

## Timelines
```js
const tl = gsap.timeline({ defaults: { duration: 0.8, ease: "power3.out" } });
tl.from(".hero-img",   { scale: 1.1, autoAlpha: 0, duration: 1.2 })
  .from(".hero-title", { autoAlpha: 0, y: 24 }, "-=0.8")   // overlap
  .from(".hero-sub",   { autoAlpha: 0, y: 16 }, "<0.15")   // 0.15s after previous starts
  .from(".hero-cta",   { autoAlpha: 0, y: 12 }, "<0.1");
```
Position parameter: number = absolute time; `"+=0.5"` / `"-=0.2"` relative to the end; `"<"` previous start, `">"` previous end; `"label+=0.3"` relative to an `addLabel()` label. Nest with `master.add(child)`.

## Reduced motion and breakpoints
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
// mm.revert() on teardown.
```

## React and Next.js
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
Config object: `{ scope, dependencies: [x], revertOnUpdate: true }`.

## Vue, Nuxt, Svelte, vanilla
After mount: `const ctx = gsap.context(() => { ... }, rootEl)`. On unmount: `ctx.revert()`.

## ScrollTrigger config
`trigger`; `start` / `end` as `"triggerPosition viewportPosition"` (`"top 80%"`, `"bottom top"`, `"+=1000"`); `scrub` (`true` or seconds of catch-up); `pin`; `snap`; `once`; `toggleActions` (enter, leave, enter back, leave back; default `"play none none none"`); `toggleClass`; `markers` (development only); callbacks `onEnter`, `onLeave`, `onUpdate`.

## Patterns

Batch reveal for lists and grids:
```js
gsap.set(".card", { autoAlpha: 0, y: 20 });
ScrollTrigger.batch(".card", {
  start: "top 85%", once: true,
  onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, stagger: 0.06, overwrite: true }),
});
```

Pinned story with snapping steps:
```js
const tl = gsap.timeline({
  scrollTrigger: { trigger: ".story", start: "top top", end: "+=2400", pin: true, scrub: 1, snap: "labels" },
});
tl.addLabel("one").to(".step-1", { autoAlpha: 0 }).from(".step-2", { autoAlpha: 0, y: 40 }, "<")
  .addLabel("two").to(".step-2", { autoAlpha: 0 }).from(".step-3", { autoAlpha: 0, y: 40 }, "<")
  .addLabel("three");
```

Horizontal gallery on vertical scroll:
```js
const track = document.querySelector(".track");
const dist = () => track.scrollWidth - window.innerWidth;
const scrollTween = gsap.to(track, {
  x: () => -dist(), ease: "none",                       // ease must be "none"
  scrollTrigger: { trigger: ".gallery", pin: true, scrub: 1, end: () => "+=" + dist(), invalidateOnRefresh: true },
});
// animate items inside it: scrollTrigger: { containerAnimation: scrollTween, trigger: item, start: "left 80%" }
```

Masked headline reveal:
```js
SplitText.create(".headline", {
  type: "lines", mask: "lines", autoSplit: true,
  onSplit: (self) => gsap.from(self.lines, { yPercent: 100, stagger: 0.08, duration: 0.9, ease: "power3.out" }),
});
```

Layout change (filter, sort, expand, move):
```js
const state = Flip.getState(".item");
// change the DOM or classes here
Flip.from(state, { duration: 0.4, ease: "power2.inOut", stagger: 0.03, absolute: true });
```

Count up:
```js
const n = { v: 0 };
gsap.to(n, {
  v: 1280, duration: 1.2, ease: "power1.out", snap: { v: 1 },
  onUpdate: () => (el.textContent = n.v.toLocaleString()),
  scrollTrigger: { trigger: el, start: "top 85%", once: true },
});
```

Header hides on scroll down, returns on scroll up:
```js
const hide = gsap.to(".header", { yPercent: -100, duration: 0.2, paused: true });
ScrollTrigger.create({ start: "top top", end: "max", onUpdate: (s) => (s.direction === 1 ? hide.play() : hide.reverse()) });
```

Pointer follower or magnetic element:
```js
const xTo = gsap.quickTo(".cursor", "x", { duration: 0.4, ease: "power3" });
const yTo = gsap.quickTo(".cursor", "y", { duration: 0.4, ease: "power3" });
window.addEventListener("pointermove", (e) => { xTo(e.clientX); yTo(e.clientY); });
```

SVG:
```js
gsap.from(".check path", { drawSVG: 0, duration: 0.4 });                 // needs a visible stroke
gsap.to("#menu", { morphSVG: "#close", duration: 0.3 });
gsap.to("#dot", { motionPath: { path: "#route", align: "#route", alignOrigin: [0.5, 0.5], autoRotate: true }, duration: 3 });
```

Other plugins:
```js
gsap.to(window, { duration: 0.6, scrollTo: { y: "#pricing", offsetY: 80 } });          // ScrollToPlugin
gsap.to(".code", { duration: 1, scrambleText: { text: "READY", chars: "upperCase" } }); // ScrambleTextPlugin
Draggable.create(".slider", { type: "x", bounds: ".viewport", inertia: true });        // Draggable + InertiaPlugin
Observer.create({ target: window, type: "wheel,touch", onUp: prev, onDown: next, tolerance: 10 });
ScrollSmoother.create({ smooth: 1, effects: true });   // needs #smooth-wrapper > #smooth-content
```
Signature curve: `CustomEase.create("brand", ".17,.67,.83,.67")`.

Utilities (`gsap.utils`): `toArray`, `selector(scope)`, `clamp`, `mapRange`, `normalize`, `interpolate`, `snap`, `random`, `shuffle`, `wrap`, `wrapYoyo`, `distribute`, `pipe`.

## Docs
- GSAP docs: https://gsap.com/docs/v3
- Eases and visualizer: https://gsap.com/docs/v3/Eases
- React guide: https://gsap.com/resources/React
- Plugins: https://gsap.com/docs/v3/Plugins
- Demos and starter templates: https://demos.gsap.com/
- Source: https://github.com/greensock/gsap
- Official GSAP AI skills (MIT), every option of each plugin: https://github.com/greensock/gsap-skills
- Animation duration (Nielsen Norman Group): https://www.nngroup.com/articles/animation-duration
- Choosing easing (web.dev): https://web.dev/articles/choosing-the-right-easing
