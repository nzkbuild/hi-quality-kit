// Runs dependency-cruiser once per workspace with that workspace's own tsconfig (its `paths` aliases).
// A single cruise from the root would resolve every workspace with the root tsconfig and miss `@/*`.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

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
for (const workspace of workspaces) {
  const tsconfig = existsSync(join(workspace, "tsconfig.json"))
    ? join(workspace, "tsconfig.json")
    : "tsconfig.json";
  const proc = Bun.spawnSync(
    [
      "bun",
      "x",
      "depcruise",
      "--config",
      ".dependency-cruiser.mjs",
      "--ts-config",
      tsconfig,
      "--output-type",
      "err",
      workspace,
    ],
    { stdout: "inherit", stderr: "inherit" },
  );
  if (proc.exitCode !== 0) {
    failed += 1;
  }
}
process.exitCode = failed === 0 ? 0 : 1;
