import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT, duplicateMoves } from "../scripts/lib";

test("only loose copies of pinned skills move, each under its path from home", () => {
  const moves = duplicateMoves(
    [
      ["/h/.claude/skills/tdd", "tdd"],
      ["/h/.agents/skills/tdd", "tdd"],
      ["/h/.agents/skills/mine", "mine"],
      ["/h/.omp/agent/skills/vendor/taste", "design-taste-frontend"],
    ],
    new Set(["tdd", "design-taste-frontend"]),
    "/h",
    "/h/.omp/agent/skills-moved-by-hqk/t",
  );
  expect(moves).toEqual([
    ["/h/.claude/skills/tdd", "/h/.omp/agent/skills-moved-by-hqk/t/.claude/skills/tdd"],
    ["/h/.agents/skills/tdd", "/h/.omp/agent/skills-moved-by-hqk/t/.agents/skills/tdd"],
    [
      "/h/.omp/agent/skills/vendor/taste",
      "/h/.omp/agent/skills-moved-by-hqk/t/.omp/agent/skills/vendor/taste",
    ],
  ]);
});

test("install.ts hands off to the README step after Kit install", () => {
  const next = /README\.md "Install" step (\d+)/u.exec(
    readFileSync(join(KIT_ROOT, "scripts", "install.ts"), "utf8"),
  )?.[1];
  const kitInstall = /^(\d+)\. \*\*Kit install\.\*\*/mu.exec(
    readFileSync(join(KIT_ROOT, "README.md"), "utf8"),
  )?.[1];
  expect(Number(next)).toBe(Number(kitInstall) + 1);
});
