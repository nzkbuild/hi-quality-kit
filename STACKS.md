# Stack catalog

The default stack for each kind of project. The agent picks from this table at pipeline step 2 (`METHOD.md` §1) and tells the owner the choice in one plain line. A different stack needs a DECISIONS row that says why.

This file names tools, never versions. Versions are found and pinned per project (see "Pinning" below), so nothing here goes stale. "Not yet proven" means the gates are proven only on a plain TypeScript/Bun package (`tests/e2e`).

| Project type | Default stack | Lint pack | Deploy target |
|---|---|---|---|
| Web app (sign-in, data, dashboards) | TypeScript on Bun; React with Vite; PostgreSQL; bun test | Not yet proven | Managed container or app host plus managed PostgreSQL with daily backups; host chosen in TRD §5 by monthly cost |
| Marketing site or landing page | TypeScript on Bun; React with Vite, built to static files | Not yet proven | Static host with a CDN |
| API or backend service | TypeScript on Bun; Hono; PostgreSQL; bun test | Not yet proven | Managed container host plus managed PostgreSQL with daily backups |
| Mobile app | TypeScript; React Native with Expo | Partly: TypeScript covered; React Native rules and any native (Swift, Kotlin) code need `LINT-PLAYBOOK.md` work first | Apple App Store and Google Play through the Expo build and submit service |
| Command-line tool | TypeScript on Bun, compiled to one binary (`bun build --compile`) | Not yet proven | GitHub release with binaries per OS; npm when users install with a package manager |
| Data or AI pipeline | Python (the data and model libraries live there) | Partly: ruff only (`LINT.md` §7); type checking and tests need `LINT-PLAYBOOK.md` work first | Scheduled job on a managed container host; data in managed PostgreSQL or object storage |

"Covered" means the kit's gates (`init-project.ts`, `bun run check`, CI) work for this stack today. "Partly" means the kit cannot yet call the project high quality: build the missing lint pack with `LINT-PLAYBOOK.md`, record it in the project's lint config with a DECISIONS row, and only then start feature work.

## Verification tools
Pick by the question the check must answer. Each tool is pinned like any other (see "Pinning").

| Question | Tool |
|---|---|
| Does the app work as a user drives it? | The project's `verify-<app>` skill (`create-verification-skill`) |
| What do Lighthouse, a throttled trace, the console and the network say about the running app? | The `browser` agent: `chrome-devtools` CLI, headless on the machine's Chromium |
| Does a function hold for every input? | Property tests with fast-check in `bun test` |
| Can events happen in a bad order (retries, concurrency, sync across devices, payment or sign-in state machines)? | TLA+ checked by TLC (needs a Java runtime), through `create-formal-verification-skill` |
| Must it hold at every size, where a bound is not enough? | A Lean 4 proof; rare, with a DECISIONS row |

## Pinning
1. `research` checks each package in the default stack: latest stable release, release date, open issues, maintained or not. A package that fails this is replaced, with a DECISIONS row.
2. Scaffold with the exact versions found. Run the dev server and `bun run check`.
3. Write every version into TRD §2 (scaffold command) and TRD §3 (stack table) with the date read, and a VERIFICATION row marked Verified with the evidence (the registry page and the passing check). `package.json` holds the same exact pins.
4. From then on `bun run check` refuses a range (`^`, `~`) in any `package.json`, and a new package needs a TRD §3 row first.

## Adding a project type
Add a row here only after one real project of that type has passed every gate in `METHOD.md` §5. Until then, treat it as "Partly" and say so to the owner.
