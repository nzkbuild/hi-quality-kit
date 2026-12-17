# Verification log

Every claim the design depends on, with how it was checked. Status: **Verified** (source or test) · **Assumed** (must be checked by the task named). Never build on an Assumed claim without closing it first.

| # | Claim | Status | Evidence |
|---|---|---|---|

## Stand-in gates
Gates and their pass rules: `~/hi-quality-kit/METHOD.md` §5 (design gate, usability, accessibility, performance, phase exit). They are run by machines and fresh agents; none waits for a person. A result is Verified only with its evidence saved (report, screenshots, scan output, scores). A failed run lists its defects; each is fixed or gets a DECISIONS row, then the gate runs again.

Visual judge rubric (the Visual judge release gate passes only when an agent given this rubric scores every line 4 or 5; at the design stage the scores are advisory and the Design gate decides. Score 1–5 each, judged as the persona would see it, not as a designer):
1. I can tell what this screen is for within five seconds.
2. The one next step is obvious.
3. Text is easy to read at this size, and nothing is cut off or overlapping.
4. It matches its `ready_for_dev` frame: layout, tokens, components, states.
5. It looks trustworthy and finished; nothing feels broken or out of place.

Date: `YYYY-MM-DD`. Result: `pass`, `fail`, `carried` for a browser or content gate in a release that ships nothing a visitor gets (Evidence: the last report, still in the repo), or `n/a` for a gate the product has nothing for (a browser gate in an API with no screens). Evidence: one file under `evidence/` for `pass` (a Markdown or text report, JSON or HTML scan output, a screenshot, or a recording), the DECISIONS D-id that records why for `n/a`. A release PR needs a `pass`, `carried` or `n/a` row for every gate dated on or after the newest release tag, and a `pass` row's evidence file changed since that tag (`.omp/scripts/gates.ts`); screen code needs a `pass` Design gate row; shared parts under `packages/` do not.

| # | Gate | Phase | Date | Result | Defects | Evidence |
|---|---|---|---|---|---|---|
