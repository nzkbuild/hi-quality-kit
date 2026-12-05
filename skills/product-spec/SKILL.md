---
name: "product-spec"
description: "Use before building any app, product or feature, and when checking if a project is complete or production-ready. Interviews the user on the key decisions, right-sizes the stack and architecture, and produces the six project documents (PRD, TRD, app flow, design brief, backend schema, implementation plan)."
---

# Product spec: what the product must do

This is the first of three skills. Order: `product-spec` decides **what it does** → `ux-ui` makes it **usable** → `ux-motion` makes it **feel good**.

The user will not list requirements. You work them out from the product type, the existing project and the stack, the way an experienced product manager and architect would. The most common failure of AI-built software is building only the happy path: the main screen works, but the rules, edge cases, states and plumbing that make a product correct are missing. This skill exists to prevent that.

## How to choose

| What the user is doing | What you do |
|---|---|
| New app or product from an idea | **Build mode**, full spec first |
| New feature in an existing project | Step 0 for that area, then Steps 2–7 for that feature only, then build |
| "What should X have", "what am I missing", planning, estimating | Spec only, no code |
| "Scan", "audit", "is this complete", "is this production ready" | **Audit mode** |
| Bug fix or one small change | Skip the spec. Check the Step 5 edge cases that touch the change. |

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

## Proportion

A small tool gets a spec of about 15 lines. A business system gets the full template. Never skip the engine rules (Step 4) or the edge cases (Step 5) at any size: that is where products break.

For a new project, a major feature, an overhaul, or adapting an existing project to a new direction, run the **decision interview** (Step 0b) before writing the spec. For anything smaller, ask only what changes the build and cannot be inferred; otherwise assume, mark it as an assumption, and continue.

## Learning mode

The user is learning by building. When you apply a concept they may not know, name it in one plain line at the point where it is used, for example: "Idempotency key: stops a payment being charged twice if the request is retried." No lectures. End every spec with **Concepts used**: up to five terms, one line each.

When the user brings up a concept they have seen or heard about (sharding, microservices, Kubernetes, a new database, a new framework), answer in three lines: what it is in plain words, when a project needs it, and whether **this** project needs it now, with the signal that would change the answer. Never adopt a technique because it is impressive, and never dismiss the question.

---

## Step 0: Read the context first

### Detect the stack

| File or folder | Means |
|---|---|
| `hooks.py`, `modules.txt`, `*/doctype/*/*.json`, `sites/apps.txt` | Frappe or ERPNext app (see Platform notes) |
| `package.json` | JavaScript or TypeScript. Check dependencies: `next`, `react`, `vue`, `nuxt`, `svelte`, `vite`, `express`, `@nestjs/*` |
| `build.gradle`, `AndroidManifest.xml` | Android |
| `pubspec.yaml` | Flutter |
| `requirements.txt`, `pyproject.toml` | Python: look for `django`, `fastapi`, `flask` |
| `composer.json` | PHP or Laravel |
| `go.mod`, `Cargo.toml` | Go, Rust |
| `Dockerfile`, `docker-compose.yml`, `.github/workflows`, nginx config | How it is deployed |
| `.env.example`, config files | Integrations and secrets in use |

### Read what exists

- Data model: DocTypes, migrations, schema files, models.
- Roles and permissions.
- Existing integrations, background jobs and scheduled tasks.
- Conventions: naming, folder structure, patterns used elsewhere in the code.
- `CLAUDE.md`, `README`, docs, existing specs.

### Understand the situation

- Who uses it, on what device, how often, and where (shop counter, warehouse, office, on the road).
- The company: how many companies or entities, currencies, countries, languages, tax and compliance rules, and the systems this must connect to.

### Rules

- Build on what is there. Do not add a new framework, database or library when the stack already does the job.
- Use what the platform already gives before building it yourself.

### Stay current

Your own knowledge has a cut-off date and the field moves fast. Before choosing or using any framework, library, service, API or pattern:

- **Check the present state** in the official documentation, release notes or package registry (web search, a documentation tool, or the registry itself): the latest stable version, what has been deprecated, and what the maintainers now recommend.
- **"Modern" means currently recommended and actively maintained,** not newest. Prefer stable or long-term-support releases over brand-new ones. Check that the project is alive: recent releases, an active community, a clear owner.
- **Never write new code in a deprecated pattern** because it is the one you remember.
- **Record versions and the date checked** in the TRD.
- **In an existing project,** list outdated, end-of-life or vulnerable dependencies and superseded patterns as audit findings with an upgrade path and its risk. Do not upgrade silently.
- If you cannot check (no web access), say so and mark every version-dependent choice as unverified.
- If the stack is not decided, choose it deliberately and record the choice and the reason in the TRD:
  1. **Does it belong inside a system the team already runs?** Anything that reads or writes ERP data is a Frappe custom app or a frontend on the Frappe API, not a separate backend with its own database.
  2. **Otherwise prefer what the team already knows** over what is newest.
  3. **For a new standalone app, start from a maintained scaffold** instead of assembling the stack by hand: `bench new-app` for Frappe; a stack builder such as Better-T-Stack (https://better-t-stack.dev/new) for type-safe TypeScript projects, which generates the project from chosen parts (frontend, backend, database, ORM, auth, add-ons); or the framework's own starter. Check the scaffold is current before using it.
  4. **Choose each part for a requirement,** not for popularity: offline need, realtime need, team skill, hosting, cost. One line of reasoning per part.

## Step 0b: Decision interview

The user has opinions and constraints they will not think to state, and decisions they do not know exist. Your job is to surface those decisions, recommend an answer for each, and let them choose. Question them properly; do not just collect a wish list.

### When

- New project, major feature, overhaul, or adapting an existing project: always.
- Bug fix or small change: no.
- The user says "just build it" or "you decide", or no one is there to answer: decide everything yourself, take your own recommendations, and list them as assumptions in the documents.

Do Step 0 first. Never ask what the code, the documents or the conversation already answer.

### Format of every question

1. **The decision,** in plain words, and why it matters in one line.
2. **Two to four options,** each with what it means for the user: effort, cost, risk, what it enables or rules out.
3. **Your recommendation and the reason,** stated plainly. Put it first.
4. **The default** you will use if they skip it.

Use the interactive multiple-choice tool when one is available. Otherwise number the questions so the user can answer "1a, 2c, 3 your pick" or "go with your recommendations".

### How to run it

- **Rounds of up to five questions,** the most consequential first. Ask a follow-up round only where an answer opens a new decision.
- **Always ask the hard-to-reverse ones:** stack, core data model, where it is hosted, how people sign in, how money is handled, one company or many, offline or online.
- **Stop** when the remaining decisions are cheap to change later; decide those yourself and record them.
- **Push back.** When an answer conflicts with the goal, the budget or the team, say so and recommend otherwise. When the user asks for something heavier than the project needs, name the simpler option and what it saves. When a feature is requested, ask what problem it solves; sometimes a smaller feature solves it.
- **Explain as you go.** A question that uses an unfamiliar term carries its one-line meaning.

### What to cover

| Area | What to find out |
|---|---|
| **Goal** | The problem, who has it, what success looks like in numbers, what happens if this is never built |
| **Users and scale** | Who and how many now and in two years, how often, records per day, the peak moment |
| **Context of use** | Devices, screen sizes, location (counter, warehouse, office, road), connection quality, offline need |
| **Data** | What is stored, how sensitive, who may see what, which laws apply, how long it is kept |
| **Integrations** | Which systems it must talk to, and which one is the source of truth for each kind of data |
| **Team and upkeep** | Who builds it, who maintains it afterwards, what they already know, how it gets deployed |
| **Budget and hosting** | Monthly running cost that is acceptable, existing servers or cloud accounts, paid services allowed or not |
| **Scope and time** | The deadline, the smallest first release that is useful, what waits for later |
| **Risk** | What must never go wrong (lost sale, wrong amount, leaked data, downtime at month end) |
| **Look and feel** | Brand, apps they like and dislike, the feeling in two or three words (`ux-ui`, `ux-motion`) |

### Existing projects

Read and audit first, then interview. Present what you found, then ask about the forks: what must not change, what hurts most today, who depends on it, what is planned, and for each significant problem whether to keep, improve or replace, with your recommendation. Adapting an existing system is usually better than rewriting it; recommend a rewrite only with a stated reason.

### Record the decisions

Keep a decision log in the TRD: the decision, the options considered, the choice, the reason, who chose, and the date. Later sessions read it instead of asking again or silently reversing it.

## Step 1: The layers of a software product

Every requirement belongs to a layer. Check that every layer has been considered.

| Layer | What it is | Examples |
|---|---|---|
| **Presentation** (frontend) | What people see and touch | Web pages, app screens, forms, print formats |
| **API** | How the frontend and other systems talk to the backend | REST endpoints, whitelisted methods, webhooks |
| **Domain logic** (the engine) | The rules that make the product correct | Pricing, tax, stock movement, calculations, approval rules |
| **Data** | What is stored and how it relates | Tables, DocTypes, relations, indexes, constraints |
| **Integrations** | Other systems | Payment gateways, e-invoicing, marketplaces, banks, email, WhatsApp |
| **Platform** | Shared services | Sign-in, permissions, files, background jobs, scheduler, notifications, search, cache |
| **Operations** | Keeping it alive | Hosting, backups, logs, monitoring, deployments, migrations |

"Backend" usually means the API, engine, data, integrations and platform layers together.

## Step 1b: Right-size the architecture

Choose the simplest architecture that meets the numbers from the interview with room to grow (about ten times), and name the signal that would justify the next step up. A technique seen in a video or used by a giant company is not a requirement. Complexity added early costs more than it saves: more to build, more to break, more to pay for.

### The scale ladder

Climb one rung at a time, and only when the signal appears in real measurements.

| Rung | The signal | What you add | Plain meaning |
|---|---|---|---|
| 1 | Starting out | **One application, one database** (a monolith), with indexes, backups and monitoring | Everything in one place. This carries most business apps for their whole life |
| 2 | Some pages or reports are slow | **Indexes, better queries, pagination** | Help the database find rows without reading the whole table; fetch less at a time |
| 3 | The same heavy data is read again and again | **Caching** (for example Redis) and a **CDN** for images and static files | Keep a ready copy of an answer instead of recomputing it; serve files from a location near the user |
| 4 | Requests are slow because they do long work | **Background jobs and queues** | Reply to the user at once and finish the heavy work behind the scenes |
| 5 | The app server is saturated | **Horizontal scaling:** several app servers behind a load balancer | More copies of the app sharing the traffic. Needs the app to keep no state in its own memory |
| 6 | The database is busy mostly with reads | **Read replicas** and **connection pooling** | Copies of the database that answer read-only queries; reuse of connections instead of opening new ones |
| 7 | A few tables are enormous | **Partitioning** and **archiving** | Split one table into pieces by date or company inside the same database; move old data out |
| 8 | One database can no longer take the writes | **Sharding** | Spread the data over several databases by a key such as customer or region. Queries across shards become hard. Needed at very large scale only; most business systems never reach it |
| 9 | Many teams need to release and scale independently | **Separate services**, event streams | Split the system into independently deployed parts that talk over the network. Solves an organization problem at the price of much more operational work |

### Rules

- **State the numbers.** Expected users, requests and records, and which rung they put the project on.
- **Write a "not yet" list in the TRD:** techniques considered and deliberately left out, each with the measurement that would trigger it.
- **Keep the door open cheaply:** a company or tenant column from day one, IDs that do not expose row counts, configuration outside the code, a stateless app, migrations for every schema change. These cost little now and make every later rung possible.
- **Weigh every choice against the same seven qualities:** achievable by this team, secure, maintainable, scalable to the stated numbers, affordable to run, likely to be supported for years, and possible to leave without a rewrite.
- **On Frappe and ERPNext:** it is a monolith on MariaDB with Redis and background workers built in. Scale it with rungs 2 to 7 (indexes, caching, background jobs, more workers, archiving). Do not design sharding or separate services around it.

## Step 2: Classify the product

Pick the archetypes below that apply. Most products combine two or three (a POS is POS + inventory + accounting + offline). Take all the essentials of each one. If the domain is unfamiliar or regulated, research it: features of comparable products, local regulations and industry standards, and note the sources. For feature expectations, look at the leading products' own feature pages and documentation, and at what their users praise, complain about and ask for in reviews (app stores, G2, Capterra, community forums). Repeated complaints about competitors are requirements for this product.

Each archetype lists: **Must** (it is broken without these), **Engine** (rules that must be right), **Edge** (what breaks it), **Often missed** (what separates good from basic).

**Utility tool** (calculator, converter, generator)
- Must: core operations, tap and keyboard input, clear and undo, formatted result, history if used repeatedly.
- Engine: exact decimal arithmetic, operator precedence, a defined rounding rule, a stated source for rates or units.
- Edge: divide by zero, overflow, repeated operator or equals, two decimal points, leading zeros, pasted invalid text.
- Often missed: copy result, keyboard shortcuts, locale decimal separator, labels for screen readers.

**Business records** (CRM, directory, asset register, any CRUD)
- Must: create, view, edit, archive or delete; list with search, filter, sort and pagination; validation; permissions per role; import and export.
- Engine: uniqueness rules (one customer per tax ID or phone), derived fields, a status field.
- Edge: duplicates, deleting a record others reference, two people editing at once, very long lists.
- Often missed: audit trail, merging duplicates, saved filters, attachments, notes, restore after delete.

**Workflow and approvals** (requests, leave, purchase requests, expense claims)
- Must: submit, approve, reject with reason, send back for changes, status visible to the requester, notification at each step, approval history.
- Engine: an explicit state machine with allowed transitions per role, approval rules by amount or department, delegation, escalation after a time limit.
- Edge: approver is the requester, approver leaves the company, editing after approval, two approvers acting at once, cancelling after approval.
- Often missed: fields locked after submit, amend as a new revision, bulk approve, approve from the notification on mobile.

**Commerce** (catalog, cart, checkout, orders)
- Must: catalog with search and filters, variants, stock availability, cart, checkout, payment, confirmation, order history and tracking, cancellations and returns.
- Engine: a fixed price calculation order (base → variant → discount → tax → shipping), stock reservation at checkout, coupon rules and stacking, tax and rounding.
- Edge: price or stock changes during checkout, payment succeeds but the callback is lost, double submit, out of stock after payment, partial shipment, partial refund.
- Often missed: idempotent payment handling, guest checkout, abandoned cart, order number series, receipt or invoice.

**B2B ordering** (dealer or distributor portal)
- Must: customer-specific price lists, minimum order quantities, pack sizes and units, reorder from history, credit limit and outstanding balance shown, statement of account, downloadable invoices and delivery notes.
- Engine: price resolution by customer, group, tier and quantity break; credit check before ordering; unit conversion (carton vs piece); promotion rules; tax per customer.
- Edge: expired price list, credit exceeded, unit mismatch, discontinued product in a saved order, several users of one account ordering at once.
- Often missed: quick order by SKU or pasted list, order templates, backorders, sales rep ordering on behalf of a customer, sync with the ERP.

**POS, retail and F&B**
- Must: fast item lookup (search, barcode, categories), cart, modifiers and add-ons, discounts, split bill, several payment methods, receipt printing, refunds and voids with a reason, shift open and close with cash count, end-of-day report.
- Engine: tax-inclusive or exclusive pricing, cash rounding (Malaysia rounds cash totals to the nearest 5 sen), service charge, discount permissions, kitchen routing, stock deduction per sale including recipes.
- Edge: offline mid-sale, printer offline, card terminal timeout, the same sale synced twice, void after shift close, price change mid-shift.
- Often missed: offline-first with a sync queue and idempotent upload, manager PIN overrides, reprint, held orders, audit of voids and discounts.

**Inventory and warehouse**
- Must: stock per location, receive, issue, transfer, adjust with reason, stock count, low-stock alerts, movement history.
- Engine: a stock ledger (every change is an entry, the balance is computed, never edited), valuation method (FIFO or moving average), unit conversion factors, batch and expiry, reserved vs available quantity.
- Edge: negative stock, backdated entries changing valuation, conversion rounding (ml vs drum), two issues from the same stock at once, partial receipts.
- Often missed: barcode scanning, reorder levels per location, landed cost, repack and manufacturing, cycle counts.

**Accounting and finance**
- Must: invoices, payments and allocation, outstanding and aging, statements, credit notes, multi-currency, tax, ledger and financial reports, period close.
- Engine: double entry (every transaction balances), exchange rate on the transaction date plus revaluation, tax per line or per total (choose one), documents immutable after submit (cancel and amend, never edit).
- Edge: partial payment, overpayment, payment in another currency, rounding differences, backdated entry into a closed period, duplicate invoice import.
- Often missed: bank reconciliation, country e-invoicing rules (for example LHDN MyInvois in Malaysia), payment approvals, number series per company.

**HR, payroll and attendance**
- Must: employee records, attendance (check-in and out, geofence or device), leave balances and applications, payroll run, payslips, claims, approvals.
- Engine: leave accrual and carry-forward, working days and public holidays per state or region, overtime, statutory deductions (in Malaysia: EPF, SOCSO, EIS, PCB), proration for joiners and leavers.
- Edge: mid-month join or resignation, shift across midnight, leave over a holiday, backdated salary change, missing check-out.
- Often missed: who can see salaries, payroll locked after approval, bank file export, contract and permit expiry alerts.

**Booking and scheduling**
- Must: availability view, book, reschedule, cancel, confirmation, reminders, calendar sync.
- Engine: no double booking, enforced in the database; buffers between slots; time zones; cancellation policy; capacity.
- Edge: two people booking the same slot at once, resource unavailable after booking, no-shows.
- Often missed: waitlist, recurring bookings, holds that expire, admin override.

**Dashboards and reporting**
- Must: key metrics with written definitions, filters (date range, company, branch), drill-down to source records, export, scheduled email reports.
- Engine: one agreed definition per metric, consistent day boundaries and time zone, currency conversion rule, handling of cancelled and returned documents.
- Edge: no data for a period, huge date ranges, a partial current period, late-arriving data.
- Often missed: comparison with the previous period, "last updated" time, who may see which company's numbers, pre-aggregation for speed.

**Content and marketing site**
- Must: pages, navigation, SEO metadata, optimized images, contact or lead form, analytics, privacy and terms pages.
- Engine: draft → review → published, URL slugs and redirects.
- Edge: broken links after a rename, missing images, very long titles.
- Often missed: sitemap and robots file, social share tags, 404 page, form spam protection, page speed.

**Community, social and reviews**
- Must: profiles, posts and comments, reactions, follows, notifications, report and block.
- Engine: feed ordering, rate limits, moderation queue.
- Edge: spam and abuse, content of deleted users, edits after replies.
- Often missed: moderation tools, privacy settings, export and delete my data.

**Messaging and realtime collaboration**
- Must: conversations, send and receive, delivery and read status, attachments, notifications, search.
- Engine: message ordering, delivery guarantee, unread counts, presence.
- Edge: offline and reconnect, duplicates, out-of-order delivery, large groups.
- Often missed: retry queue, edit and delete, push notifications.

**Learning (LMS)**
- Must: courses, lessons, progress, quizzes, certificates, enrollment.
- Engine: completion rules, grading, prerequisites.
- Edge: progress across devices, retakes.
- Often missed: resume where you left off, reminders.

**Marketplace** (several sellers)
- Must: seller onboarding and verification, listings, search, orders split by seller, payouts, ratings, disputes.
- Engine: commission calculation, payout schedule, split payments, holding funds until delivery.
- Edge: seller cancels, refund after payout, fraud.
- Often missed: seller dashboard, identity checks, tax on commission.

**Tracking, logistics and field service**
- Must: status and location, job assignment, routes, proof of delivery (photo, signature), status updates, offline use.
- Engine: status machine, ETA, SLA, geofences.
- Edge: GPS drift, no signal, wrong device clock, updates arriving out of order.
- Often missed: battery use, background location permission, batched uploads.

**Product authentication and traceability**
- Must: a unique code per unit, scan to verify, chain of custody (maker → distributor → retailer → consumer), scan history, counterfeit reporting.
- Engine: codes that cannot be guessed (random, never sequential), first-scan vs repeat-scan rules, anomaly detection (one code scanned in many places).
- Edge: copied codes, scans offline, recalls.
- Often missed: rate-limited verify endpoint, a clear consumer result page, scan analytics by location.

**Forms and data collection**
- Must: form, validation, save draft, submit, confirmation, response list, export.
- Engine: conditional logic, required rules, scoring.
- Edge: partial submissions, duplicates, large uploads.
- Often missed: autosave, spam protection, accessibility.

**Integration, connector or sync service**
- Must: authentication with the other system, field and ID mapping, initial import, ongoing sync (push, pull or webhook), error log with retry, manual resync, sync status view.
- Engine: source of truth per field, idempotency (processing the same event twice gives the same result), an external-ID mapping table, conflict rules, pagination and rate-limit handling.
- Edge: API down, token expired, duplicate webhooks, partial batch failure, record deleted on one side, the other side changing its schema.
- Often missed: a failed-items queue, alerts on failure, replay, a reconciliation report comparing both sides.

**Automation and scheduled jobs**
- Must: trigger (schedule or event), action, run log, on/off switch, failure notification.
- Engine: idempotency, a lock so two runs never overlap, the time zone of the schedule.
- Edge: a run longer than the interval, partial failure, server restart mid-run.
- Often missed: dry-run mode, manual run, run history.

**AI and LLM features**
- Must: clear input, editable output, loading or streaming state, failure handling, human review for anything consequential.
- Engine: grounding in the user's data, output validated against a schema, cost and rate limits, versioned prompts.
- Edge: wrong or invented output, empty context, instructions hidden in user content (prompt injection), timeouts.
- Often missed: showing sources, feedback buttons, logs for evaluation, what data is sent to the model.

**Games and interactive pieces**
- Must: core loop, controls, score, save, pause, settings.
- Engine: rules, frame-rate-independent timing, fair randomness.
- Edge: tab hidden, resize, touch vs keyboard.
- Often missed: tutorial, accessibility options.

**SaaS, subscription and multi-tenant**
- Must: sign-up, organizations and members, roles, plans, billing, trial, usage limits, settings.
- Engine: tenant isolation in every query, plan entitlements, proration on plan change, retrying failed payments.
- Edge: payment failure, downgrade while over limits, member removed.
- Often missed: audit log, data export, account deletion.

**Internal admin tool**
- Must: fast lists with filters, bulk actions, detail edit, permissions, audit log.
- Often missed: keyboard shortcuts, saved views, export, confirmation before destructive bulk actions.

## Step 3: Universal capabilities

Go through every line. Mark each **needed**, **not needed** or **later**, with a short reason. Never skip one silently.

- **Identity and access:** sign-in (password, SSO, OTP), sign-out, password reset, session expiry, roles, record- and field-level permissions, company or tenant isolation, invitations, deactivating users.
- **Data handling:** validation on the backend (frontend validation is only for speed), uniqueness, required fields and defaults, archive or soft delete, audit trail, version history, import (CSV or Excel with preview and an error report), export, bulk edit, attachments.
- **Finding things:** search, filters, sort, pagination or virtual scrolling, saved views.
- **Notifications:** email, in-app, push, SMS or WhatsApp, templates, user preferences, unsubscribe.
- **Localization:** language, currency, time zone, date and number format, address format, tax regime.
- **Documents:** numbering series, PDFs and print formats, receipts, QR codes and barcodes.
- **Process:** status machine, approvals, assignment, comments, reminders, deadlines.
- **Background work:** job queue, scheduled jobs, retries, progress shown for long tasks.
- **Integration:** an API for other systems, outgoing webhooks, incoming connectors, API keys.
- **Offline and sync:** local storage, an outgoing queue, conflict rules, sync status visible to the user.
- **Realtime:** live updates wherever stale data causes mistakes (stock, seats, chat).
- **Payments:** provider, idempotency, verified webhooks, refunds, reconciliation.
- **Security:** check all ten risk categories of the OWASP Top 10:2025 and write the control for each one that applies:
  1. **Broken access control:** every endpoint checks on the server that this user may do this action on this record, including records of other companies or tenants and direct URLs.
  2. **Security misconfiguration:** no default passwords, no debug mode or stack traces in production, only needed ports and features enabled, security headers set.
  3. **Software supply chain failures:** dependencies pinned with a lock file, from trusted sources, scanned and kept up to date.
  4. **Cryptographic failures:** HTTPS everywhere, passwords hashed with a modern algorithm (never stored or logged), sensitive data encrypted at rest, no secrets in code or the repository.
  5. **Injection:** parameterized queries only, output encoded for its context, no user input passed to a shell, a template or an AI prompt unchecked.
  6. **Insecure design:** abuse cases considered (what would a dishonest user or staff member try), rate limits and business limits enforced on the server.
  7. **Authentication failures:** strong sign-in, session expiry, lockout or throttling, safe password reset, MFA where money or personal data is involved.
  8. **Software or data integrity failures:** webhooks and uploads verified (signature, type, size), updates and imports from trusted sources only.
  9. **Security logging and alerting failures:** sign-ins, permission changes, money movements, voids and failed access attempts are logged, and someone is alerted.
  10. **Mishandling of exceptional conditions:** every error path is handled, fails closed (denies, does not allow), and leaks no internal detail to the user.

  For the detailed checklist use OWASP ASVS 5.0: Level 1 as the minimum for any app, Level 2 for apps that handle money or personal data.
- **Privacy and compliance:** what personal data is stored and why, consent, retention period, access, correction, export and deletion requests, who the data is shared with or sent to abroad, breach response, local law and industry rules. In Malaysia the PDPA as amended in 2024 applies: its 2025 changes include a mandatory data protection officer, mandatory breach notification, a right to data portability, and security duties placed directly on data processors. Confirm the current rules and guidelines with the official source before relying on this.
- **Observability:** error tracking, logs, health check, alerts, an admin view of failed jobs.
- **Reliability and operations:** backups with a tested restore, database migrations, rollback plan, seed data. Follow the twelve-factor practices: one codebase in version control; dependencies declared explicitly; configuration and secrets in the environment, not in code; databases, queues and mail treated as attachable services; build, release and run kept separate; processes that start fast and shut down cleanly; development, staging and production kept as similar as possible; logs written as a stream the platform collects; admin tasks and migrations run as one-off commands.
- **Help and onboarding:** empty states, first-run guidance, help text, error messages that say how to fix the problem.
- **Configuration:** per-company and per-user settings instead of hard-coded values, feature flags.
- **Product analytics:** which events show the product is working.

## Step 4: Engine and data rules

### Derive them

1. **Entities:** the nouns (order, item, customer, payment).
2. **Attributes:** the fields of each, with type and whether required.
3. **Relationships:** one-to-many, many-to-many, and what happens to children when a parent is deleted.
4. **Lifecycle:** the states of each entity and the allowed transitions.
5. **Rules:** calculations, constraints and permissions.
6. **Events:** what triggers what (submitting an order reserves stock and sends an email).

Write every rule as a numbered, testable statement: "R3: An order cannot be submitted if the customer's outstanding plus the order total exceeds the credit limit."

### How to word a requirement (EARS patterns)

Use one of five sentence patterns so every rule and requirement reads the same way and can be tested:

| Kind | Pattern | Example |
|---|---|---|
| Always true | The `<system>` shall `<response>`. | The POS shall store every amount in sen as an integer. |
| Event | When `<trigger>`, the `<system>` shall `<response>`. | When an order is submitted, the system shall reserve its stock. |
| State | While `<state>`, the `<system>` shall `<response>`. | While the device is offline, the POS shall queue sales locally. |
| Unwanted | If `<condition>`, then the `<system>` shall `<response>`. | If the payment callback is received twice, then the system shall record one payment. |
| Optional | Where `<feature is included>`, the `<system>` shall `<response>`. | Where multi-currency is enabled, the system shall store the exchange rate on each invoice. |

Every feature needs at least one "Unwanted" requirement. That pattern is where error handling and edge cases get specified, and it is the one most often missing.

### Quality bar for each requirement (ISO/IEC/IEEE 29148)

Before a requirement goes into the spec, check it is:
- **Necessary:** removing it would leave a gap.
- **Singular:** one thing only. Split anything joined by "and".
- **Unambiguous:** one possible reading.
- **Verifiable:** a test, inspection or measurement can prove it.
- **Feasible:** achievable on this stack, in this scope.
- **Complete and correct:** needs no further explanation and matches what the user needs.
- **Traceable:** has an ID and links to the feature and the test that covers it.

Words that fail the bar and must be replaced by a number or a concrete behavior: fast, easy, user-friendly, intuitive, simple, robust, flexible, secure, scalable, efficient, as appropriate, where possible, etc.

### Standard rules (apply whenever relevant)

- **Money:** never binary floating point. Use decimal types or integer minor units (sen, cents). Store the currency with every amount. Define the rounding mode and where rounding happens (per line or on the total) and document it. Store the exchange rate on the transaction.
- **Quantities:** store the unit with the quantity. Conversion factors are explicit data. Precision is defined per unit.
- **Time:** store timestamps in UTC with the time zone known. Business dates (invoice date, attendance date) are dates, not timestamps. Day boundaries follow the company's time zone. Holidays are per region.
- **IDs and numbering:** internal IDs are separate from human document numbers. Number series per company and year, never reused. Check whether the law requires gapless numbering for tax documents.
- **State machines:** list every state, the allowed transitions per role, and what is locked in each state. Distinguish cancel (kept, reversed) from delete (gone).
- **Ledgers:** stock, money, points and balances are append-only entries; the balance is computed. Corrections are reversing entries, never edits.
- **Concurrency:** decide what happens when two users act at once. Use database constraints, transactions, row locks or version checks. Protect every submit against double clicks.
- **Idempotency:** anything that can be retried (payments, syncs, webhooks, submit buttons) gives the same result when run twice.
- **Derived values:** either recomputed from source or stored with a clear rule for when they update.

## Step 5: Edge cases

Check every feature against every group. For each case that applies, write the expected behavior.

- **Input:** empty, only spaces, maximum length, very long text, emoji and special characters, other scripts (Malay, Chinese, Tamil, Arabic), wrong format, pasted text, zero, negative, very large, too many decimals.
- **Data state:** first use with no data, one item, thousands of items, deleted reference, archived, expired.
- **Timing:** double click or submit, slow network, timeout and retry, events out of order, two people editing at once, session expiring mid-task, device clock wrong, time zones, month and year end, leap years.
- **Failure:** server error, third-party service down, partial batch failure, offline, storage full, printer or device unavailable.
- **Permissions:** no access, access removed mid-session, another company's data, a direct URL to a forbidden record.
- **Money and quantities:** rounding, currency mismatch, unit mismatch, negative balance or stock, overpayment, partial amounts.
- **Lifecycle:** editing after submit, cancelling after later documents exist, undo, reopening, a deactivated user's records.
- **Environment:** small and large screens, keyboard only, screen reader, low-end device, poor connection, browser back button, refresh mid-flow, the same app open in two tabs.

## Step 6: Non-functional requirements

Use the nine quality characteristics of ISO/IEC 25010:2023 as the checklist. Answer each with a number or a concrete statement; none may be left blank.

| Characteristic | The question to answer |
|---|---|
| **Functional suitability** | Does it do everything needed, and are the results correct? (Steps 2 to 5) |
| **Performance efficiency** | How fast must it respond, with how much data, on what hardware? |
| **Compatibility** | What must it work alongside and exchange data with? |
| **Interaction capability** | Can the intended users learn it, operate it, recover from mistakes, and use it with assistive technology? (`ux-ui`) |
| **Reliability** | How available must it be, and what happens during and after a failure? |
| **Security** | Who may see and change what, and how is that proven and logged? (Step 3) |
| **Maintainability** | Can another developer understand, test and change it safely? |
| **Flexibility** | Which devices, screen sizes, browsers, languages and scales must it adapt to, and how is it installed and upgraded? |
| **Safety** | Can a failure cause harm to people, money, stock or legal standing, and what limits that? |

Defaults when the user gives none:

- **Speed (interaction):** respond within 0.1 second for an action to feel instant; within 1 second to keep the user's flow; anything longer shows a loading state, and anything near 10 seconds shows progress and can be cancelled or run in the background.
- **Speed (web pages):** meet Google's Core Web Vitals "good" thresholds at the 75th percentile of real users: Largest Contentful Paint 2.5 seconds or less, Interaction to Next Paint 200 ms or less, Cumulative Layout Shift 0.1 or less.
- **Speed (data):** search results within 1 second; lists over about 100 rows paginate or virtualize; reports that take longer run as background jobs.
- **Scale:** expected users, records per year, and the peak (month end, sale day).
- **Availability:** business hours or 24/7, and what users see when it is down.
- **Data safety:** how much data may be lost at most, and how fast it must be restored.
- **Security and privacy:** from Step 3.
- **Accessibility:** WCAG 2.2 Level AA, the current W3C standard. This includes full keyboard operation with a visible focus that is never hidden, tap targets of at least 24 by 24 CSS pixels, an alternative to any drag-only action, no re-typing of information already given, and sign-in that does not depend on memory or puzzles (`ux-ui` covers the design side).
- **Devices and browsers:** the list, and whether offline is needed.
- **Maintainability:** tests for every engine rule, configuration instead of hard-coding, a README that explains how to run and deploy.

## Step 7: Write the spec

The spec is delivered as **six documents**. Each answers one question, so each can be reviewed, loaded and updated on its own.

| # | Document | File | Question it answers | What goes in it |
|---|---|---|---|---|
| 1 | **PRD**, product requirements | `docs/PRD.md` | What are we building, for whom, and why? | Summary, archetypes, features by tier with acceptance criteria, engine rules, states, edge cases, open questions (items 1, 3, 4, 6, 7, 10, 12 below) |
| 2 | **TRD**, technical requirements | `docs/TRD.md` | With what, and how well must it work? | Stack and why, architecture by layer (Step 1), integrations, universal capabilities, security controls, non-functional requirements, environments and deployment (items 2, 8, 9, 11) |
| 3 | **AFD**, app flow | `docs/APP-FLOW.md` | How does each user move through it? | Every screen and route; the main flow per role from start to outcome; branches; the empty, loading, error and success state of each screen; who may open each screen (`ux-ui` Parts 3C and 3D) |
| 4 | **DBD**, design brief | `docs/DESIGN.md` | How does it look and feel? | Brand, tokens (color roles, type scale, spacing, radius), component list with states, and the motion level and concept, which may be "feedback only" or "none" (`ux-ui` Part 1, `ux-motion` sections 1 and 2) |
| 5 | **BSD**, backend schema | `docs/SCHEMA.md` | What is stored and exposed? | Entities, fields with types and constraints, relations, indexes, permissions per entity, API endpoints with request, response and errors, background jobs (item 5). In Frappe: DocTypes, child tables, naming series, roles |
| 6 | **IPD**, implementation plan | `docs/PLAN.md` | In what order, and how do we know it is done? | Phases as vertical slices; each task with an ID, the requirement IDs it covers, files touched, its acceptance test and a status checkbox; done criteria per phase; risks |

Rules for the six documents:

- **Size.** A bug fix or one small change needs none. A small tool gets one `SPEC.md` with the six as short sections. Anything larger gets the six files. If the project already has equivalents under other names, update those instead of adding duplicates.
- **Order.** Write them 1 to 6. Each later document must agree with the earlier ones; when they conflict, fix the source document, not the symptom.
- **Traceability.** IDs link across documents: feature (F) → rule (R) → screen → table or endpoint → task (T) → test.
- **Cross-check before building.** Every Must feature in the PRD has a flow in the AFD, data in the BSD and tasks in the IPD. Every screen in the AFD has the data and endpoints it needs in the BSD. Every table and endpoint in the BSD is used by a feature. Every non-functional requirement and security control in the TRD has a task or a test. Anything that fails this check is a gap to close before code is written.
- **Living documents.** Change the document first, then the code. Tick tasks off in `docs/PLAN.md` as they are verified. A new session starts by reading `docs/PLAN.md` and continues from the first open task.

The content, by item number:

1. **Summary:** product, users, core job, how success is measured.
2. **Context:** stack, existing systems, constraints, assumptions (marked as such).
3. **Archetypes applied.**
4. **Features by tier:** **Must** (broken without it), **Should**, **Later**, **Not now**. Each feature has an ID (F1, F2…), who uses it, and acceptance criteria written as Given / When / Then.
5. **Data model:** entities, key fields, relationships.
6. **Engine rules:** R1, R2…, each testable.
7. **States and transitions.**
8. **Integrations:** system, direction, trigger, source of truth, failure handling.
9. **Universal capabilities:** the Step 3 decisions.
10. **Edge cases:** per feature, with expected behavior.
11. **Non-functional requirements.**
12. **Open questions:** at most five, only those that change the build.
13. **Concepts used.**

---

## Build mode

1. Run Steps 0–7 and write the six documents. Before building anything large, show the summary, the Must list, the engine rules and the plan. Then build from `docs/PLAN.md`, task by task.
2. **Build order:** data model and engine first, with a test for every engine rule and the important edge cases → API → screens (apply `ux-ui`) → motion (apply `ux-motion`).
3. **Vertical slices:** finish one Must feature end to end before starting the next.
4. Every requirement maps to code and a test. Keep the status in `SPEC.md` current.
5. **Done means:** every Must feature passes its acceptance criteria, every engine rule has a passing test, every applicable edge case has defined and implemented behavior, and the non-functional requirements are checked.
6. Do not build Later features unasked. Do list them as suggestions.

## Audit mode

### Mandate

The goal is a complete picture of what is missing, broken or risky. Every requirement is checked; nothing is sampled. Existing code is not assumed correct because it runs.

### Steps

1. **Context:** Step 0 for the whole project.
2. **Expected spec:** combine the archetypes, the universal capabilities and the standard engine rules into the list of what this kind of product should have, including the less common features that good products in this domain offer. Add one row for each of the ten OWASP risk categories (Step 3) and each of the nine quality characteristics (Step 6), so security and quality are audited as thoroughly as features.
3. **Find the evidence:** search the code for each expected item (routes, screens, DocTypes, models, endpoints, jobs, tests, configuration). Then reconstruct the six documents (Step 7) from the code **as it is built today**, marked "as built", if the project does not have them. Writing them exposes problems that reading files one by one hides. Run the Step 7 cross-check on them: a screen with no data behind it, a table or endpoint nothing uses, a flow with a dead end, a feature with no permission rule, a rule with no test, or two documents that contradict each other are all findings.
4. **Ledger:** write `spec-audit.md` as a table: requirement | layer | status (present, partial, missing, broken, not needed) | evidence (file and line) | risk (high, medium, low) | fix.
5. **Check the engine and edge cases:** trace each rule through the code, and run tests or small scripts where possible. Mark each result "verified by running" or "checked by reading".
6. **Prioritize:** money, data loss, security and compliance risks first; then missing Must features; then Should; then polish.
7. **Report:** counts per status, the top risks, and the fix plan. If the user asked for fixes, work through the plan tier by tier without stopping early. Ask before changing data models, money logic, or integrations that are live in production.

---

## Platform notes

### Frappe and ERPNext

ERPNext is a complete application, backend plus its own frontend (the Desk), built on the Frappe framework (Python, MariaDB, Redis). When a separate frontend is built on top (a PWA, a portal, a React or Vue app), ERPNext is the backend and is reached through its REST API.

- **Check what already exists before building:** DocTypes (each gives a data model, form, list view and permissions), child tables, naming series, Workflow (states, transitions, roles), Role Permissions and User Permissions (for example limiting users to one company), version tracking, assignments and comments, Notifications and email templates, Print Formats (Jinja), Report Builder, Query and Script Reports, Number Cards and Dashboard Charts, Workspaces, Data Import, Webhooks, the REST API, the scheduler and background jobs, file attachments, translations, multi-company, multi-currency, accounting dimensions.
- **Customize in a custom app, never by editing Frappe or ERPNext core.** Use Custom Fields, Property Setters and `doc_events` in `hooks.py`; override a class only when hooks cannot do it. Ship customizations as fixtures and data changes as patches.
- **Submittable documents** go draft → submitted → cancelled (docstatus 0, 1, 2). Never change a submitted document's values: cancel and amend.
- **Backend validation** belongs in the controller (`validate`, `before_submit`, `on_submit`, `on_cancel`), not only in client scripts.
- **API methods** use `@frappe.whitelist()` and check permissions inside. Avoid `ignore_permissions=True` unless there is a stated reason. Queries are parameterized (`frappe.db.sql` with values, or `frappe.qb`).
- **Long work** goes to `frappe.enqueue`; recurring work to `scheduler_events`.
- **Money** uses Currency fields and the system precision; respect company currency and exchange rates.
- **Multi-company:** every query and report filters by company, and User Permissions enforce it.
- **Separate frontends** call `/api/resource/<DocType>` and `/api/method/<dotted.path>`, authenticated by session or API key and secret. Frappe UI is Frappe's own Vue component library for custom frontends.
- Test on a copy of the site before running `bench migrate` in production.

### Web frontends (React, Next.js, Vue, Nuxt)

- Server data through a fetching layer with caching (TanStack Query, SWR or the framework's loaders), not ad-hoc fetches in every component.
- Form validation with a schema, shared with the backend where possible.
- Configuration in environment variables; no secrets in frontend code.
- Error boundaries, and loading and error states per route.

### Android and mobile

- Local storage (Room or SQLite) for anything needed offline, with a sync queue and idempotent uploads.
- Background work through WorkManager or the platform equivalent.
- Permissions requested at the moment they are needed, with an explanation.
- Hardware (printers, scanners, card terminals) with timeouts and a fallback path.

---

## Final check

- Does every Must feature have acceptance criteria?
- Is every engine rule numbered and tested?
- Has every universal capability been decided?
- Has every feature been checked against every edge-case group?
- Do money, quantities, time and numbering follow Step 4?
- Does every integration have a source of truth, idempotency and failure handling?
- Do the non-functional requirements have numbers?
- Is it built on the existing stack, without rebuilding what the platform already provides?
- Are assumptions marked and open questions listed?
- Is every requirement worded in an EARS pattern and does it pass the 29148 quality bar, with no vague words left?
- Has every OWASP category and every ISO 25010 characteristic been answered?

## Standards this skill follows

When detail is needed beyond this skill, go to the source, and check it is still the current version:

- **Requirements:** ISO/IEC/IEEE 29148:2018 (requirements engineering); EARS, the Easy Approach to Requirements Syntax (Mavin et al., Rolls-Royce, 2009).
- **Quality model:** ISO/IEC 25010:2023 (product quality, nine characteristics).
- **Security:** OWASP Top 10:2025, https://owasp.org/Top10/2025/ ; OWASP ASVS 5.0.0, https://github.com/OWASP/ASVS
- **Accessibility:** WCAG 2.2, https://www.w3.org/TR/WCAG22/
- **Performance:** Core Web Vitals, https://web.dev/articles/vitals ; response-time limits, https://www.nngroup.com/articles/response-times-3-important-limits/
- **Operations:** The Twelve-Factor App, https://12factor.net/
- **Frappe and ERPNext:** https://docs.frappe.io/framework and https://docs.frappe.io/erpnext
- **Malaysia:** PDPA and its guidelines from the Personal Data Protection Commissioner; e-invoicing rules from LHDN (MyInvois); statutory payroll rates from KWSP, PERKESO and LHDN. Always confirm against the current official publication.