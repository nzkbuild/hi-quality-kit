# Motion idea bank and sources

Pick, combine, adapt to the concept's feeling. Stay at or below the product's level: F = Functional, S = Supportive, E = Expressive.

## First impression
- Hero headline revealed line by line from behind a mask, then subline, then CTA [E] → `SplitText` with `mask: "lines"`, timeline
- Hero image or product settling from slightly enlarged to rest while text arrives [E] → timeline, `scale`
- Loader handing off into the hero as one continuous sequence [E] → one master timeline
- Words or letters assembling for a short tagline [E] → `SplitText` chars; `ScrambleText` for a technical feel

## Scrolling
- Sections and cards arriving in reading order as they enter view [S, E] → `ScrollTrigger.batch`
- Pinned story: section holds while steps, images or features change with scroll [E] → pinned timeline, `scrub`, `snap: "labels"`
- Product showcase: product stays centered and rotates, scales or changes while features scrub past [E] → pinned timeline
- Horizontal gallery driven by vertical scroll [E] → pin + `containerAnimation`
- Depth: foreground and background layers at slightly different rates [E] → `yPercent` with `scrub`, small values
- Illustrations or dividers drawing themselves as they appear [E] → `DrawSVG` with `scrub`
- Progress bar for long pages or multi-step flows [S, E] → `scaleX` with `scrub`
- Header hides on scroll down, returns on scroll up [S, E] → `ScrollTrigger` direction
- Statistics counting up on entering view [F, S, E] → number tween with `snap`

## Navigation and structure
- Active tab or menu indicator sliding to the new item [F, S, E] → `Flip` or an `x` tween
- Menu icon morphing into a close icon [S, E] → `MorphSVG`
- Full-screen menu opening with staggered links [E] → timeline, reversed to close
- Step and page transitions along the direction of travel: forward one way, back the other [S, E] → timeline
- Smooth jump to a section [S, E] → `ScrollToPlugin`

## Lists, grids and layout
- Filter, sort or reorder with items gliding to new places [F, S, E] → `Flip`
- Card expanding into its detail view [S, E] → `Flip`
- Accordion and expandable rows [F, S, E] → `height: "auto"` tween or `Flip`
- Item flying into the cart, cart badge popping [S, E] → `Flip.fit` or `MotionPath`, `scale`
- Swipeable carousel with momentum and snap [S, E] → `Draggable` + `InertiaPlugin`

## Feedback
- Button press depth [F, S, E] → `scale: 0.97`, 0.1s, yoyo
- Success check mark drawing itself [F, S, E] → `DrawSVG`
- Invalid field: short, small shake, about 0.3s total [F, S, E] → `x` keyframes
- Value changes ticking to the new number [F, S, E] → number tween with `snap`
- Toasts and banners sliding in, leaving faster than they came [F, S, E] → timeline
- Skeleton shimmer while loading [F, S, E] → looping `xPercent`, `ease: "none"`

## Pointer and play (desktop, Expressive only, inside `(pointer: fine)`)
- Magnetic buttons, custom cursor follower → `gsap.quickTo`
- Card tilt or parallax on hover → `quickTo` on `rotationX` / `rotationY`
- Endless logo or text marquee that pauses on hover → looping timeline, `ease: "none"`

## Studying real motion (Supportive, Expressive; before the concept)
Sources in order: what the user gives you, connected tools, web search.
- Site-level motion: Awwwards, Godly.
- What GSAP does well: https://gsap.com/showcase, https://demos.gsap.com
- Single effects: Codrops.
- Shipped app motion: Mobbin animations.
- Animated hero sections: prompt and template libraries such as MotionSites.

For each reference: name its job (feedback, continuity, hierarchy, orientation, covering a wait, personality), timing and ease; rebuild the principle in GSAP with this product's tokens. Take the idea, never another library's code.

Adopt only if it fits the motion level, stays smooth on a phone, and content still works with reduced motion on. Showcase sites target fast desktops; most of their motion exceeds what a daily-use product tolerates.
