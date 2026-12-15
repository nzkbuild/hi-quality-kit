import { describe, expect, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

const KIT = nodePath.join(import.meta.dir, "..");
const TEMPLATES = nodePath.join(KIT, "templates");
const HOOKS = nodePath.join(TEMPLATES, ".omp", "hooks", "pre");

describe("project hooks", () => {
  // OMP loads every file in .omp/hooks/pre as a hook; a helper module there fails to load.
  test.each(readdirSync(HOOKS))(
    "%s default-exports a hook factory",
    async (file) => {
      const hook: { default?: unknown } = await import(
        nodePath.join(HOOKS, file)
      );
      expect(typeof hook.default).toBe("function");
    }
  );
});

describe("scaffold types", () => {
  test("a project without its own tsconfig type-checks a bun:test file", () => {
    const dir = mkdtempSync(nodePath.join(tmpdir(), "hqk-scaffold-"));
    try {
      copyFileSync(
        nodePath.join(TEMPLATES, "tsconfig.json"),
        nodePath.join(dir, "tsconfig.json")
      );
      copyFileSync(
        nodePath.join(TEMPLATES, "tsconfig.base.json"),
        nodePath.join(dir, "tsconfig.base.json")
      );
      symlinkSync(
        nodePath.join(KIT, "node_modules"),
        nodePath.join(dir, "node_modules")
      );
      mkdirSync(nodePath.join(dir, "src"));
      writeFileSync(
        nodePath.join(dir, "src", "a.test.ts"),
        'import { expect, test } from "bun:test";\ntest("a", () => expect(process.argv.length).toBeGreaterThan(0));\n'
      );
      const tsc = Bun.spawnSync(
        ["bun", "x", "tsc", "--noEmit", "-p", "tsconfig.json"],
        {
          cwd: dir,
        }
      );
      expect(tsc.stdout.toString()).toBe("");
      expect(tsc.exitCode).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
