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
Enforcement: dependency-cruiser rules in `bun run check` plus the tests named per rule. The folder layout is `.dependency-cruiser.mjs` (kit-managed); the project's own rules live in `.dependency-cruiser.project.mjs`, which the kit never overwrites.

## 4. How events move
