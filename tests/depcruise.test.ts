import { expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { KIT_ROOT } from "../scripts/lib";
import { tree } from "./helpers";

const SCRIPT = nodePath.join(
  KIT_ROOT,
  "templates",
  ".omp",
  "scripts",
  "depcruise.ts"
);

const fixture = (): string => {
  const root = tree({
    "node_modules/.bin/depcruise":
      '#!/bin/sh\nwhile [ "$1" != "--baseline" ]; do shift; done\necho "[]" > "$2"\nsleep 0.3\n',
  });
  mkdirSync(nodePath.join(root, "src"));
  mkdirSync(nodePath.join(root, ".omp"));
  chmodSync(nodePath.join(root, "node_modules", ".bin", "depcruise"), 0o755);
  Bun.spawnSync(["git", "init", "-q"], { cwd: root });
  return root;
};

test("two depcruise runs at once (two agents' checks) both pass and leave no part files", async () => {
  const root = fixture();
  const runs = [0, 1].map(() =>
    Bun.spawn(["bun", SCRIPT], { cwd: root, stdout: "pipe", stderr: "pipe" })
  );
  const codes = await Promise.all(runs.map(async (run) => run.exited));
  expect(codes).toEqual([0, 0]);
  expect(readdirSync(nodePath.join(root, ".omp"))).toEqual([]);
});

test("an absent baseline is no warning: depcruise gets an existing empty baseline file", () => {
  const root = fixture();
  writeFileSync(
    nodePath.join(root, "node_modules", ".bin", "depcruise"),
    '#!/bin/sh\nwhile [ "$1" != "--baseline" ]; do shift; done\n[ -f "$2" ] || echo "Known violations file $2 does not exist yet" >&2\necho "[]" > "$2"\n'
  );
  const proc = Bun.spawnSync(["bun", SCRIPT], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(proc.exitCode).toBe(0);
  expect(proc.stderr.toString()).not.toContain("does not exist");
});

test("an app/-only (Next.js) project is cruised through app/ and pages/, not src/", () => {
  const root = fixture();
  rmSync(nodePath.join(root, "src"), { recursive: true });
  mkdirSync(nodePath.join(root, "app"));
  mkdirSync(nodePath.join(root, "pages"));
  writeFileSync(
    nodePath.join(root, "node_modules", ".bin", "depcruise"),
    '#!/bin/sh\nfor last; do :; done\necho "$last" >> cruised.log\nwhile [ "$1" != "--baseline" ]; do shift; done\necho "[]" > "$2"\n'
  );
  const proc = Bun.spawnSync(["bun", SCRIPT], { cwd: root, stderr: "pipe" });
  expect(proc.exitCode).toBe(0);
  expect(readFileSync(nodePath.join(root, "cruised.log"), "utf-8")).toBe(
    "app\npages\n"
  );
});

test("a project with none of src/, app/ or pages/ fails instead of passing with nothing cruised", () => {
  const root = fixture();
  rmSync(nodePath.join(root, "src"), { recursive: true });
  mkdirSync(nodePath.join(root, "lib"));
  const proc = Bun.spawnSync(["bun", SCRIPT], { cwd: root, stderr: "pipe" });
  expect(proc.exitCode).not.toBe(0);
  expect(proc.stderr.toString()).toContain("no src/, app/ or pages/ to cruise");
});
