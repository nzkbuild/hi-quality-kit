# omp flow panel: graph redesign

Supersedes the checklist notes below; they stay as history only, and where they differ the graph and v2 sections and the code win (error colour is used for failed gates; the cap is 8 content rows, 10 lines with borders). Doop canvas `hqk flow panel`: https://doop.design/c/q9RdxoYyhC (frames draft, not `ready_for_dev`). Sources: `frames/graph-*.png`.

| Frame | Doop frame id | PNG |
|---|---|---|
| a kit project: stages, loop sub-graph, back-edge, next+expect, owner branch (120) | `qrjbp-Bzkb` | `frames/graph-a-kit-120.png` |
| b todo view: phases, parallel branches join (120) | `id1SC323U6` | `frames/graph-b-todo-120.png` |
| c one tick later: flash, spinner moved, edge lit (120) | `aa0zL7JkbT` | `frames/graph-c-todo-tick-120.png` |
| d compact kit view (80) | `JxjihDoMAq` | `frames/graph-d-compact-80.png` |
| e collapsed after `/flow`: footer `current → next` (120) | `KltJdnp8-t` | `frames/graph-e-collapsed-120.png` |
| f problem state (120) | `p4LM0WhGWu` | `frames/graph-f-problem-120.png` |

## Graph grammar (same in every view)
| Meaning | Glyph | Colour |
|---|---|---|
| done | `✓` | success (label muted) |
| current | spinner `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏` | accent, label accent |
| pending | `○` | muted |
| next | `◆` + label on accent-tint background | accent |
| problem | `⚠` + label | error (failed gate) or warning (needs attention) |
| owner needed | `◇ owner now: <action>` on a dashed branch under the current stage | warning |
| current stage with expanded sub-graph | `▶ LOOP 1.3` | accent |
| expect label | `╰ expect: <what happens next>` under the next node, one line | `expect:` accent, text default |

One accent colour (accent blue). Success green marks only done glyphs, traversed edges and the flash. Warning/error appear only on problems.

## Edges
- Forward: `──▶` pending, muted. Traversed: `──▶` success. Lit (current → next, the edge that will fire): `━▶` accent.
- Sub-graph hangs under its stage: row prefix `loop ╰▶`, then the chain.
- Back-edge (review ⇄ fix): drawn under the source node: `│` down from review, `╰▶ ○ fix╯`, `▲` back up one column right of the node label, muted label `findings → fix, re-review` beside it. Back-edge stays muted until it fires, then accent.
- Side branch (owner): dashed `┆` down then `╰┄▶ ◇ owner: …` under the stage that needs the owner. Dashed = optional/conditional edge.
- Parallel branches: fork `╭─ / ├─ / ╰─` at the phase column, one row per branch, join `╮ ┼ ╯` (`┤` middle) with `─▶` into the next node. A branch whose node is done has its edge success; the edge into the join turns accent when it is the one that just finished.
- Max 3 parallel rows; more: last row `… +N more`.

## Layout and height cap
- Height cap 10 lines including borders (8 content). Kit full view: stage row, owner branch row (2 rows when shown), loop row, back-edge rows (2), expect row, last row, agent row; when over 8 content rows, rows drop in a fixed order and the bottom border names them. Todo view: phase row, up to 3 branch rows, expect row.
- Frame a draws 7 content rows; a problem (frame f) adds its reason row and keeps the owner and back-edge rows; the height cap drops owner last. Rows with nothing to show are omitted, not blank.
- Title: kit `Phase n · task id title`; todo `todo · done/total`.
- Footer order: `<spinner> <current> <elapsed> → <next> · <percent> · <done/total> · ◇ owner now: <action> · $<cost> · /flow hides`. The step timer, percent, count and hint are never cut (the hint may shorten to `/flow`). When tight: the owner text shrinks to 12 columns, `→ <next>` drops whole, the cost drops whole, the owner text shrinks to its `◇ owner now` cue, the hint shortens to `/flow`, the attempt count drops, the lead text shrinks to 4 columns, the owner cue drops, the lead text goes, and last the lead glyph goes. Plain-session bits (context, tool, model) drop one by one before the cost. Floor: 30 columns (two-digit counts and an hour timer: `1:02:04 · ~67% · 10/15 · /flow`). Collapsed (e): panel gone, footer ends `/flow shows`. Problem: `⚠` replaces spinner, footer in error colour.

## Truncation (80 cols)
- Row width = cols − 4. 80 cols uses the compact view (d): one graph row `✓ stages ━▶ ▶ LOOP ▸ ✓ prove ━▶ ⠹ review ━▶ ◆ PR ─ ○ tell` plus one `expect:` row. Only the current sub-step ±1 is shown; earlier stages fold to `✓ stages`, loop steps before current fold to the last done one, later ones to `○ tell` / `… +N`.
- Priority when a row overflows: drop pending nodes beyond next, then done nodes left of current (fold into `✓ <count>`), then cut label text with `…`. Never cut a glyph, never wrap, never cut the current or next node.
- Reason and `expect:` text: cut to width − 1 plus `…`.
- 120 cols shows the full graph; owner branch and back-edge only when they apply.

## Animation
- Spinner 100 ms per frame on every running node; parallel running nodes share one frame index (spin in sync). Footer spinner is the same frame.
- Done flash: node row `✓ label` on success background with success-hi text for 400 ms (4 ticks), same tick the next spinner starts; the edge into the next node is lit (accent `━▶`) from that tick until the next node completes.
- Timer runs only while the agent is running (panel shown or hidden: the footer carries clocks too).

## Static fallback (NO_COLOR, non-TTY, reduced motion)
- Non-TTY, `CI`, `TERM=dumb`, `NO_MOTION`/`REDUCED_MOTION`, `HQK_FLOW_STATIC=1`: no spinner, flash or pulse; current node glyph `▸`; a 1 s repaint while the agent runs keeps the clocks true (2.6.1).
- `NO_COLOR`: static motion; colour comes from the omp theme, which does not drop it (built differently, D108). State by glyph alone: `✓ ▸ ○ ◆ ⚠ ◇`; next node keeps `◆`; lit edge `═▶` instead of colour, traversed `──▶`, pending `┄▶`. No tint backgrounds.
- Not built (D108 scope): an ASCII set for non-UTF-8 terminals; a non-TTY session gets the static panel, not a footer-only mode.

# omp flow panel: design notes

Route: Doop returned `HTTP 401 ... requires OAuth` on `o2ctl mcp mount doop` (owner not signed in, no sign-in page in this headless run). Fallback per METHOD §4 step 8: static HTML in this folder, screenshots in `frames/` (80 and 120 cols, `*.png`). Import into Doop after the owner signs in.

## Frames
| Frame | 80 cols | 120 cols |
|---|---|---|
| a non-kit, todo mid-job | `frames/a-todo-mid-80.png` | `frames/a-todo-mid-120.png` |
| b a frame later, flash + spinner moved | `frames/b-step-done-flash-80.png` | `frames/b-step-done-flash-120.png` |
| c kit: IPD pipeline + loop, next/owner, warning | `frames/c-kit-pipeline-80.png` | `frames/c-kit-pipeline-120.png` |
| d collapsed after `/flow` | `frames/d-collapsed-80.png` | `frames/d-collapsed-120.png` |
| e narrow, long text truncated | `frames/e-narrow-truncated-80.png` | n/a |
| f empty | `frames/f-empty-80.png` | `frames/f-empty-120.png` |

Source HTML: `<frame>.html` beside this file (generated, monospace, `ch` units = terminal columns).

## Glyphs
| State | Glyph |
|---|---|
| done | `✓` |
| in progress | spinner frame |
| pending | `○` |
| problem | `⚠` |
| current loop stage (kit) | `▶` |
| overflow | `… +N more` |
| truncation | `…` |
| box | `╭ ╮ ╰ ╯ ─ │` |

## Colours (theme roles only)
- success: `✓`, done-phase summary line stays muted-success (glyph success, text muted).
- accent (the only accent; second is neutral text): spinner, active phase title, `todo` label, current kit stage (`▶ LOOP`, spinning step), footer spinner.
- muted: pending items, done item text, counts, `next`/`owner` labels, box border, footer text.
- default text: the in-progress item text.
- warning: `⚠` rows only, real problems (red/error: not used by the panel).
- flash: success background on the just-finished row, nothing else.

## Layout rules
- Todo panel (non-kit): title `todo · done/total`. Finished phases collapse to one line `✓ Name n/n`. Active phase: heading `Phase · name n/m`, then items.
- Height cap: 8 lines including borders (6 content rows). Window follows the in-progress item; hidden pending rows become last row `… +N more`; hidden done rows fold into the heading count.
- Kit panel: 2 pipeline rows + `next` + `owner` + up to 1 warning (more warnings: `⚠ +N more`) = 5 content rows, 7 lines. Same cap.
- Footer: `<spinner> <current item> · done/total · <phase> · /flow hides` (kit: `<task step> · <phase> · owner: <who> · /flow hides`). Collapsed shows `/flow shows`. Done state: `✓` replaces spinner, no motion.
- Empty (f): no panel, footer `no todo · /flow`. Reason: an empty box is chrome with no content, it costs 3+ lines and trains the eye to ignore the panel; one muted footer line keeps `/flow` discoverable at zero height.
- Panel is shown in every main session; collapsed with `/flow`; kit project selects the IPD view, else todo view.

## Truncation
- Row width = columns − 4 (border + padding). Longer text: cut to width − 1 plus `…`. Never wrap. Same for the footer (width − 0).
- Indent is kept; counts and glyph never cut (they sit left of the text or in the title).
- Footer drops in order when too long: `· /flow …` hint, then phase, then item text truncates.

## Motion
- Spinner: braille frames `⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏`, 100 ms per frame, one repaint per tick. Only the in-progress row and footer spinner change; one active spinner at a time (panel and footer share the same frame).
- Flash: when an item turns done, its row renders `✓ text` on the success background for 400 ms (4 ticks), then settles to the done style (muted text, success glyph). Spinner moves to the next item on the same tick the flash starts.
- Timer runs only while the agent is running, panel shown or hidden (the footer carries clocks); stop it on idle and exit.

## Static / reduced-motion fallback
- Non-TTY, `CI`, `TERM=dumb`, `NO_MOTION`/`REDUCED_MOTION` or `HQK_FLOW_STATIC=1` set: in-progress glyph is a static `▸`; no flash; the panel repaints once a second while the agent runs so the clocks stay true.
- `NO_COLOR` set: static motion; colours still come from the omp theme. State stays readable by glyph alone (`✓ ▸ ○ ⚠`); active item marked by `▸` and normal weight, pending/done keep their glyphs. Flash dropped.
- Not built (D108 scope): the ASCII set for non-UTF-8 terminals and a footer-only non-TTY mode; non-TTY gets the static panel.

# omp flow panel: v2 (livelier, calm)

Doop page `v2`: https://doop.design/c/q9RdxoYyhC?page=xz1EhgqxiA. Frames draft, not `ready_for_dev`. References and what was rejected: `REFERENCES.md`. Same graph grammar, colours and truncation as v1 unless stated.

| Frame | Doop frame id | PNG |
|---|---|---|
| a kit graph (120) | `0dk6d_jKLS` | `frames/v2-a-kit-120.png` |
| b todo, parallel branches (120) | `5EuN76KinB` | `frames/v2-b-todo-120.png` |
| c one tick later (120) | `FttRMZKsfi` | `frames/v2-c-todo-tick-120.png` |
| d compact (80) | `72bDCOJfyd` | `frames/v2-d-compact-80.png` |
| e collapsed footer (120) | `WQL9dEysjs` | `frames/v2-e-collapsed-120.png` |
| f problem (120) | `SWgRNWkSzJ` | `frames/v2-f-problem-120.png` |

New tokens: `--color-accent-hi` (pulse head), `--color-success-bg-mid` (second flash tick).

## What changed and why
| Change | Why | Motion |
|---|---|---|
| Title carries `██████░░ 6/8 · 2:14 · ctx 38% · $0.42` (kit) or `33% · 3:20 · ctx · $` (todo) | The owner asks "how far, how long, how much". Answer in the border, no extra row. Solid glyphs, so it reads in `NO_COLOR` | none; changes only when a node completes or each second for the clock |
| Elapsed `m:ss` on every running node | Tells "stuck" from "slow" at a glance. Parallel branches each have their own timer | clock text changes once per second; it rides the 100 ms repaint when animated and the 1 s repaint when static, no timer of its own |
| Duration on done nodes, only when 10 s or more | Shows where time went. Below 10 s it is noise and costs columns | static |
| `last` row: `✓ prove  bun run check green · 14 tests   3s ago` | The one fact missing in v1: what just happened. Also lets the AI's own statement be checked against evidence | the age (`just now`, `3s ago`) is success-hi for 1 s, then muted |
| Pulse on the lit edge | Draws the eye to the edge that just fired, which is the "what changed" cue | one pass: a 2-cell bright head (`accent-hi` or `success-hi`) moves along the edge in about 300 ms (3 ticks), then the edge settles. Never loops. Not drawn under reduced motion or `NO_COLOR` |
| Done flash fades in two steps | v1 was a hard 400 ms block. Fade reads smoother and is shorter | tick 0 `success-bg` + `success-hi`, tick 1 `success-bg-mid` + `success`, tick 2 settled: 200 ms total (strip under frame c) |
| Problem frame: bar tip, node, title tag and footer in error colour; `⚠ blocked 0:12`, `attempt 2 of 3` | Shows time stuck and that retries are bounded, so the owner knows when to step in | none; the spinner stops, which is the cue |
| Collapsed footer keeps bar, elapsed, next, cost | A hidden panel must not hide progress | footer spinner only |
| 80 columns: drop ctx and cost first, then durations, then bar to `6/8` | Priority from v1 truncation order, plus the new fields | n/a |
| Owner addition (2026-12-14): percent done and time left in the title, e.g. `██████░░ 75% · ~4m left · 6/8`; footer shows the percent | The owner asked "how many % is left". Kit: the 8 task-loop steps of the current task. Plain session: todo items; `~60%` while the list grew this turn, so a growing list never reads as a silent drop. Time left = average finished-node duration × nodes after the current one, plus what is left of the average for the running node; shown only after 2 nodes finished and hidden once the running node passes the average or while blocked, always with `~` | none |
| Owner addition (2026-12-14): agent row, e.g. `⠇ opus-5.5 main · bash 0:12 · 62 tok/s  +2 sub: sonnet FlowPanelV2 1:14` | The owner asked which AI is working and what it does. Fields only where the omp extension types expose them (model, main/sub, current tool and its elapsed, subagents, tokens); the rest is left out, not guessed | spinner only |

Built differently (D108 scope): the done flash toggles bold only, no `success-bg` tint (omp's `Paint` has no background); the problem row shows `attempt N` without "of 3" (nothing in the method sets a limit); the `ago` text stays muted; the collapsed footer carries the percent, elapsed, next and cost, not the bar.

## Kept out (see REFERENCES.md)
Sparkline, emoji stage icons, timeline bars, constant shimmer, true-colour gradient bar, mouse, cost per node.

## Height
Kit frame a: 8 content rows plus 2 borders = 10, at the cap (stage, owner x2, loop, back-edge x2, expect, last). Owner and back-edge rows only show when they apply, so normal height is 6 to 8. Todo b/c: 6 content rows plus borders = 8. Problem f: 5 + 2 = 7.

## Data sources (checked in omp types)
- context %: `ctx.getContextUsage()` gives `{ tokens, contextWindow, percent }`.
- cost: sum `usage.cost` from `message_end` events in the extension; no direct session total on `ctx.ui`.
- time: extension clock; start a timer when a node turns running, stop on done or problem.
- `setWidget` with `{ render(width) }` gives full control of rows; at most 10 lines.

## Gaps this exercise showed in how the AI works the flow (before the D108 build)
- No step start time was recorded. Built: the tracker keeps per-step marks from omp events.
- "last event" had no source. Built: the tracker writes the `last` row from check, PR and CI results.
- Retry count had no home. Built: check attempts per task (`attempt N`, no fixed limit).
- Cost has no per-step split; the panel shows the session total only.
