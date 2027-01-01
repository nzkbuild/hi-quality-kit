---
name: "product-spec"
description: "Turns an idea into the project docs (PRD, TRD, DBD, IPD and the rest of the METHOD §3 set): infers unstated needs, interviews the owner, right-sizes stack and architecture. Use before building any product or feature, and to audit a project for completeness or production readiness."
---

# Product spec

Skill order: `product-spec` (what it does) → `ux-ui` (usable) → `ux-motion` (feels good). The owner will not list requirements; derive them from the product type, the existing code and the stack. Every spec covers rules, edge cases, states and plumbing, beyond the happy path.

## Mode

| The work | Do |
|---|---|
| New product from an idea | Build mode |
| New feature in an existing project | Step 0 for that area, Steps 2–7 for that feature, then Build mode |
| "What does X need", "what am I missing", planning, estimating | Steps 0–7, no code |
| "Scan", "audit", "is this complete", "is this production ready" | Audit mode |
| Bug fix or one small change | No spec; apply the Step 5 groups that touch the change |

Shared work rules: `rules/hqk-core.md`. Companion skills: `grilling`, `domain-modeling`, `research`. Screens: `ux-ui`; motion: `ux-motion` at the DBD §5 level.

## Teaching

- Owner raises an unfamiliar term: one line with its plain meaning. Example: "Idempotency key: stops a payment being charged twice if the request is retried."
- End every spec with **Concepts used**: at most five terms, one line each.
- Owner raises a concept (sharding, microservices, Kubernetes, a new database or framework): answer in three lines: what it is, when a project needs it, whether this project needs it now plus the signal that changes the answer.

## Size

- Small tool: about 15 lines of spec. Business system: every template section that has content.
- Engine rules (Step 4) and edge cases (Step 5) at every size.
- Decision interview (Step 0b): new project, major feature, overhaul, or adapting an existing project. Smaller work: ask only what changes the build and cannot be inferred; assume the rest and mark each as an assumption.

## Step 0: Context

Done when users, stack, data model, roles, integrations, jobs and conventions are known.

1. Read: data model (schemas, migrations, models, DocTypes), roles and permissions, integrations, background and scheduled jobs, naming and folder conventions, `CLAUDE.md`, `README`, existing docs and specs.
2. Stack not obvious from the files: `references/stack.md` §Detect.
3. Record who uses it, on what device, how often, and where (counter, warehouse, office, road); and the company: entities, currencies, countries, languages, tax and compliance rules, systems to connect.
4. Build on the existing stack. Use what the platform gives before building it. Frappe/ERPNext, React/Next/Vue/Nuxt or Android: read `references/stack.md` §Platform notes.
5. Before choosing or using any framework, library, service, API or pattern: check official docs, release notes or the registry for the latest stable version, deprecations and current recommendation. Write new code only in current patterns.
6. Record versions and the date checked in the TRD. No web access: say so and mark every version-dependent choice Assumed in `VERIFICATION.md`.
7. Existing project: list outdated, end-of-life or vulnerable dependencies and superseded patterns as findings with upgrade path and risk; upgrade only as a planned IPD task.
8. Stack not decided: `STACKS.md`, then `references/stack.md` §Choose.

## Step 0b: Decision interview

Done when every PRD §3c row holds an R-id or a Q-id with a default, every hard-to-reverse decision has a DECISIONS row, and every remaining open decision is cheap to change later.

1. Finish Step 0 first. Ask nothing the code, docs or conversation answers.
2. Fill every PRD §3c row (`rules/hqk-core.md` "Owner"; proceed on each default): devices and screen sizes, languages, accessibility, sign-in and roles, personal data and the privacy law where users live, payments and refunds, emails and notifications, admin and support, traffic at launch and in a year, monthly running cost, backups and failure behaviour, analytics, legal pages, app-store rules.
3. Cover every area:
   - **Goal:** the problem, who has it, success in numbers, what happens if never built.
   - **Users and scale:** who and how many now and in two years, frequency, records per day, peak moment.
   - **Context of use:** devices, screen sizes, location, connection quality, offline need.
   - **Data:** what is stored, sensitivity, who sees what, applicable laws, retention.
   - **Integrations:** systems to talk to; source of truth per kind of data.
   - **Team and upkeep:** who builds, who maintains, what they know, how it deploys.
   - **Budget and hosting:** acceptable monthly cost, existing servers or cloud accounts, paid services allowed.
   - **Scope and time:** deadline, smallest useful first release, what waits.
   - **Risk:** what must never go wrong (lost sale, wrong amount, leaked data, month-end downtime).
   - **Look and feel:** brand, liked and disliked apps, the feeling in two or three words (for `ux-ui`, `ux-motion`).
4. Settle every time: stack, core data model, hosting, sign-in, money handling, one company or many, offline or online.
5. Ask the owner only the topics in `rules/hqk-core.md` "Owner". Decide the rest, write a DECISIONS row, report it. "Just build it", "you decide" or nobody answering: take your recommendations and list them as assumptions.
6. Each question: the decision and why it matters, in one line; 2–4 options with effort, cost, risk and what each enables or rules out; your recommendation first and preselected, with its reason; the default used if skipped. Use the `ask` form; without one, number the questions so the owner can answer "1a, 2c, 3 your pick" or "go with your recommendations".
7. At most five questions per round, most consequential first. Run a follow-up round only when an answer opens a new decision.
8. Push back: name a conflict with the goal, budget or team; when the ask is heavier than needed, name the simpler option and what it saves; for a requested feature, ask what problem it solves.
9. Existing project: audit first, present findings, then ask what must not change, what hurts most, who depends on it, what is planned, and keep, improve or replace for each significant problem, with your recommendation. Recommend a rewrite only with a stated reason.
10. Record each decision as a DECISIONS row (options weighed, choice, why, who, date). Later sessions read it instead of re-asking or reversing it.

## Step 1: Layers

Place every requirement in a layer; every layer gets requirements or a written "none": presentation (screens, forms, print formats); API (endpoints, webhooks); engine, the domain logic (pricing, tax, stock, approvals); data (tables, relations, indexes, constraints); integrations (payments, e-invoicing, banks, email, WhatsApp); platform (sign-in, permissions, files, jobs, scheduler, notifications, search, cache); operations (hosting, backups, logs, monitoring, deploys, migrations).

## Step 1b: Architecture

1. Read `references/scale.md`. Pick the lowest rung that meets the interview numbers with about 10× headroom; name the signal for the next rung.
2. Write expected users, requests, records and the chosen rung in TRD §5b.
3. Write a "not yet" list in TRD §1: each technique left out, with the measurement that triggers it.
4. From day one: a company or tenant column, IDs that hide row counts, configuration outside the code, a stateless app, a migration for every schema change.
5. Score every choice on seven qualities: achievable by this team, secure, maintainable, scales to the stated numbers, affordable to run, supported for years, leavable without a rewrite.

## Step 2: Classify

Read `references/archetypes.md`; take every Must, Engine, Edge and Often missed item of each archetype that applies. Unfamiliar or regulated domain: research comparable products' feature pages and docs, their reviews (app stores, G2, Capterra, forums), local regulation and industry standards; cite sources in the PRD. A complaint repeated about competitors becomes a requirement.

## Step 3: Universal capabilities

Read `references/capabilities.md`. Mark every line needed, not needed or later, with a reason, in the PRD §3c table. Write the control for every applicable OWASP Top 10:2025 category in `SECURITY.md`. ASVS 5.0 Level 1 for every app; Level 2 for money or personal data.

## Step 4: Engine and data rules

1. Derive: entities (nouns); attributes (type, required); relationships (including what happens to children when a parent is deleted); lifecycle states and allowed transitions; rules (calculations, constraints, permissions); events (what triggers what).
2. Write every rule as a numbered, testable statement. Example: "R3: An order cannot be submitted if the customer's outstanding plus the order total exceeds the credit limit."
3. Word every requirement in an EARS pattern: always (`The <system> shall`), event (`When`), state (`While`), unwanted (`If … then`), optional (`Where`). Every feature has at least one unwanted-pattern requirement.
4. Every requirement passes the ISO/IEC/IEEE 29148 bar: necessary, singular, unambiguous, verifiable, feasible, complete and correct, traceable. Replace every vague word (fast, easy, user-friendly, intuitive, simple, robust, flexible, secure, scalable, efficient, `as appropriate`, `where possible`) with a number or a behavior. Examples per pattern: `references/requirements.md`.
5. Standard rules:
   - **Money:** decimal types or integer minor units (sen, cents), never binary floating point. Store the currency with every amount. Document the rounding mode and where rounding happens (per line or on the total). Store the exchange rate on the transaction.
   - **Quantities:** store the unit with the quantity. Conversion factors are data. Precision is set per unit.
   - **Time:** timestamps in UTC with the time zone known. Business dates (invoice, attendance) are dates, not timestamps. Day boundaries follow the company time zone. Holidays are per region.
   - **Numbering:** internal IDs separate from human document numbers. Number series per company and year, never reused. Check whether the law requires gapless numbering for tax documents.
   - **State machines:** list every state, the allowed transitions per role, and what is locked in each state. Cancel keeps and reverses; delete removes.
   - **Ledgers:** stock, money, points and balances are append-only entries with a computed balance. Correct with reversing entries.
   - **Concurrency:** define what happens when two users act at once; enforce with database constraints, transactions, row locks or version checks. Guard every submit against double clicks.
   - **Idempotency:** payments, syncs, webhooks and submit buttons give the same result when run twice.
   - **Derived values:** recompute from source, or store with a written rule for when they update.

## Step 5: Edge cases

Check every feature against every group; write the expected behavior for each case that applies as an E-id row in the PRD §6b table, with `<test file>` in its Test column until the test exists.

- **Input:** empty, only spaces, maximum length, very long text, emoji and special characters, other scripts (Malay, Chinese, Tamil, Arabic), wrong format, pasted text, zero, negative, very large, too many decimals.
- **Data state:** no data, one item, thousands, deleted reference, archived, expired.
- **Timing:** double click or submit, slow network, timeout and retry, events out of order, two people editing, session expiring mid-task, wrong device clock, time zones, month and year end, leap years.
- **Failure:** server error, third-party down, partial batch failure, offline, storage full, printer or device unavailable.
- **Permissions:** no access, access removed mid-session, another company's data, direct URL to a forbidden record.
- **Money and quantities:** rounding, currency mismatch, unit mismatch, negative balance or stock, overpayment, partial amounts.
- **Lifecycle:** edit after submit, cancel after later documents exist, undo, reopen, a deactivated user's records.
- **Environment:** small and large screens, keyboard only, screen reader, low-end device, poor connection, browser back, refresh mid-flow, two tabs.

## Step 6: Non-functional requirements

Read `references/requirements.md` §Non-functional. Answer all nine ISO/IEC 25010:2023 characteristics with a number or a concrete statement; use its defaults where the owner gives none.

## Step 7: Write the docs

1. Doc set by `Size`: `METHOD.md` §3. Shapes: `templates/docs/<DOC>.md`. A project without `docs/`: copy the templates first (`METHOD.md` §6). Existing equivalents under other names: update those; add no duplicates. Keep each doc as short as its content allows.
2. Write in order PRD → DECISIONS → TRD → DBD → IPD. When docs conflict, fix the earlier doc.
3. Place the content:
   - PRD: summary, users, success measures, archetypes applied (§1); §3c rows; features as Must / Should / Later with F-ids, who uses it and Given / When / Then acceptance criteria; Not now in §7; R-ids; edge cases; at most five Q-ids, only ones that change the build.
   - PRD flows and screens: every screen and route; main flow per role from start to outcome; branches; empty, loading, error and success state per screen; who may open each screen (`ux-ui` Parts 3C, 3D).
   - TRD: stack and why, context and constraints, assumptions marked, layers, integrations (system, direction, trigger, source of truth, failure handling), environments, deploy, backup and rollback, non-functional answers; "Data and API": entities, fields with types and constraints, relations, indexes, permissions per entity, endpoints with request, response and refusal codes, background jobs.
   - DBD: brand, tokens, components with states, motion level and concept; "feedback only" and "none" are valid levels (`ux-ui` Part 1, `ux-motion` sections 1, 2).
   - IPD: phases as vertical slices, the thinnest working one online first (`METHOD.md` §1 step 5); each task has an ID, the requirement IDs it covers, files touched, a "Done when" test, and a checkbox; done criteria per phase. Risks go to the PRD Risks table.
4. Trace IDs across docs: F → R → screen → table or endpoint → T → test.
5. Cross-check before any code; each miss is a gap to close first:
   - Every Must feature has a PRD flow, TRD data and IPD tasks.
   - Every PRD screen has its data and endpoints in the TRD.
   - Every TRD table and endpoint serves a feature.
   - Every TRD non-functional requirement and every security control has a task or a test.
6. Change the doc first, then the code. Tick an IPD task only when its "Done when" passes.

## Build mode

1. Run Steps 0–7. Before building anything large, show the owner the summary, the Must list, the engine rules and the plan.
2. Build from `docs/IPD.md`, task by task (`METHOD.md` §2).
3. Finish one Must feature end to end before starting the next. Inside a feature: data model and engine with a test for every engine rule and key edge case → API → screens (`ux-ui`) → motion (`ux-motion`).
4. Every requirement maps to code and a test.
5. Done when every Must feature passes its acceptance criteria, every engine rule has a passing test, every applicable edge case has defined and implemented behavior, and every non-functional requirement is checked. Each PRD §6 rule and §6b edge case names its test file in the Test column; the docs check fails a named file that does not exist, and a release PR waits while any row still has none.
6. Build Later features only when asked; list them as suggestions.

## Audit mode

Check every requirement; sample nothing. Running code is not proof of correct code.

1. Step 0 for the whole project.
2. Build the expected list: archetypes, universal capabilities, standard engine rules, and the less common features good products in this domain offer. Add one row per OWASP Top 10:2025 category and per ISO 25010 characteristic.
3. Search the code for each item: routes, screens, DocTypes, models, endpoints, jobs, tests, configuration.
4. Missing docs: reconstruct them from the code, marked "as built". Run the Step 7 cross-check on them. Findings include: a screen with no data behind it, an unused table or endpoint, a flow with a dead end, a feature with no permission rule, a rule with no test, two docs that contradict.
5. Build the findings table in the reply (no file): requirement | layer | status (present, partial, missing, broken, not needed) | evidence (file and line) | what breaks and for whom | fix. Missing Must features become IPD tasks.
6. Trace each engine rule through the code, then run its test or a small script. Mark each result "verified by running" or "checked by reading".
7. Prioritize: money, data loss, security and compliance first; then missing Must; then Should; then polish.
8. Report counts per status, top risks and the fix plan. Asked to fix: work the plan tier by tier to the end. Ask before changing data models, money logic, or integrations live in production.

## Final check

Every answer is yes before the spec is done:
- Every Must feature has acceptance criteria.
- Every engine rule is numbered and tested.
- Every universal capability is marked.
- Every feature is checked against every edge-case group.
- Money, quantities, time and numbering follow Step 4.
- Every integration has a source of truth, idempotency and failure handling.
- Every non-functional requirement has a number.
- It builds on the existing stack and reuses what the platform provides.
- Assumptions are marked and open questions listed.
- Every requirement is in an EARS pattern, passes the 29148 bar and holds no vague word.
- Every OWASP category and every ISO 25010 characteristic is answered.
- Standards cited are their current versions.
