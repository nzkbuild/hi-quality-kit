# Part 3G–3I: Test, measure, iterate

## 3G. Usability testing

Question: can someone use this without confusion? Watch behavior; people say they like designs they cannot use. Not a survey, preference poll or presentation.

**Test first:** critical tasks → complex areas (multi-input forms, conditional steps) → frequent flows → new or non-standard interactions.

**When:** wireframes (structure, flows, navigation logic), prototypes (interactions, task completion), final UI (labels, hierarchy, feedback).

**Mode:** start moderated (ask "what are you thinking here?"); use unmoderated for more users and natural behavior. In this kit the participant is a fresh agent per persona (`METHOD.md` §5 Persona usability); people are optional extras.

### Plan
- **One test = one objective**, behavioral: "Check whether a new user can set up X without help".
- **3–5 tasks**, each a goal in a short scenario, never instructions. Wrong: "Tap the Plan tab, then press Create". Right: "You want a plan for this week. Set one up."
- **3–5 participants**; approximate users beat no test.
- **Setup:** the design, written tasks, a way to observe (notes, recording).
- **Script:** short intro, purpose, tasks one at a time.

### Run (30–45 minutes)
1. Welcome; no right or wrong answers; the product is tested, not the person; think aloud.
2. One task at a time; no guiding or hints.
3. Observe behavior, not opinions; let them struggle a little. Record only with permission.
4. After each task, ask open questions: "What were you thinking at this step?" "What made you choose that option?"
5. Repeat for all tasks; thank the participant.

### Record
Hesitation (pauses, repeated clicks); errors (misclicks, wrong path, abandoned step); confusion ("I'm not sure what to do next"); workarounds; ignored elements.

### Analyze

| Task | Issue observed | Frequency | Notes |
|---|---|---|---|
| Set up plan | Confused by date picker | 3/5 | Needed extra clicks |

- Act on issues seen across several users (patterns); log one-offs.
- Sort into navigation, buttons/CTAs, forms/inputs, cognitive load.
- Priority: high impact + easy fix first; high impact + hard fix planned; low impact last.
- Check bias: "I designed it, so it's fine", one comment overvalued, hesitation misread.
- Each recommendation short, specific, tied to the observed issue. One insight, one action.

### Other methods (complement, never replace, usability testing)
- **A/B test:** two versions of a label, placement or style; change one thing at a time.
- **First-click test:** right action on first click; for menus, buttons, critical actions.
- **Tree test:** find items in the navigation structure without UI; for multi-level navigation, before visual design.

## 3H. Metrics

Tests show why; analytics show what at scale. A test struggle plus an analytics drop-off at the same step confirms the problem.

Track: task success rate, time on task, error rate, drop-off per step, click patterns, retention and engagement. Tools: heatmaps, session recordings, funnels.

Look at: onboarding completion, core task completion, the frequent repeated task, paths to key features, clicks on main CTAs.

## 3I. Iterate

Loop: design → test → learn → improve → repeat.
- **Fix** a local issue: confusing label, spacing, unnoticed CTA.
- **Rethink** a failing core flow: onboarding that confuses most users, misread navigation, a form people cannot complete.
- Decide by impact (users affected, task criticality) and effort.
- High priority first; small testable changes; re-test; confirm the fix created no new problem.
- Log each change: what, why, result.
