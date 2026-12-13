# Flow panel: references (v2)

URLs and Mobbin links only. No brand assets copied. Doop canvas page `v2`: https://doop.design/c/q9RdxoYyhC?page=xz1EhgqxiA

| # | Reference | URL | What it shows | Borrow |
|---|---|---|---|---|
| 1 | Emergent, deployment in progress (Mobbin) | https://mobbin.com/screens/dff53201-0975-445f-b0e1-75aa0353d9ba | Step checklist; done step = check, active step = tinted row with spinner and a running timer (`04:29`), pending = hollow dot | Elapsed time on the running node only; tint behind the active row; muted pending |
| 2 | Laravel Cloud, deployment details (Mobbin) | https://mobbin.com/flows/7a7a20dc-bcc4-4013-a9d9-f06531e61beb | Same steps while building (`Pending`) and after (`Finished 20s`, `Skipped`) | Done nodes keep their duration; skipped is its own state |
| 3 | Vercel, deployment detail (Mobbin) | https://mobbin.com/flows/67e49fe1-3a65-4f1d-b165-b3d36fb4fca2 | Collapsed rows, one blue check and one duration per phase | A done phase is one quiet line with its time |
| 4 | Attio, workflow run graph (Mobbin) | https://mobbin.com/screens/ac501533-24e3-49b1-a564-cf0ec2a1b145 | Node graph; traversed edges and `Completed` pills in green, run counters in a side card (completed, failed, avg runtime, credits) | Traversed edge = success colour; one counters strip (cost, time) |
| 5 | GitLab, pipeline stage columns (Mobbin) | https://mobbin.com/screens/86e34e4e-79f3-4ba3-b858-7e1f537157c5 | Stages as columns, jobs stacked inside | Stage, then jobs under it: our loop under `LOOP`, branches under `Build` |
| 6 | Databricks, job run timeline (Mobbin) | https://mobbin.com/screens/7444dd7f-2985-442d-a68d-27566d343c01 | Graph and timeline views of one run; bar lengths = duration | Time is a first-class column, not a tooltip. Rejected the bars themselves (see below) |
| 7 | GitHub Actions visualization graph | https://docs.github.com/en/actions/how-tos/monitor-workflows/use-the-visualization-graph | Jobs as nodes, `needs` as edges, live status icon per node, run total time | Spinner per running node, edge follows state, total time in the header |
| 8 | Buildkite build page | https://buildkite.com/docs/pipelines/build-page | Steps as a list with per-job state and duration; failed job floats up | Failed node shows reason and time stuck; passed work stays out of the way |
| 9 | Dagger visualization / TUI | https://docs.dagger.io/features/visualization | Terminal DAG of parallel steps, collapsed when done, errors expanded, each with a duration | Parallel branches each with own timer; collapse done, expand failed |
| 10 | Turborepo `run` (task summary) | https://turborepo.com/docs/reference/run | Terminal task list, cache hit/miss, per-task time, one summary line with total | One summary line at the end of a phase: `n/m, total time` |
| 11 | Claude Code status line | https://docs.claude.com/en/docs/claude-code/statusline | One line fed by JSON: `cost.total_cost_usd`, `cost.total_duration_ms`, `context_window.used_percentage` | The three numbers an owner actually asks for: time, cost, context. Order and abbreviations |
| 12 | Charm Bubbles (spinner, progress, timer, stopwatch) | https://github.com/charmbracelet/bubbles | Terminal components: braille-style spinners, gradient progress bar, stopwatch | Bar plus `n/m` plus percent; stopwatch formatting `m:ss`; spinner is the only loop |
| 13 | Charm Lip Gloss | https://github.com/charmbracelet/lipgloss | Layout and border primitives for terminals | Rounded border with the title inside the top edge |
| 14 | lazygit | https://github.com/jesseduffield/lazygit | Dense panels, status in the border title, quiet colour: one accent | Put state in the border title, not in extra rows |
| 15 | k9s | https://k9scli.io/ | Live table, row colour = state, header with counters | Counters live in the header line; colour = state, never decoration |
| 16 | btop | https://github.com/aristocratos/btop | Braille sparklines and meters | Sparkline idea, then rejected (below) |
| 17 | Warp blocks | https://docs.warp.dev/terminal/blocks/block-basics | Each command is a block with its own status stripe and time | A finished unit collapses to one line with status + time |
| 18 | gum | https://github.com/charmbracelet/gum | `gum spin`: spinner plus one title line, nothing else | One spinner, one sentence. No second loop |

## What the API gives us (checked in `@oh-my-pi/pi-coding-agent` types)

| Number | Source | Available |
|---|---|---|
| context % | `ctx.getContextUsage()` returns `{ tokens, contextWindow, percent }` | yes |
| cost | `message_end` events carry the assistant message `usage.cost`; sum per session in the extension | yes, needs a running sum |
| elapsed per node | the extension's own clock (start time per IPD step or todo item) | yes |
| spinner / repaint | `ctx.ui.setWidget(key, lines or { render(width) })`, at most 10 lines, ANSI allowed | yes |
| true graphics, mouse | not used | out of scope |

## Borrowed

| Change in v2 | From |
|---|---|
| Progress bar `██████░░ 6/8` plus counts in the title | 12 Bubbles, 15 k9s header counters, 14 lazygit title |
| Elapsed time on the running node, `m:ss` | 1 Emergent, 12 Bubbles stopwatch |
| Duration on done nodes, only when 10 s or more | 2 Laravel Cloud, 3 Vercel, 10 Turborepo |
| `ctx %` and `$ cost` in the title (and footer) | 11 Claude Code status line |
| `last` event row: what finished, how long ago | 8 Buildkite (failed or finished job floats up), 17 Warp (one line per finished unit) |
| Parallel branches each with own timer | 9 Dagger, 7 GitHub Actions |
| Traversed edge in success colour; pulse head crosses it once | 4 Attio, 7 GitHub Actions |
| Problem: reason, time stuck, attempt counter | 8 Buildkite, 9 Dagger (errors expanded) |
| Collapsed footer keeps bar and cost | 18 gum (one line), 11 status line |

## Rejected (why)

| Idea | Why not |
|---|---|
| Sparkline of steps done (14, 16) | Repeats the bar with less meaning. Braille glyph width differs across fonts. |
| Timeline bars per node (6) | Needs a time axis; 10 lines and 80 columns cannot hold it. Durations as text carry the same fact. |
| Stage icons or emoji (3, 5) | Emoji are double width in many terminals and break columns. Glyph grammar from v1 already says state. |
| Constant shimmer / marquee on the active edge | Motion that never stops competes with the spinner. One pulse per edge lighting only. |
| Gradient true-colour fill on the bar (12) | Falls apart under `NO_COLOR` and 256-colour terminals. Solid fill, same glyphs as text mode. |
| Percent as large type (4, 15) | Terminal has one font size. Bar plus `n/m` is enough. |
| Status pills with background (1, 4) | Background tint is reserved for done flash and next node; more tints blur the signal. |
| Mouse hover or click (all web refs) | `ctx.ui` offers `onTerminalInput` and widgets only; mouse needs `tui.mouse`, which a user may not enable. Not worth the dependency. |
| Cost per node | Message cost cannot be split by IPD step without extra tracking. Session total only. |
