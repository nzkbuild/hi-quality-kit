import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";

const run = async (codes: Record<string, number>): Promise<{ code: number; output: string }> => {
  const stubs = mkdtempSync(join(tmpdir(), "hqk-check-"));
  for (const [name, code] of Object.entries(codes)) {
    const file = join(stubs, name);
    writeFileSync(file, `#!/bin/sh\necho "${name} ran"\nexit ${code}\n`);
    chmodSync(file, 0o755);
  }
  const path = (Bun.env["PATH"] ?? "")
    .split(":")
    .filter((dir) => !dir.endsWith("node_modules/.bin"));
  const proc = Bun.spawn([process.execPath, "scripts/check.ts"], {
    cwd: KIT_ROOT,
    env: { ...Bun.env, PATH: [stubs, ...path].join(":") },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code: await proc.exited, output: `${stdout}${stderr}` };
};

test("the first failing step prints its output and sets its own exit code", async () => {
  const { code, output } = await run({ oxlint: 0, oxfmt: 0, tsc: 3, jscpd: 0 });
  expect(code).toBe(3);
  expect(output).toContain("tsc ran");
  expect(output).toContain("check: tsc failed");
});

test("every step passing exits 0", async () => {
  const { code, output } = await run({ oxlint: 0, oxfmt: 0, tsc: 0, jscpd: 0 });
  expect(code).toBe(0);
  expect(output).toContain("ok");
  expect(output).not.toContain("FAIL");
});
