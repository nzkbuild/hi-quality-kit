import { expect, test } from "bun:test";
import nodePath from "node:path";

import { z } from "zod";

import old from "./fixtures/oxlint-old-rules.json";

const root = nodePath.join(import.meta.dir, "..");
const printed = z.object({ rules: z.record(z.string(), z.unknown()) });

test("oxlint.config.ts keeps every rule the old .oxlintrc.json enabled, at the same value", async () => {
  const proc = Bun.spawn(
    [
      nodePath.join(root, "node_modules/.bin/oxlint"),
      "-c",
      "oxlint.config.ts",
      "--print-config",
    ],
    { cwd: root, stdout: "pipe", stderr: "pipe" }
  );
  const [out, code] = await Promise.all([
    new Response(proc.stdout).text(),
    proc.exited,
  ]);
  expect(code).toBe(0);
  const now = printed.parse(JSON.parse(out)).rules;
  const loosened = Object.entries(old.rules).filter(
    ([name, value]) => JSON.stringify(now[name]) !== JSON.stringify(value)
  );
  expect(loosened).toEqual([]);
});
