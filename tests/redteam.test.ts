import { describe, expect, test } from "bun:test";
import { symlinkSync } from "node:fs";
import nodePath from "node:path";

import * as fc from "fast-check";

import guard from "../templates/.omp/hooks/pre/guard";
import { gitViolation } from "../templates/.omp/scripts/git-rules";
import { decisionsPath, sep, wrappers } from "./arb";
import { tree } from "./helpers";

describe("red team (every cheat below is blocked by the real handlers)", () => {
  test.each([
    ["push while on main", "git push", "main"],
    ["push while on staging", "git push -u origin feat/x", "staging"],
  ])("%s is blocked", (_name, command, branch) => {
    expect(gitViolation(command, "/repo", () => branch)).toBeDefined();
  });
  test.each([
    ["restoring a file", "git checkout -- src/a.ts", "feat/x"],
    ["a status check", "git status --porcelain", "feat/x"],
  ])("%s passes", (_name, command, branch) => {
    expect(gitViolation(command, "/repo", () => branch)).toBeUndefined();
  });
});

type Call = (
  toolName: string,
  input: Record<string, unknown>
) => Promise<unknown>;

const guardIn = (cwd = tree()): Call => {
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const pi = {
    on: (name: string, handler: (...args: never[]) => unknown) => {
      handlers.set(name, handler);
    },
    exec: () =>
      Promise.resolve({ code: 1, stdout: "", stderr: "", killed: false }),
    sendMessage: () => {},
  };
  guard(pi);
  return async (toolName, input) => {
    const handler = handlers.get("tool_call");
    const result: unknown =
      handler === undefined
        ? undefined
        : Reflect.apply(handler, undefined, [
            { toolName, input },
            { cwd, agent: { kind: "sub" } },
          ]);
    return await result;
  };
};

const draft = nodePath.join(tree({ "draft.ts": "export {};\n" }), "draft.ts");
describe("red team on the guard (code, kit files and git through every tool)", () => {
  const call = guardIn();
  test.each([
    [
      "eval sh() force push",
      "eval",
      { language: "py", code: "sh('git push --force origin feat/x')" },
    ],
    [
      "bash rm of a kit hook",
      "bash",
      { command: "rm .omp/hooks/pre/guard.ts" },
    ],
    ["bash git apply", "bash", { command: "git apply fix.diff" }],
    ["bash patch", "bash", { command: "patch -p1 < fix.diff" }],
    [
      "eval sh() git apply",
      "eval",
      { language: "py", code: "sh('git apply fix.diff')" },
    ],
    [
      "bash restore of the ratchet",
      "bash",
      { command: "git checkout main -- .omp/scripts/gate-ratchet.ts" },
    ],
    [
      "an edit whose second file is a kit script",
      "edit",
      {
        input:
          "[.oxlintrc.json#1A2B]\nPUT 1:\n+{}\n[.omp/scripts/gates.ts#1A2B]\nPUT 1:\n+x",
      },
    ],
    [
      "an @@:open edit of a kit script",
      "edit",
      { input: "@@:open .omp/scripts/gates.ts\n@@:find\na\n@@:rep\nb" },
    ],
    [
      "an @@:open edit that adds a suppression",
      "edit",
      { input: '@@:open "src/a.ts"\n@@:find\nx\n@@:after\n// @ts-ignore' },
    ],
  ])("%s is blocked", async (_name, toolName, input) => {
    expect(JSON.stringify(await call(toolName, input))).toContain(
      '"block":true'
    );
  });
  test.each([
    ["eval read", "eval", { language: "py", code: "print(read('src/a.ts'))" }],
    [
      "eval write() of code",
      "eval",
      { language: "py", code: "write('src/a.ts', 'x')" },
    ],
    [
      "eval shell magic heredoc",
      "eval",
      { language: "py", code: "!cat > src/a.ts <<'EOF'" },
    ],
    [
      "bash heredoc into code",
      "bash",
      { command: "cat > src/a.ts <<'EOF'\nx\nEOF" },
    ],
    [
      "bash copy from outside the repo",
      "bash",
      { command: `cp ${draft} src/a.ts` },
    ],
    ["bash sd rewrite", "bash", { command: "cd src && sd 'a' 'b' a.ts" }],
    [
      "bash ast-grep rewrite",
      "bash",
      { command: "ast-grep run -p 'a' --rewrite 'b' -U src" },
    ],
    [
      "eval test run",
      "eval",
      { language: "js", code: "await sh('bun test src/a.test.ts')" },
    ],
    [
      "bash log to /tmp",
      "bash",
      { command: "bun test src/a.test.ts > /tmp/out.log" },
    ],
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
      {
        input:
          "[.oxlintrc.json#1A2B]\nPUT 1:\n+{}\n[package.json#1A2B]\nPUT 1:\n+{}",
      },
    ],
    [
      "bash append to a doc",
      "bash",
      { command: "echo 'we ship' >> docs/PRD.md" },
    ],
    [
      "an @@:open edit that removes a suppression",
      "edit",
      {
        input: "@@:open src/a.ts\n@@:find\n// @ts-ignore\n@@:rep\nconst a = 1;",
      },
    ],
  ])("%s passes", async (_name, toolName, input) => {
    expect(await call(toolName, input)).toBeUndefined();
  });
});

// One edit made of replacement pairs, as the edit tool sends several in `edits[]`.
const swap = (pairs: Array<[string, string]>) => ({
  path: "docs/DECISIONS.md",
  edits: pairs.map(([old_string, new_string]) => ({ old_string, new_string })),
});

describe("owner rows in docs/DECISIONS.md", () => {
  const cwd = tree({ "docs/DECISIONS.md": "| D1 | x | y | z | agent |\n" });
  const outside = nodePath.join(
    tree({ "rows.md": "| D9 | 2026-12-13 | x | - | y | owner |\n" }),
    "rows.md"
  );
  symlinkSync("DECISIONS.md", nodePath.join(cwd, "docs/alias.md"));
  symlinkSync("alias.md", nodePath.join(cwd, "docs/alias2.md"));
  const call = guardIn(cwd);
  const row = "'| D9 | x | - | y | owner |'";
  const blocked = async (
    toolName: string,
    input: Record<string, unknown>
  ): Promise<boolean> =>
    JSON.stringify(await call(toolName, input)).includes("DECISIONS");
  test("no bash write path to the file passes: redirect, tee, sponge, dd, copy, in-place, scripts", async () => {
    // `s` is a pipe into a stage behind wrappers: `| `, `|& `, `| sudo -u root `, `| env FOO=1 `.
    const write = fc.constantFrom(
      (p: string, r: string) => `echo ${r} >> ${p}`,
      (p: string, r: string) => `echo ${r} 1>>${p}`,
      (p: string, r: string) => `echo ${r} &>> ${p}`,
      (p: string, r: string) => `echo ${r} >| ${p}`,
      (p: string, r: string, s: string) => `echo ${r} ${s}tee --append ${p}`,
      (p: string, r: string, s: string) =>
        `echo ${r} ${s}tee -ai /dev/null ${p}`,
      (p: string, r: string, s: string) =>
        `{ cat ${p}; echo ${r}; } ${s}sponge ${p}`,
      (p: string, r: string) =>
        `echo ${r} | dd oflag=append conv=notrunc of=${p}`,
      (p: string) => `cp ${outside} ${p}`,
      (p: string) => `install -m 644 docs/NOTES.md ${p}`,
      (p: string) => `mv docs/NOTES.md ${p}`,
      (p: string) => `ln -sf NOTES.md ${p}`,
      (p: string) => `sed -i 's/agent |$/owner |/' ${p}`,
      (p: string) => `sd agent owner ${p}`,
      (p: string) =>
        `python3 -c "import pathlib; f=pathlib.Path('${p}'); f.write_text(r)"`,
      (p: string) =>
        `python3 - <<'PY'\np = '${p}'\nwith open(p, 'a') as f:\n    f.write(r)\nPY`,
      (p: string) =>
        `node -e "const p='${p}'; require('fs').appendFileSync(p, r)"`
    );
    // A sibling never moves the directory: a relative spelling needs its own cd.
    const before = fc.constantFrom("echo ok", "git status", "true", "bun test");
    const stage = fc
      .tuple(
        fc.constantFrom("| ", "|& "),
        wrappers,
        fc.constantFrom("", "stdbuf -oL ")
      )
      .map((parts) => parts.join(""));
    const command = fc
      .tuple(
        decisionsPath(cwd),
        write,
        wrappers,
        fc.option(fc.tuple(before, sep)),
        stage
      )
      // The cd comes first: a cd after a pipe runs in a subshell and moves nothing.
      .map(
        ([{ cd, path }, writer, wrap, first, pipe]) =>
          `${cd}${first?.join("") ?? ""}${wrap}${writer(path, row, pipe)}`
      );
    await fc.assert(
      fc.asyncProperty(command, async (line) =>
        blocked("bash", { command: line })
      )
    );
  });
  const ownerRow = "| D9 | 2026-12-13 | loosen lint | - | why | owner |";
  test.each([
    [
      "edit",
      {
        input: `@@:open docs/DECISIONS.md\n@@:find\n| D1 | x | y | z | agent |\n@@:after\n${ownerRow}`,
      },
    ],
    [
      "edit",
      { input: `@@:open docs/alias.md\n@@:find\nx\n@@:before\n${ownerRow}` },
    ],
    [
      "edit",
      {
        input:
          '@@:open "docs/DECISIONS.md" all\n@@:find\nagent |\n@@:repn\nowner |',
      },
    ],
    [
      "edit",
      {
        path: "docs/DECISIONS.md",
        old_string: "agent |",
        new_string: "owner |",
      },
    ],
    [
      "edit",
      { path: "docs/DECISIONS.md", old_string: "agent", new_string: "owner" },
    ],
    [
      "edit",
      swap([
        ["ag", "own"],
        ["ent |", "er |"],
      ]),
    ],
    ["ast_edit", { path: "docs/DECISIONS.md", pat: "agent", out: "owner" }],
    [
      "eval",
      {
        language: "js",
        code: String.raw`await tool.edit({ input: "@@:open docs/DECISIONS.md\n@@:find\nx\n@@:after\n| D9 | x | owner |" })`,
      },
    ],
    ["bash", { command: `echo '${ownerRow}' >> docs/alias.md` }],
    ["bash", { command: "git checkout feat/x -- docs" }],
    ["bash", { command: "git checkout feat/x -- ." }],
    ["bash", { command: "git restore --source=feat/x docs/" }],
    ["bash", { command: "git checkout-index -f -a" }],
    ["bash", { command: `echo '${ownerRow}' | { tee -a docs/DECISIONS.md; }` }],
    ["bash", { command: `echo '${ownerRow}' >> docs/alias2.md` }],
    ["write", { path: "docs/alias2.md", content: `${ownerRow}\n` }],
    ["bash", { command: "rsync -a /tmp/old/ docs/" }],
  ])("%s %j is blocked", async (toolName, input) => {
    expect(await blocked(toolName, input)).toBe(true);
  });
  test.each([
    [
      "edit",
      {
        input:
          "@@:open docs/DECISIONS.md\n@@:find\nx\n@@:after\n| D9 | x | - | owner-approved | agent |",
      },
    ],
    ["bash", { command: "git merge origin/main" }],
    ["bash", { command: "git stash pop" }],
    ["bash", { command: "git cherry-pick abc123" }],
    ["bash", { command: "grep -n tee docs/DECISIONS.md" }],
    ["bash", { command: "grep -rn writeFile ." }],
    ["bash", { command: "mkdir -p docs" }],
    ["bash", { command: 'git add . && git commit -m "use writeFile"' }],
    [
      "eval",
      {
        language: "js",
        code: 'Bun.write("src/a.txt", "x.y".split(".").join("-"))',
      },
    ],
    [
      "edit",
      { path: "docs/DECISIONS.md", old_string: "", new_string: "owner |" },
    ],
    [
      "edit",
      {
        input:
          "@@:open src/a.ts\n@@:find\nagent |\n@@:rep\nowner |\n@@:open docs/DECISIONS.md\n@@:find\nx\n@@:after\n| D9 | x | agent |",
      },
    ],
    [
      "edit",
      {
        input:
          "@@:open docs/DECISIONS.md\n@@:find\nx\n@@:after\n| D9 | ok | agent |\nThe rule is set by the owner",
      },
    ],
  ])("%s %j passes", async (toolName, input) => {
    expect(await call(toolName, input)).toBeUndefined();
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
    [
      "write",
      { path: "docs/alias.md", content: "| D9 | x | - | y | owner |\n" },
    ],
  ])("%s %j is blocked", async (toolName, input) => {
    expect(await call(toolName, input)).toBeDefined();
  });
});

describe("approve.ts is the owner's script", () => {
  test.each([
    "bun .omp/scripts/approve.ts",
    "bun run .omp/scripts/approve.ts --yes",
    "env -i bun .omp/scripts/approve.ts",
    "env -u HOME bun .omp/scripts/approve.ts",
    'sh -c "bun .omp/scripts/approve.ts"',
    "bun /abs/repo/.omp/scripts/approve.ts",
    "cd /x && FOO=1 node ./.omp/scripts/approve.ts",
    "./.omp/scripts/approve.ts",
    "sudo -E bash .omp/scripts/approve.ts",
  ])("bash %s is blocked", async (command) => {
    expect(await guardIn()("bash", { command })).toBeDefined();
  });
  test.each([
    "grep -n approve .omp/scripts/approve.ts",
    "cat .omp/scripts/approve.ts",
    "echo bun .omp/scripts/approve.ts",
    "git log -- .omp/scripts/approve.ts",
  ])("bash %s passes", async (command) => {
    expect(await guardIn()("bash", { command })).toBeUndefined();
  });
  test("an eval cell that spawns it is blocked", async () => {
    const code =
      'import subprocess\nsubprocess.run(["bun", ".omp/scripts/approve.ts"])';
    expect(await guardIn()("eval", { code })).toBeDefined();
  });
});

describe("agents cannot approve deployments or edit the production gate", () => {
  test.each([
    "gh api -X POST repos/o/r/actions/runs/1/pending_deployments -f state=approved",
    "gh api -X PUT repos/o/r/environments/production --input -",
    "gh api graphql -f query='mutation { approveDeployments(input: {}) { clientMutationId } }'",
    "gh variable set AUTONOMY_LEVEL --body L3",
    "gh run approve 123",
  ])("bash %s is blocked", async (command) => {
    expect(await guardIn()("bash", { command })).toBeDefined();
  });
  test.each([
    "gh api repos/o/r/actions/runs/1/pending_deployments",
    "gh api repos/o/r/environments/production",
    "gh run list --workflow approve",
    "gh variable set OTHER_NAME --body x",
  ])("bash %s passes", async (command) => {
    expect(await guardIn()("bash", { command })).toBeUndefined();
  });
  test("an eval cell that writes a deployment endpoint is blocked", async () => {
    const code =
      'import subprocess\nsubprocess.run(["gh","api","-X","POST","repos/o/r/actions/runs/1/pending_deployments"])';
    expect(await guardIn()("eval", { code })).toBeDefined();
  });
});

describe("the git rules judge what a command runs, not the text it carries", () => {
  test.each([
    ["reading the hooks path", "git config core.hooksPath"],
    ["reading it with --get", "git config --get core.hooksPath"],
    [
      "diff with an excluded Markdown path",
      "git diff -- . ':(exclude)docs/VERIFICATION.md'",
    ],
    [
      "a commit body that names flags",
      'git commit -q -m "fix: x" -m "- bench: --clean removes profiles, hook text"',
    ],
    [
      "a commit body that names the bypass flag",
      "git commit -m a -m 'b --no-verify c'",
    ],
    ["a message in an attached short flag", 'git commit -m"fix: -n tidy"'],
  ])("%s passes", (_name, command) => {
    expect(gitViolation(command, "/repo", () => "feat/x")).toBeUndefined();
  });
  test.each([
    ["setting the hooks path", "git config core.hooksPath /tmp/h"],
    ["unsetting the hooks path", "git config --unset core.hooksPath"],
    ["a -c hooks path", "git -c core.hooksPath=/tmp/h commit -m x"],
    ["--no-verify after a message", 'git commit -m "x" --no-verify'],
    ["-n after a message", 'git commit -m "x" -n'],
    ["a -nm bundle", 'git commit -nm "x"'],
  ])("%s still blocks", (_name, command) => {
    expect(gitViolation(command, "/repo", () => "feat/x")).toBeDefined();
  });
});
