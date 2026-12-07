# Universal capabilities

Mark every line **needed**, **not needed** or **later**, each with a one-line reason. Every line gets a mark.

- **Identity and access:** sign-in (password, SSO, OTP), sign-out, password reset, session expiry, roles, record- and field-level permissions, company or tenant isolation, invitations, deactivating users.
- **Data handling:** backend validation (frontend validation is for speed only), uniqueness, required fields and defaults, archive or soft delete, audit trail, version history, import (CSV or Excel with preview and an error report), export, bulk edit, attachments.
- **Finding things:** search, filters, sort, pagination or virtual scrolling, saved views.
- **Notifications:** email, in-app, push, SMS or WhatsApp, templates, user preferences, unsubscribe.
- **Localization:** language, currency, time zone, date and number format, address format, tax regime.
- **Documents:** numbering series, PDFs and print formats, receipts, QR codes and barcodes.
- **Process:** status machine, approvals, assignment, comments, reminders, deadlines.
- **Background work:** job queue, scheduled jobs, retries, progress shown for long tasks.
- **Integration:** an API for other systems, outgoing webhooks, incoming connectors, API keys.
- **Offline and sync:** local storage, outgoing queue, conflict rules, sync status visible to the user.
- **Realtime:** live updates wherever stale data causes mistakes (stock, seats, chat).
- **Payments:** provider, idempotency, verified webhooks, refunds, reconciliation.
- **Security:** the OWASP Top 10:2025 list below.
- **Privacy and compliance:** what personal data is stored and why, consent, retention period, access, correction, export and deletion requests, who receives it and transfers abroad, breach response, local law and industry rules. Malaysia: PDPA as amended in 2024; its 2025 changes add a mandatory data protection officer, mandatory breach notification, a data portability right, and security duties on data processors. Confirm against the Personal Data Protection Commissioner's current publications before relying on this.
- **Observability:** error tracking, logs, health check, alerts, an admin view of failed jobs.
- **Reliability and operations:** backups with a tested restore, database migrations, rollback plan, seed data, and the twelve-factor practices (https://12factor.net/): one codebase in version control; dependencies declared; configuration and secrets in the environment; databases, queues and mail as attachable services; build, release and run separate; processes start fast and stop cleanly; dev, staging and production alike; logs as a stream the platform collects; admin tasks and migrations as one-off commands.
- **Help and onboarding:** empty states, first-run guidance, help text, error messages that say how to fix the problem.
- **Configuration:** per-company and per-user settings instead of hard-coded values, feature flags.
- **Product analytics:** the events that show the product is working.

## OWASP Top 10:2025

Source: https://owasp.org/Top10/2025/. Write the control for each category that applies (SECURITY.md §2).

1. **Broken access control:** every endpoint checks on the server that this user may do this action on this record, including other companies' or tenants' records and direct URLs.
2. **Security misconfiguration:** no default passwords; no debug mode or stack traces in production; only needed ports and features enabled; security headers set.
3. **Software supply chain failures:** dependencies pinned with a lock file, from trusted sources, scanned, kept up to date.
4. **Cryptographic failures:** HTTPS everywhere; passwords hashed with a modern algorithm, never stored or logged in plain text; sensitive data encrypted at rest; no secrets in code or the repository.
5. **Injection:** parameterized queries only; output encoded for its context; user input never passed unchecked to a shell, a template or an AI prompt.
6. **Insecure design:** abuse cases written (what a dishonest user or staff member would try); rate limits and business limits enforced on the server.
7. **Authentication failures:** strong sign-in, session expiry, lockout or throttling, safe password reset, MFA where money or personal data is involved.
8. **Software or data integrity failures:** webhooks and uploads verified (signature, type, size); updates and imports from trusted sources only.
9. **Security logging and alerting failures:** sign-ins, permission changes, money movements, voids and failed access attempts are logged, and someone is alerted.
10. **Mishandling of exceptional conditions:** every error path handled; fails closed (denies); leaks no internal detail to the user.

Detailed checklist: OWASP ASVS 5.0.0 (https://github.com/OWASP/ASVS). Level 1 minimum for any app; Level 2 for money or personal data.
