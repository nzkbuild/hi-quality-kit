import { describe, expect, test } from "bun:test";

import type { Level } from "../templates/.omp/scripts/release";
import {
  bumpLevel,
  headerError,
  missedRelease,
  nextVersion,
  versionError,
} from "../templates/.omp/scripts/release";

describe("headerError (conventional commit header)", () => {
  test.each([
    "feat: add release check",
    "fix(guard): read patch-mode payloads",
    "feat!: drop the old installer",
    "chore(deps): bump oxlint to 1.97.0",
    "revert: feat: add release check",
  ])("accepts %s", (title) => {
    expect(headerError(title)).toBeUndefined();
  });
  test.each([
    ["added stuff", "type(scope)!: subject"],
    ["feature: add x", "unknown type"],
    ["feat:add x", "type(scope)!: subject"],
    ["feat: ", "type(scope)!: subject"],
    [`feat: ${"x".repeat(100)}`, "longer than 100"],
  ])("rejects %s", (title, reason) => {
    expect(headerError(title)).toContain(reason);
  });
});

describe("bumpLevel (the largest bump any subject calls for)", () => {
  test.each<[string[], Level]>([
    [["docs: fix typo", "chore: tidy"], "none"],
    [["fix: x"], "patch"],
    [["perf: x"], "patch"],
    [["revert: feat: x"], "patch"],
    [["fix: x", "feat(ui): y"], "minor"],
    [["feat: x", "fix!: y"], "major"],
    [["refactor(core)!: y"], "major"],
  ])("%p → %s", (subjects, level) => {
    expect(bumpLevel(subjects)).toBe(level);
  });
});

describe("nextVersion", () => {
  test.each([
    ["1.13.0", "none", "1.13.0"],
    ["1.13.0", "patch", "1.13.1"],
    ["1.13.2", "minor", "1.14.0"],
    ["1.13.2", "major", "2.0.0"],
  ] as const)("%s + %s → %s", (base, level, next) => {
    expect(nextVersion(base, level)).toBe(next);
  });
  test("a version that is not x.y.z throws", () => {
    expect(() => nextVersion("1.13", "patch")).toThrow("x.y.z");
  });
});

describe("versionError (the version a change must ship with)", () => {
  test("the exact next version passes", () => {
    expect(versionError("1.13.0", "1.14.0", ["feat: x"])).toBeUndefined();
    expect(versionError("1.13.0", "1.13.0", ["docs: x"])).toBeUndefined();
  });
  test("a missing bump names the version to set", () => {
    expect(versionError("1.13.0", "1.13.0", ["feat: x"])).toContain("1.14.0");
  });
  test("a bump the subjects do not call for is refused", () => {
    expect(versionError("1.13.0", "1.13.1", ["docs: x"])).toContain(
      "keep 1.13.0"
    );
  });
  test("a wrong level names the version to set", () => {
    expect(versionError("1.13.0", "1.13.1", ["feat: x"])).toContain("1.14.0");
  });
  test("a non-conventional subject fails before any version math", () => {
    expect(versionError("1.13.0", "1.14.0", ["added stuff"])).toContain(
      "type(scope)!: subject"
    );
  });
});

describe("missedRelease (a change merged under a version another PR already released)", () => {
  test("a feat or fix merged under a tag on another commit is a missed release", () => {
    expect(missedRelease("feat: y", "aaa", "bbb")).toBe(true);
    expect(missedRelease("fix(ui): y", "aaa", "bbb")).toBe(true);
  });
  test("a change that needs no release, or a rerun on the tagged commit, is fine", () => {
    expect(missedRelease("docs: y", "aaa", "bbb")).toBe(false);
    expect(missedRelease("feat: y", "bbb", "bbb")).toBe(false);
  });
});
