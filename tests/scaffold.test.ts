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
import { join } from "node:path";

const KIT = join(import.meta.dir, "..");
const TEMPLATES = join(KIT, "templates");
const HOOKS = join(TEMPLATES, ".omp", "hooks", "pre");

describe("project hooks", () => {
  // OMP loads every file in .omp/hooks/pre as a hook; a helper module there fails to load.
  test.each(readdirSync(HOOKS))(
    "%s default-exports a hook factory",
    async (file) => {
      const hook: { default?: unknown } = await import(join(HOOKS, file));
      expect(typeof hook.default).toBe("function");
    }
  );
});

describe("scaffold types", () => {
  test("a project without its own tsconfig type-checks a bun:test file", () => {
    const dir = mkdtempSync(join(tmpdir(), "hqk-scaffold-"));
    try {
      copyFileSync(
        join(TEMPLATES, "tsconfig.json"),
        join(dir, "tsconfig.json")
      );
      copyFileSync(
        join(TEMPLATES, "tsconfig.base.json"),
        join(dir, "tsconfig.base.json")
      );
      symlinkSync(join(KIT, "node_modules"), join(dir, "node_modules"));
      mkdirSync(join(dir, "src"));
      writeFileSync(
        join(dir, "src", "a.test.ts"),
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
