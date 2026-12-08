---
description: Job profiles (AGENTS.md §4): the lead skill and companion skills for every job
alwaysApply: true
---
# Job profiles (AGENTS.md §4)
Every job starts with its lead skill: read `skill://<lead>` before the job's first tool call, in every session and every folder, kit project or not. Load each skill the row names when the job reaches it, unasked. A request that fits no row takes the closest row; a broken, slow or lagging machine or service is "Bug or slowness".

| Job | Lead | When needed | Review |
|---|---|---|---|
| Product or feature spec | `product-spec` | `grilling`, `domain-modeling`, `research` | audit (`METHOD.md` §6) |
| Stack choice | `research` | `codebase-design` | VERIFICATION rows Verified |
| App UI, or a change to an existing screen | `ux-ui` | `modern-web-guidance` before any HTML, CSS or client JS; the `better-*` skill that owns each domain (accessibility, layout, writing, typography, colors, ui, motion); `ux-motion` when an interaction or state change is added, at the DBD §5 motion level; `state-machine` to build every state; `vercel-react-best-practices` and `vercel-composition-patterns` for React, `vite` for the build; `product-spec` Step 5 when logic changes | `interface-review`, then `better-interface` with every HIGH fixed and `Approve`; `break-ui` on each changed component; browser at 390 and 1440 |
| Mobile app (Expo) | `expo-overview` | `expo-project-structure`, `expo-router`, `expo-native-ui`, `expo-ui`, `expo-design-system`, `expo-data-fetching`, `expo-dev-client`, `expo-examples`, `vercel-react-native-skills`, `animate-expo`; `expo-upgrade` for SDK upgrades | `interface-review`, then `better-interface` `Approve`; `break-ui`; `verify-driver` on an iOS or Android simulator |
| Marketing page | `design-taste-frontend` | `modern-web-guidance`, `antislop-copywriting`, `ux-motion`, the `better-*` domain skills | `interface-review`, then `better-interface` `Approve`; `fix-layout-shift`; `core-web-vitals` and `performance` |
| Copy, emails, documents | `antislop-copywriting` | `domain-modeling`; `email-best-practices` for any email the product sends (SPF, DKIM, DMARC, deliverability) | copy gate (`METHOD.md` §5) |
| Clone a UI 1:1 | `antislop-pixel` | `modern-web-guidance` | its pixel gates |
| Backend, data, API | `tdd` | `codebase-design`, `codebase-memory`, `create-formal-verification-skill` (concurrency, retries, state machines, money); `vitest` for tests; `hono` for the API; `postgres` and `supabase-postgres-best-practices` for schema, indexes, queries and migrations; `stripe-best-practices`, `stripe-implementation-planner` and `stripe-docs` for payments; `otel-js` and `otel-semantic-conventions` for logs, traces and metrics; Python: `modern-python`, `otel-python` | `security-audit` for money, auth, permissions, webhooks, keys |
| App has no `verify-<app>` | `create-verification-skill` | `playwright-best-practices` for browser journeys | the generated skill ran once end to end |
| Bug or slowness | `diagnosing-bugs` | `codebase-memory`, `tdd` | `ponytail-review` |
| Before merge | `deslop` | `thermo-nuclear-code-quality-review` (verdict clean); code changed: the `verify-driver` agent; screens changed: the `interface-reviewer` agent (`interface-review`, then `better-interface` `Approve`, `break-ui` on changed components); comment lines added: `no-comments` until comment-sicko is clean; `build-design` from a design image when Doop is not signed in | the `security-auditor` agent (`security-audit`, focused) for money, auth, permissions, secrets, data integrity, or medium+ size; every clean verdict recorded in `.omp/evidence/` and committed; CI green |
| End of phase | `ponytail-audit` | `burn-down`, `ponytail-debt`, `improve-codebase-architecture` (you pick the candidate; DECISIONS rows are its ADRs, `docs/GLOSSARY.md` its glossary, never a root `GLOSSARY.md`; no owner question) | audit, stand-in gates |
| Release and operations | `wizard` | `pr`, `diagnosing-bugs`; containers: `docker-project-foundations`, `docker-build-strategies`, `docker-compose-patterns`, `docker-destructive-guardrails`, `docker-docs`; mobile: `eas-app-stores`, `eas-update`, `eas-workflows`; `otel-js` for production telemetry | RUNBOOK drills |
| Agent docs (CLAUDE.md, AGENTS.md, skills) | `writing-for-agents` | — | — |

Helpers: `pr` (PR body), `caveman-commit` (commit subject), `variant` (UI options to pick from; replaces `prototype`), `handoff` (hand work to another agent), `no-comments` (code comments).
