import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { tree } from "./helpers";

const SCRIPT = join(KIT_ROOT, "templates", ".omp", "scripts", "depcruise.ts");

const fixture = (): string => {
  const root = tree({
    "node_modules/.bin/depcruise":
      '#!/bin/sh\nwhile [ "$1" != "--baseline" ]; do shift; done\necho "[]" > "$2"\nsleep 0.3\n',
  });
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, ".omp"));
  chmodSync(join(root, "node_modules", ".bin", "depcruise"), 0o755);
  Bun.spawnSync(["git", "init", "-q"], { cwd: root });
  return root;
};

test("two depcruise runs at once (two agents' checks) both pass and leave no part files", async () => {
  const root = fixture();
  const runs = [0, 1].map(() =>
    Bun.spawn(["bun", SCRIPT], { cwd: root, stdout: "pipe", stderr: "pipe" }),
  );
  const codes = await Promise.all(runs.map(async (run) => run.exited));
  expect(codes).toEqual([0, 0]);
  expect(readdirSync(join(root, ".omp"))).toEqual([]);
});
