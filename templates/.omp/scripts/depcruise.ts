// Runs dependency-cruiser once per workspace with that workspace's own tsconfig (its `paths` aliases).
// A single cruise from the root would resolve every workspace with the root tsconfig and miss `@/*`.
// Edges that broke a rule when the kit was added live in .omp/depcruise-known.json and are ignored;
// gate-ratchet fails any entry added to it, so it only shrinks.
// Usage: bun .omp/scripts/depcruise.ts [--baseline]   (--baseline rewrites the known edges from the code)
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const KNOWN = ".omp/depcruise-known.json";
const baseline = process.argv.includes("--baseline");

const roots = ["apps", "packages"].filter((dir) => existsSync(dir));
const workspaces =
  roots.length === 0
    ? ["src"]
    : roots.flatMap((dir) =>
        readdirSync(dir)
          .map((name) => join(dir, name))
          .filter((path) => existsSync(join(path, "package.json"))),
      );

let failed = 0;
const known: unknown[] = [];
const ignore = existsSync(KNOWN) ? ["--ignore-known", KNOWN] : [];
for (const [index, workspace] of workspaces.entries()) {
  const tsconfig = existsSync(join(workspace, "tsconfig.json"))
    ? join(workspace, "tsconfig.json")
    : "tsconfig.json";
  const part = `${KNOWN}.${index}`;
  const mode = baseline ? ["--baseline", part] : [...ignore, "--output-type", "err"];
  const proc = Bun.spawnSync(
    [
      "bun",
      "x",
      "depcruise",
      "--config",
      ".dependency-cruiser.mjs",
      "--ts-config",
      tsconfig,
      ...mode,
      workspace,
    ],
    { stdout: "inherit", stderr: "inherit" },
  );
  if (baseline && existsSync(part)) {
    const edges: unknown = JSON.parse(readFileSync(part, "utf8"));
    if (Array.isArray(edges)) {
      known.push(...(edges as unknown[]));
    }
    rmSync(part);
  } else if (proc.exitCode !== 0) {
    failed += 1;
  }
}
if (baseline) {
  writeFileSync(KNOWN, `${JSON.stringify(known, null, 2)}\n`);
  console.log(`depcruise: ${known.length} known edges in ${KNOWN}`);
}
process.exitCode = failed === 0 ? 0 : 1;
