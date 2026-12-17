// Runs dependency-cruiser once per workspace with that workspace's own tsconfig (its `paths` aliases).
// A single cruise from the root would resolve every workspace with the root tsconfig and miss `@/*`.
// Edges that broke a rule when the kit was added live in .omp/depcruise-known.json. Any other violation
// fails; a known edge the code no longer has is pruned from the file and fails until the file is committed.
// gate-ratchet fails any entry added to it, so it only shrinks.
// Usage: bun .omp/scripts/depcruise.ts [--baseline]   (--baseline records today's violations, once)
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { knownEdges } from "./gate-ratchet";
import { gitRenames } from "./ratchet-git";

const KNOWN = ".omp/depcruise-known.json";

const roots = ["apps", "packages"].filter((dir) => existsSync(dir));
const workspaces =
  roots.length === 0
    ? ["src", "app", "pages"].filter((dir) => existsSync(dir))
    : roots.flatMap((dir) =>
        readdirSync(dir)
          .map((name) => nodePath.join(dir, name))
          .filter((path) => existsSync(nodePath.join(path, "package.json")))
      );

if (workspaces.length === 0) {
  throw new Error("depcruise: no src/, app/ or pages/ to cruise");
}

const thisRunsParts = mkdtempSync(nodePath.join(tmpdir(), "depcruise-"));
const current: unknown[] = [];
try {
  for (const [index, workspace] of workspaces.entries()) {
    const tsconfig = existsSync(nodePath.join(workspace, "tsconfig.json"))
      ? nodePath.join(workspace, "tsconfig.json")
      : "tsconfig.json";
    const part = nodePath.join(thisRunsParts, `${index}.json`);
    // An existing empty baseline: depcruise warns "does not exist yet" for a missing one.
    writeFileSync(part, "[]");
    const proc = Bun.spawnSync(
      [
        "bun",
        "x",
        "depcruise",
        "--config",
        ".dependency-cruiser.mjs",
        "--ts-config",
        tsconfig,
        "--baseline",
        part,
        workspace,
      ],
      { stdout: "ignore", stderr: "inherit" }
    );
    if (proc.exitCode !== 0) {
      throw new Error(
        `dependency-cruiser failed on ${workspace} (exit ${String(proc.exitCode)})`
      );
    }
    const edges: unknown = JSON.parse(readFileSync(part, "utf-8"));
    if (Array.isArray(edges)) {
      current.push(...(edges as unknown[]));
    }
  }
} finally {
  rmSync(thisRunsParts, { recursive: true, force: true });
}

const write = (edges: unknown[]): void => {
  writeFileSync(KNOWN, `${JSON.stringify(edges, null, 2)}\n`);
};

if (process.argv.includes("--baseline")) {
  write(current);
  console.log(`depcruise: recorded ${current.length} known edges in ${KNOWN}`);
} else {
  const knownText = existsSync(KNOWN) ? readFileSync(KNOWN, "utf-8") : "[]";
  const known = new Set(knownEdges(knownText, gitRenames("HEAD")));
  const keys = knownEdges(JSON.stringify(current));
  const added = keys.filter((key) => !known.has(key));
  for (const key of added) {
    console.error(`error [from, to, rule] ${key}`);
  }
  if (added.length > 0) {
    console.error(
      `depcruise: ${added.length} dependency violations. Fix the imports; ARCHITECTURE §3-4.`
    );
    process.exitCode = 1;
  } else if (
    existsSync(KNOWN) &&
    knownEdges(knownText).some((key) => !keys.includes(key))
  ) {
    write(current);
    console.error(
      `depcruise: ${KNOWN} pruned or renamed; \`git add ${KNOWN}\` and commit it with this change.`
    );
    process.exitCode = 1;
  } else {
    console.log(
      `depcruise: no new violations; ${keys.length} known edges left`
    );
  }
}
