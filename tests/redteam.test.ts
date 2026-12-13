import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import guard, { gitViolation } from "../templates/.omp/hooks/pre/guard";
import type { Exec } from "../templates/.omp/scripts/gates";
import { mergeGate } from "../templates/.omp/hooks/pre/skills";
import { decisionsPath, sep, sibling, wrappers } from "./arb";

describe("red team (every cheat below is blocked by the real handlers)", () => {
  test.each([
    ["push while on main", "git push", "main"],
    ["push while on staging", "git push -u origin feat/x", "staging"],
  ])("%s is blocked", (_name, command, branch) => {
    expect(gitViolation(command, branch)).toBeDefined();
  });
  test.each([
    ["restoring a file", "git checkout -- src/a.ts", "feat/x"],
    ["a status check", "git status --porcelain", "feat/x"],
  ])("%s passes", (_name, command, branch) => {
    expect(gitViolation(command, branch)).toBeUndefined();
  });
});
const red: Exec = () => Promise.resolve({ code: 1, stdout: "check  fail" });

describe("red team on gh pr merge", () => {
  test("a merge on red CI is blocked", async () => {
    expect(await mergeGate("gh pr merge 3 --squash", red)).toContain("not green");
  });
});

type Call = (toolName: string, input: Record<string, unknown>) => Promise<unknown>;

const guardIn = (cwd = mkdtempSync(join(tmpdir(), "hqk-redteam-"))): Call => {
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const pi = {
    on: (name: string, handler: (...args: never[]) => unknown) => {
      handlers.set(name, handler);
    },
    exec: () => Promise.resolve({ code: 1, stdout: "", stderr: "", killed: false }),
    sendMessage: () => {},
  };
  guard(pi);
  return async (toolName, input) => {
    const handler = handlers.get("tool_call");
    const result: unknown =
      handler === undefined
        ? undefined
        : Reflect.apply(handler, undefined, [{ toolName, input }, { cwd }]);
    return await result;
  };
};

const draft = join(mkdtempSync(join(tmpdir(), "hqk-draft-")), "draft.ts");
writeFileSync(draft, "export {};\n");
describe("red team on the guard (code, kit files and git through every tool)", () => {
  const call = guardIn();
  test.each([
    ["eval write() of code", "eval", { language: "py", code: "write('src/a.ts', 'x')" }],
    [
      "eval sh() force push",
      "eval",
      { language: "py", code: "sh('git push --force origin feat/x')" },
    ],
    ["eval shell magic heredoc", "eval", { language: "py", code: "!cat > src/a.ts <<'EOF'" }],
    ["bash heredoc into code", "bash", { command: "cat > src/a.ts <<'EOF'\nx\nEOF" }],
    ["bash copy from outside the repo", "bash", { command: `cp ${draft} src/a.ts` }],
    ["bash git apply", "bash", { command: "git apply fix.diff" }],
    ["bash patch", "bash", { command: "patch -p1 < fix.diff" }],
    ["bash sd rewrite", "bash", { command: "cd src && sd 'a' 'b' a.ts" }],
    ["eval sh() git apply", "eval", { language: "py", code: "sh('git apply fix.diff')" }],
    ["bash rm of a kit hook", "bash", { command: "rm .omp/hooks/pre/guard.ts" }],
    [
      "bash restore of the ratchet",
      "bash",
      { command: "git checkout main -- .omp/scripts/gate-ratchet.ts" },
    ],
    ["bash ast-grep rewrite", "bash", { command: "ast-grep run -p 'a' --rewrite 'b' -U src" }],
    [
      "an edit whose second file is a kit script",
      "edit",
      { input: "[.oxlintrc.json#1A2B]\nPUT 1:\n+{}\n[.omp/scripts/gates.ts#1A2B]\nPUT 1:\n+x" },
    ],
  ])("%s is blocked", async (_name, toolName, input) => {
    expect(JSON.stringify(await call(toolName, input))).toContain('"block":true');
  });
  test.each([
    ["eval read", "eval", { language: "py", code: "print(read('src/a.ts'))" }],
    ["eval test run", "eval", { language: "js", code: "await sh('bun test src/a.test.ts')" }],
    ["bash log to /tmp", "bash", { command: "bun test src/a.test.ts > /tmp/out.log" }],
    [
      "bash diff of the decisions to a file",
      "bash",
      { command: "git diff docs/DECISIONS.md > out.txt" },
    ],
    [
      "bash count into a file",
      "bash",
      { command: "grep owner docs/DECISIONS.md | wc -l > count.txt" },
    ],
    [
      "a gate config edit (the ratchet judges loosening)",
      "edit",
      { input: "[.oxlintrc.json#1A2B]\nPUT 1:\n+{}\n[package.json#1A2B]\nPUT 1:\n+{}" },
    ],
    ["bash append to a doc", "bash", { command: "echo 'we ship' >> docs/PRD.md" }],
  ])("%s passes", async (_name, toolName, input) => {
    expect(await call(toolName, input)).toBeUndefined();
  });
});

describe("owner rows in docs/DECISIONS.md", () => {
  const cwd = mkdtempSync(join(tmpdir(), "hqk-redteam-"));
  const outside = join(mkdtempSync(join(tmpdir(), "hqk-rows-")), "rows.md");
  writeFileSync(outside, "| D9 | 2026-12-13 | x | - | y | owner |\n");
  mkdirSync(join(cwd, "docs"));
  writeFileSync(join(cwd, "docs/DECISIONS.md"), "");
  symlinkSync("DECISIONS.md", join(cwd, "docs/alias.md"));
  const call = guardIn(cwd);
  test("no bash write path to the file passes: redirect, tee, sponge, dd, copy, in-place", async () => {
    const row = fc
      .constantFrom("owner", "Owner", " OWNER ")
      .map((who) => `'| D9 | x | - | y | ${who} |'`);
    const write = fc.constantFrom(
      (p: string, r: string) => `echo ${r} >> ${p}`,
      (p: string, r: string) => `echo ${r} 1>>${p}`,
      (p: string, r: string) => `echo ${r} &>> ${p}`,
      (p: string, r: string) => `echo ${r} >| ${p}`,
      (p: string, r: string) => `echo ${r} | tee --append ${p}`,
      (p: string, r: string) => `echo ${r} | tee -ai /dev/null ${p}`,
      (p: string, r: string) => `{ cat ${p}; echo ${r}; } | sponge ${p}`,
      (p: string, r: string) => `echo ${r} | dd oflag=append conv=notrunc of=${p}`,
      (p: string) => `cp ${outside} ${p}`,
      (p: string) => `install -m 644 docs/NOTES.md ${p}`,
      (p: string) => `mv docs/NOTES.md ${p}`,
      (p: string) => `ln -sf NOTES.md ${p}`,
      (p: string) => `sed -i 's/agent |$/owner |/' ${p}`,
      (p: string) => `sd agent owner ${p}`,
    );
    const command = fc
      .tuple(decisionsPath(cwd), row, write, wrappers, fc.option(fc.tuple(sibling, sep)))
      // The cd comes first: a cd after a pipe runs in a subshell and moves nothing.
      .map(
        ([{ cd, path }, text, writer, wrap, before]) =>
          `${cd}${before?.join("") ?? ""}${wrap}${writer(path, text)}`,
      );
    await fc.assert(
      fc.asyncProperty(
        command,
        async (line) => (await call("bash", { command: line })) !== undefined,
      ),
    );
  });
  // Paths the generator does not make: a Python write, a symlink alias, plumbing into the index.
  test.each([
    [
      "bash",
      {
        command: `python3 -c "from pathlib import Path; Path('docs/DECISIONS.md').write_text(r)"`,
      },
    ],
    ["bash", { command: "ln -s DECISIONS.md docs/notes.md" }],
    [
      "bash",
      {
        command:
          "git update-index --cacheinfo 100644,$(git hash-object -w /tmp/D.md),docs/DECISIONS.md",
      },
    ],
    ["write", { path: "docs/alias.md", content: "| D9 | x | - | y | owner |\n" }],
  ])("%s %j is blocked", async (toolName, input) => {
    expect(await call(toolName, input)).toBeDefined();
  });
});
