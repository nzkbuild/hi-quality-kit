---
name: graphify
description: "Look up where a symbol is defined, who calls it, what a change touches and how code areas connect from the project's local code graph (graphify-out/graph.json) before reading or grepping files. Use for architecture questions, call chains, blast radius and 'where is X' on a code project. Builds the graph locally from code only (no LLM tokens); a semantic pass over docs and PDFs runs only when the owner asks for it."
---

# graphify: code graph lookups

Adapted from [safishamsi/graphify](https://github.com/safishamsi/graphify) 0.9.130 (Apache-2.0, also offered under MIT; the MIT text is `LICENSE` in this folder), cut down to the local CLI. Never use the hosted `api.graphify.com` MCP: nothing here leaves the machine.

`graphify-out/graph.json` is a graph of the project's code: nodes (files, classes, functions), edges (calls, imports, inherits, tests). The lookups below read that file only. One lookup is cheaper than reading the files it points at.

## Build

- Code only, deterministic, no LLM: `GRAPHIFY_BACKEND=none graphify update .` (writes `graphify-out/`, which `.gitignore` ignores). The lefthook `post-commit`, `post-checkout` and `post-merge` jobs run it in the background; run it by hand when `graphify-out/graph.json` is missing or older than your last edit.
- Never `graphify hook install` (the kit's lefthook jobs replace it), never set `GRAPHIFY_HOOK_STRICT`.
- Docs, PDFs, images (`graphify extract`, `/graphify` semantic pass) call an LLM backend and cost tokens: run only after the owner says so, and say which backend and folder first.

## Lookups (terse first)

Names take `Class.method` or `file:name` to disambiguate; every command takes `--graph <path>`.

| Need | Command |
| --- | --- |
| Where is NAME defined | `graphify def NAME` |
| Every call site into NAME | `graphify callers NAME [--depth N]` |
| What NAME calls | `graphify callees NAME` |
| Call path A to B | `graphify chain A B` |
| Who imports a file or module | `graphify importers FILE_OR_MODULE` |
| Tests that exercise NAME | `graphify tests NAME` |
| Symbols of a file | `graphify outline FILE` |
| What a change to NAME touches | `graphify affected NAME [--depth N]` |
| Plain-language node and neighbours | `graphify explain NAME` |
| Shortest path between two nodes | `graphify path "A" "B"` |
| Hubs, cycles | `graphify god-nodes --top 10`, `graphify cycles` |
| Open question | `graphify query "how does X reach Y" --budget 1500` |

Exit codes of `query`, `path`, `explain`: 0 answer, 3 ambiguous name (candidates listed: pick one, repeat), 4 no match.

## Rules

- Start with `def`, `callers`, `callees`, `outline`: a few lines each. Use `query` only for open questions; keep `--budget` at the `.graphifyrc` default (`query_budget=1500`, `query_depth=2`) unless the answer says it was truncated.
- A graph is a map, not the source: read the file the lookup names (`file:line`) before editing it. `callers` ends with an `rg` cross-check; trust a mismatch over the graph.
- A stale graph lies about new code. Rebuild (above) when the lookup misses a symbol you just wrote.
- No graph (`graph file not found`) on a project with no code yet: skip graphify.
