import { describe, expect, test } from "bun:test";
import {
  CODE_FILE,
  addedText,
  gitViolation,
  suppressionViolation,
  touchedPaths,
} from "../templates/.omp/hooks/pre/guard";

describe("gitViolation", () => {
  test.each([
    "git push origin main",
    "git push origin HEAD:main",
    "git push -f origin feat/x",
    "git push --force-with-lease",
    "git reset --hard HEAD~1",
    "git rebase -i HEAD~3",
    "git commit -m x --no-verify",
  ])("blocks %s", (command) => {
    expect(gitViolation(command)).toBeDefined();
  });

  test.each([
    "git push origin feat/main-menu",
    "git push -u origin fix/maintenance",
    "git commit -m 'fix: main menu'",
    "git checkout main",
    "git pull origin staging",
  ])("allows %s", (command) => {
    expect(gitViolation(command)).toBeUndefined();
  });
});

describe("touchedPaths", () => {
  test("reads write paths and hashline headers", () => {
    expect(touchedPaths({ path: "src/a.ts" })).toEqual(["src/a.ts"]);
    expect(touchedPaths({ input: "[.oxlintrc.json#1A2B]\nPUT 3:\n+x" })).toEqual([
      ".oxlintrc.json",
    ]);
  });
});

describe("addedText", () => {
  test("keeps added rows, drops removed ones", () => {
    const text = addedText({ input: "PUT 1:\n+// oxlint-disable-next-line no-console\n-old" });
    expect(text).toContain("oxlint-disable");
    expect(text).not.toContain("old");
  });
});

describe("suppressionViolation (LINT.md §6)", () => {
  test.each([
    "// oxlint-disable-next-line no-console -- CLI prints its report",
    "// oxlint-disable-next-line typescript/no-explicit-any, eslint/no-empty -- generated types",
    "// @ts-expect-error library types miss the overload",
    "x = 1  # noqa: S105 test fixture",
  ])("allows %s", (line) => {
    expect(suppressionViolation(line)).toBeUndefined();
  });

  test.each([
    "/* oxlint-disable */",
    "// oxlint-disable-next-line no-console",
    "// eslint-disable-next-line",
    "// @ts-ignore",
    "// @ts-nocheck",
    "// @ts-expect-error",
    "x = 1  # noqa",
    "x: int = y  # type: ignore",
  ])("refuses %s", (line) => {
    expect(suppressionViolation(line)).toBe(line);
  });
});

describe("CODE_FILE (suppressions checked only in code)", () => {
  test.each(["src/a.ts", "src/b.tsx", "x.mjs", "y.cjs", "z.js", "app/m.py"])(
    "checks %s",
    (file) => {
      expect(CODE_FILE.test(file)).toBe(true);
    },
  );
  test.each(["docs/LINT.md", "README.md", "notes.txt", ".oxlintrc.json"])("skips %s", (file) => {
    expect(CODE_FILE.test(file)).toBe(false);
  });
});
