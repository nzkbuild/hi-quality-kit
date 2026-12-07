# Architecture

## 1. Why this shape
## 2. Modules
| Module | Owns | Public API (`index.ts`) |
|---|---|---|

## 3. Rules (checked by CI, not by memory)
1. **Own your data.** A module reads and writes only its own tables.
2. **Front door only.** Another module is imported only through its `index.ts`.
3. **One action, one transaction.** Slow or outside work happens afterwards through events.
4. **Queries may cross, writes may not.**
5. **No cycles: only these imports.** <allowed edges>. Any edge not listed fails dependency-cruiser.
6. **Events are facts.** Past tense, versioned, carry ids, handlers idempotent.
7. **Only the owning module talks to an outside system.**
Enforcement: dependency-cruiser rules in `bun run check` (LINT §8) plus the tests named per rule.

## 4. Folder layout
Fixed by the kit and enforced by dependency-cruiser (`.dependency-cruiser.mjs`); in a monorepo, inside each workspace.
- `src/app/`: entry points, routes and wiring. Imports modules through their `index.ts`.
- `src/modules/<name>/`: one folder per module in §2. `index.ts` is the only file another module imports; tests sit beside the code they test.
- `src/shared/`: code with no domain knowledge. Imports nothing from `src/modules/` or `src/app/`.
The framework's own required folders (for example Next.js `src/app/` routes) take the `src/app/` role.
## 5. How events move
