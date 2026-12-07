# Product archetypes

Pick every archetype that applies; most products combine two or three (a POS is POS + inventory + accounting + offline). Take every item of each one into the PRD.

- **Must:** the product is broken without it.
- **Engine:** rules that must be right (PRD §6 R-ids).
- **Edge:** what breaks it (PRD §6b).
- **Often missed:** what separates good from basic.

## Utility tool (calculator, converter, generator)
- Must: core operations, tap and keyboard input, clear and undo, formatted result, history when used repeatedly.
- Engine: exact decimal arithmetic, operator precedence, a defined rounding rule, a stated source for rates or units.
- Edge: divide by zero, overflow, repeated operator or equals, two decimal points, leading zeros, pasted invalid text.
- Often missed: copy result, keyboard shortcuts, locale decimal separator, screen reader labels.

## Business records (CRM, directory, asset register, any CRUD)
- Must: create, view, edit, archive or delete; list with search, filter, sort, pagination; validation; permissions per role; import and export.
- Engine: uniqueness rules (one customer per tax ID or phone), derived fields, a status field.
- Edge: duplicates, deleting a referenced record, two people editing at once, very long lists.
- Often missed: audit trail, merging duplicates, saved filters, attachments, notes, restore after delete.

## Workflow and approvals (requests, leave, purchase requests, expense claims)
- Must: submit, approve, reject with reason, send back for changes, status visible to the requester, notification at each step, approval history.
- Engine: explicit state machine with allowed transitions per role, approval rules by amount or department, delegation, escalation after a time limit.
- Edge: approver is the requester, approver leaves the company, editing after approval, two approvers acting at once, cancelling after approval.
- Often missed: fields locked after submit, amend as a new revision, bulk approve, approve from the notification on mobile.

## Commerce (catalog, cart, checkout, orders)
- Must: catalog with search and filters, variants, stock availability, cart, checkout, payment, confirmation, order history and tracking, cancellations and returns.
- Engine: fixed price order (base → variant → discount → tax → shipping), stock reservation at checkout, coupon rules and stacking, tax and rounding.
- Edge: price or stock changes during checkout, payment succeeds but callback lost, double submit, out of stock after payment, partial shipment, partial refund.
- Often missed: idempotent payment handling, guest checkout, abandoned cart, order number series, receipt or invoice.

## B2B ordering (dealer or distributor portal)
- Must: customer-specific price lists, minimum order quantities, pack sizes and units, reorder from history, credit limit and outstanding balance shown, statement of account, downloadable invoices and delivery notes.
- Engine: price resolution by customer, group, tier and quantity break; credit check before ordering; unit conversion (carton vs piece); promotion rules; tax per customer.
- Edge: expired price list, credit exceeded, unit mismatch, discontinued product in a saved order, several users of one account ordering at once.
- Often missed: quick order by SKU or pasted list, order templates, backorders, sales rep ordering for a customer, ERP sync.

## POS, retail and F&B
- Must: fast item lookup (search, barcode, categories), cart, modifiers and add-ons, discounts, split bill, several payment methods, receipt printing, refunds and voids with a reason, shift open and close with cash count, end-of-day report.
- Engine: tax-inclusive or exclusive pricing, cash rounding (Malaysia: cash totals to the nearest 5 sen), service charge, discount permissions, kitchen routing, stock deduction per sale including recipes.
- Edge: offline mid-sale, printer offline, card terminal timeout, same sale synced twice, void after shift close, price change mid-shift.
- Often missed: offline-first with a sync queue and idempotent upload, manager PIN overrides, reprint, held orders, audit of voids and discounts.

## Inventory and warehouse
- Must: stock per location, receive, issue, transfer, adjust with reason, stock count, low-stock alerts, movement history.
- Engine: stock ledger (every change is an entry; balance computed, never edited), valuation method (FIFO or moving average), unit conversion factors, batch and expiry, reserved vs available quantity.
- Edge: negative stock, backdated entries changing valuation, conversion rounding (ml vs drum), two issues from the same stock at once, partial receipts.
- Often missed: barcode scanning, reorder levels per location, landed cost, repack and manufacturing, cycle counts.

## Accounting and finance
- Must: invoices, payments and allocation, outstanding and aging, statements, credit notes, multi-currency, tax, ledger and financial reports, period close.
- Engine: double entry (every transaction balances), exchange rate on the transaction date plus revaluation, tax per line or per total (pick one), documents immutable after submit (cancel and amend).
- Edge: partial payment, overpayment, payment in another currency, rounding differences, backdated entry into a closed period, duplicate invoice import.
- Often missed: bank reconciliation, country e-invoicing (Malaysia: LHDN MyInvois), payment approvals, number series per company.

## HR, payroll and attendance
- Must: employee records, attendance (check-in and out, geofence or device), leave balances and applications, payroll run, payslips, claims, approvals.
- Engine: leave accrual and carry-forward, working days and public holidays per state or region, overtime, statutory deductions (Malaysia: EPF, SOCSO, EIS, PCB; rates from KWSP, PERKESO, LHDN), proration for joiners and leavers.
- Edge: mid-month join or resignation, shift across midnight, leave over a holiday, backdated salary change, missing check-out.
- Often missed: who sees salaries, payroll locked after approval, bank file export, contract and permit expiry alerts.

## Booking and scheduling
- Must: availability view, book, reschedule, cancel, confirmation, reminders, calendar sync.
- Engine: no double booking, enforced in the database; buffers between slots; time zones; cancellation policy; capacity.
- Edge: two people booking the same slot at once, resource unavailable after booking, no-shows.
- Often missed: waitlist, recurring bookings, expiring holds, admin override.

## Dashboards and reporting
- Must: key metrics with written definitions, filters (date range, company, branch), drill-down to source records, export, scheduled email reports.
- Engine: one agreed definition per metric, consistent day boundaries and time zone, currency conversion rule, handling of cancelled and returned documents.
- Edge: no data for a period, huge date ranges, partial current period, late-arriving data.
- Often missed: comparison with the previous period, "last updated" time, who sees which company's numbers, pre-aggregation.

## Content and marketing site
- Must: pages, navigation, SEO metadata, optimized images, contact or lead form, analytics, privacy and terms pages.
- Engine: draft → review → published, URL slugs and redirects.
- Edge: broken links after a rename, missing images, very long titles.
- Often missed: sitemap and robots file, social share tags, 404 page, form spam protection, page speed.

## Community, social and reviews
- Must: profiles, posts and comments, reactions, follows, notifications, report and block.
- Engine: feed ordering, rate limits, moderation queue.
- Edge: spam and abuse, content of deleted users, edits after replies.
- Often missed: moderation tools, privacy settings, export and delete my data.

## Messaging and realtime collaboration
- Must: conversations, send and receive, delivery and read status, attachments, notifications, search.
- Engine: message ordering, delivery guarantee, unread counts, presence.
- Edge: offline and reconnect, duplicates, out-of-order delivery, large groups.
- Often missed: retry queue, edit and delete, push notifications.

## Learning (LMS)
- Must: courses, lessons, progress, quizzes, certificates, enrollment.
- Engine: completion rules, grading, prerequisites.
- Edge: progress across devices, retakes.
- Often missed: resume where you left off, reminders.

## Marketplace (several sellers)
- Must: seller onboarding and verification, listings, search, orders split by seller, payouts, ratings, disputes.
- Engine: commission calculation, payout schedule, split payments, funds held until delivery.
- Edge: seller cancels, refund after payout, fraud.
- Often missed: seller dashboard, identity checks, tax on commission.

## Tracking, logistics and field service
- Must: status and location, job assignment, routes, proof of delivery (photo, signature), status updates, offline use.
- Engine: status machine, ETA, SLA, geofences.
- Edge: GPS drift, no signal, wrong device clock, updates arriving out of order.
- Often missed: battery use, background location permission, batched uploads.

## Product authentication and traceability
- Must: unique code per unit, scan to verify, chain of custody (maker → distributor → retailer → consumer), scan history, counterfeit reporting.
- Engine: unguessable codes (random, never sequential), first-scan vs repeat-scan rules, anomaly detection (one code scanned in many places).
- Edge: copied codes, offline scans, recalls.
- Often missed: rate-limited verify endpoint, clear consumer result page, scan analytics by location.

## Forms and data collection
- Must: form, validation, save draft, submit, confirmation, response list, export.
- Engine: conditional logic, required rules, scoring.
- Edge: partial submissions, duplicates, large uploads.
- Often missed: autosave, spam protection, accessibility.

## Integration, connector or sync service
- Must: authentication with the other system, field and ID mapping, initial import, ongoing sync (push, pull or webhook), error log with retry, manual resync, sync status view.
- Engine: source of truth per field, idempotency (same event twice gives the same result), external-ID mapping table, conflict rules, pagination and rate-limit handling.
- Edge: API down, token expired, duplicate webhooks, partial batch failure, record deleted on one side, other side changes its schema.
- Often missed: failed-items queue, failure alerts, replay, reconciliation report comparing both sides.

## Automation and scheduled jobs
- Must: trigger (schedule or event), action, run log, on/off switch, failure notification.
- Engine: idempotency, a lock so two runs never overlap, the schedule's time zone.
- Edge: run longer than the interval, partial failure, server restart mid-run.
- Often missed: dry-run mode, manual run, run history.

## AI and LLM features
- Must: clear input, editable output, loading or streaming state, failure handling, human review for anything consequential.
- Engine: grounding in the user's data, output validated against a schema, cost and rate limits, versioned prompts.
- Edge: wrong or invented output, empty context, prompt injection (instructions hidden in user content), timeouts.
- Often missed: showing sources, feedback buttons, evaluation logs, a statement of what data goes to the model.

## Games and interactive pieces
- Must: core loop, controls, score, save, pause, settings.
- Engine: rules, frame-rate-independent timing, fair randomness.
- Edge: tab hidden, resize, touch vs keyboard.
- Often missed: tutorial, accessibility options.

## SaaS, subscription and multi-tenant
- Must: sign-up, organizations and members, roles, plans, billing, trial, usage limits, settings.
- Engine: tenant isolation in every query, plan entitlements, proration on plan change, retrying failed payments.
- Edge: payment failure, downgrade while over limits, member removed.
- Often missed: audit log, data export, account deletion.

## Internal admin tool
- Must: fast lists with filters, bulk actions, detail edit, permissions, audit log.
- Often missed: keyboard shortcuts, saved views, export, confirmation before destructive bulk actions.
