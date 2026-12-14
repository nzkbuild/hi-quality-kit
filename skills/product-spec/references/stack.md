# Stack: detect, choose, platform notes

## Detect

| File or folder | Means |
|---|---|
| `hooks.py`, `modules.txt`, `*/doctype/*/*.json`, `sites/apps.txt` | Frappe or ERPNext app |
| `package.json` | JavaScript or TypeScript; check dependencies `next`, `react`, `vue`, `nuxt`, `svelte`, `vite`, `express`, `@nestjs/*` |
| `build.gradle`, `AndroidManifest.xml` | Android |
| `pubspec.yaml` | Flutter |
| `requirements.txt`, `pyproject.toml` | Python; look for `django`, `fastapi`, `flask` |
| `composer.json` | PHP or Laravel |
| `go.mod`, `Cargo.toml` | Go, Rust |
| `Dockerfile`, `docker-compose.yml`, `.github/workflows`, nginx config | Deployment |
| `.env.example`, config files | Integrations and secrets in use |

## Choose (after `STACKS.md`)

Record the choice and the reason in TRD §2 and a DECISIONS row.

1. Anything that reads or writes ERP data is a Frappe custom app or a frontend on the Frappe API, never a separate backend with its own database.
2. Otherwise pick what the team already knows over what is newest.
3. New standalone app: start from a maintained scaffold, checked current before use: `bench new-app` for Frappe; Better-T-Stack (https://better-t-stack.dev/new) for type-safe TypeScript (frontend, backend, database, ORM, auth, add-ons); or the framework's own starter.
4. Choose each part for a requirement (offline, realtime, team skill, hosting, cost), one line of reasoning per part.
5. "Modern" means currently recommended and actively maintained: prefer stable or LTS releases; require recent releases, an active community and a clear owner.

## Platform notes

### Frappe and ERPNext
Docs: https://docs.frappe.io/framework, https://docs.frappe.io/erpnext. ERPNext is backend plus its own frontend (the Desk) on Frappe (Python, MariaDB, Redis). A separate frontend (PWA, portal, React or Vue app) uses ERPNext as the backend through its REST API.

- Before building, check what exists: DocTypes (data model, form, list view, permissions), child tables, naming series, Workflow (states, transitions, roles), Role Permissions and User Permissions, version tracking, assignments and comments, Notifications and email templates, Print Formats (Jinja), Report Builder, Query and Script Reports, Number Cards and Dashboard Charts, Workspaces, Data Import, Webhooks, REST API, scheduler and background jobs, file attachments, translations, multi-company, multi-currency, accounting dimensions.
- Customize in a custom app only, never in Frappe or ERPNext core: Custom Fields, Property Setters, `doc_events` in `hooks.py`; override a class only when hooks cannot do it. Ship customizations as fixtures and data changes as patches.
- Submittable documents: draft → submitted → cancelled (docstatus 0, 1, 2). Change a submitted document only by cancel and amend.
- Backend validation lives in the controller (`validate`, `before_submit`, `on_submit`, `on_cancel`), not only in client scripts.
- API methods: `@frappe.whitelist()` with a permission check inside; `ignore_permissions=True` only with a stated reason; queries parameterized (`frappe.db.sql` with values, or `frappe.qb`).
- Long work: `frappe.enqueue`; recurring work: `scheduler_events`.
- Money: Currency fields and system precision; respect company currency and exchange rates.
- Multi-company: every query and report filters by company; User Permissions enforce it.
- Separate frontends call `/api/resource/<DocType>` and `/api/method/<dotted.path>`, authenticated by session or API key and secret. Frappe UI is Frappe's Vue component library for custom frontends.
- TRD "Data and API" for Frappe lists DocTypes, child tables, naming series and roles.
- Test on a copy of the site before `bench migrate` in production.

### Web frontends (React, Next.js, Vue, Nuxt)
- Server data through one fetching layer with caching (TanStack Query, SWR or the framework's loaders), not ad-hoc fetches per component.
- One validation schema for the form, shared with the backend when both run the same language.
- Configuration in environment variables; no secrets in frontend code.
- Error boundaries, and loading and error states per route.

### Android and mobile
- Local storage (Room or SQLite) for anything needed offline, with a sync queue and idempotent uploads.
- Background work through WorkManager or the platform equivalent.
- Request permissions at the moment of need, with an explanation.
- Hardware (printers, scanners, card terminals) gets timeouts and a fallback path.
