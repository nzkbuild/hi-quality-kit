import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";

const SCRIPT = join(KIT_ROOT, "templates", ".omp", "scripts", "depcruise.ts");

/** A repo whose `depcruise` writes its --baseline file, then holds it a second before exiting. */
const fixture = (): string => {
  const root = mkdtempSync(join(tmpdir(), "hqk-depcruise-"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, ".omp"));
  mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
  const stub = join(root, "node_modules", ".bin", "depcruise");
  writeFileSync(
    stub,
    '#!/bin/sh\nwhile [ "$1" != "--baseline" ]; do shift; done\necho "[]" > "$2"\nsleep 1\n',
  );
  chmodSync(stub, 0o755);
  Bun.spawnSync(["git", "init", "-q"], { cwd: root });
  return root;
};

test("two depcruise runs at once (pre-push and an agent's check) both pass and leave no part files", async () => {
  const root = fixture();
  const runs = [0, 1].map(() =>
    Bun.spawn(["bun", SCRIPT], { cwd: root, stdout: "pipe", stderr: "pipe" }),
  );
  const codes = await Promise.all(runs.map(async (run) => run.exited));
  expect(codes).toEqual([0, 0]);
  expect(readdirSync(join(root, ".omp"))).toEqual([]);
});
