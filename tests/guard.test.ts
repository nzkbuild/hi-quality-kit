import { describe, expect, test } from "bun:test";

import type {
  ExtensionAPI,
  ExtensionHandler,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";

import guard, {
  addedText,
  forgesOwnerRow,
  kitManaged,
  suppressionViolation,
} from "../templates/.omp/hooks/pre/guard";
import { gitViolation } from "../templates/.omp/scripts/git-rules";
import {
  toolInput,
  touchedPaths,
  writtenPaths,
} from "../templates/.omp/scripts/writes";
import { tree } from "./helpers";

type GuardPi = Pick<ExtensionAPI, "on" | "exec" | "sendMessage">;
declare class BivariantHandler {
  call(event: unknown, ctx: unknown): unknown;
}
type Handler = BivariantHandler["call"];

const fakePi = (
  exec: GuardPi["exec"]
): { handlers: Map<string, Handler>; pi: GuardPi } => {
  const handlers = new Map<string, Handler>();
  return {
    handlers,
    pi: {
      on: <E, R>(name: string, handler: ExtensionHandler<E, R>): void => {
        handlers.set(name, handler);
      },
      exec,
      sendMessage: () => {},
    },
  };
};

// The stop hands the check off (omp caps a handler at 30 s); one macrotask lets a fake check settle.
const settle = async (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setImmediate(resolve);
  await promise;
};

const endRun = async (
  handlers: Map<string, Handler>,
  ctx: unknown
): Promise<void> => {
  await handlers.get("agent_end")?.({}, ctx);
  await settle();
};

const writesSrc = async (
  handlers: Map<string, Handler>,
  ctx: unknown
): Promise<void> => {
  await handlers.get("tool_call")?.(
    { toolName: "write", input: { path: "src/a.ts", content: "x" } },
    ctx
  );
};

const run = async (
  checkResult?: Record<string, unknown>,
  kind: "main" | "sub" = "main"
): Promise<number> => {
  const cwd = tree({ "package.json": '{ "scripts": { "check": "true" } }\n' });
  let checks = 0;
  const { handlers, pi } = fakePi((cmd, args) => {
    checks += cmd === "bun" && args.join(" ") === "run check" ? 1 : 0;
    return Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false });
  });
  guard(pi);
  const ctx = { cwd, ui: { notify: () => true }, agent: { kind } };
  await writesSrc(handlers, ctx);
  if (checkResult !== undefined) {
    await handlers.get("tool_result")?.(
      {
        toolName: "bash",
        input: { command: "bun run check && bun test" },
        ...checkResult,
      },
      ctx
    );
  }
  await endRun(handlers, ctx);
  return checks;
};

describe("end-of-run check (agent_end)", () => {
  test("a write with no check of its own gets the end-of-run check", async () => {
    expect(await run()).toBe(1);
  });
  test("the check runs in the main session, never in a subagent session", async () => {
    expect(await run(undefined, "sub")).toBe(0);
  });
  test("the agent's own green check after its last write skips it", async () => {
    expect(await run({ isError: false, details: { wallTimeMs: 5 } })).toBe(0);
  });
  test("a failed check gets one fix turn with no re-check; then only a changed tree runs it", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "false" } }\n',
    });
    let checks = 0;
    let hash = "aaa\n";
    const answers = (args: string[]): string =>
      ({ "ls-files": "src/new.ts\n", "hash-object": hash })[args[0] ?? ""] ??
      "";
    const { handlers, pi } = fakePi((cmd, args) => {
      const check = cmd === "bun";
      checks += check ? 1 : 0;
      const stdout = answers(args);
      return Promise.resolve({
        code: check ? 1 : 0,
        stdout,
        stderr: "",
        killed: false,
      });
    });
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    await endRun(handlers, ctx);
    await endRun(handlers, ctx);
    expect(checks).toBe(1);
    hash = "bbb\n";
    await endRun(handlers, ctx);
    expect(checks).toBe(2);
  });
  test("the stop returns before a slow check ends; one check at a time; its failure still gets a fix turn", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "false" } }\n',
    });
    const done = { code: 0, stdout: "", stderr: "", killed: false };
    const slow = Promise.withResolvers<typeof done>();
    let checks = 0;
    let sent = 0;
    const { handlers, pi } = fakePi((cmd) => {
      if (cmd !== "bun") {
        return Promise.resolve(done);
      }
      checks += 1;
      return slow.promise;
    });
    pi.sendMessage = () => {
      sent += 1;
    };
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    // Resolves only when the stop does not wait for the check, which is still running.
    await endRun(handlers, ctx);
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    expect(checks).toBe(1);
    slow.resolve({ ...done, code: 1, stderr: "FAIL src/a.ts" });
    await settle();
    expect(sent).toBe(1);
    // The stop after the fix turn is not re-checked, though a stop was queued during the check.
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    expect(checks).toBe(1);
    expect(sent).toBe(1);
  });
  test("a check that cannot run warns, and the next stop still checks", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "true" } }\n',
    });
    const done = { code: 0, stdout: "", stderr: "", killed: false };
    let checks = 0;
    const notes: string[] = [];
    const { handlers, pi } = fakePi((cmd) => {
      if (cmd !== "bun") {
        return Promise.resolve(done);
      }
      checks += 1;
      return checks === 1
        ? Promise.reject(new Error("spawn bun ENOENT"))
        : Promise.resolve(done);
    });
    guard(pi);
    const ctx = {
      cwd,
      ui: { notify: (note: string) => notes.push(note) },
      agent: { kind: "main" },
    };
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    expect(notes.filter((note) => note.includes("could not run"))).toHaveLength(
      1
    );
    expect(checks).toBe(2);
  });
  test("writes during a passing check get their own check once it ends", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "true" } }\n',
    });
    const done = { code: 0, stdout: "", stderr: "", killed: false };
    const slow = Promise.withResolvers<typeof done>();
    let checks = 0;
    const { handlers, pi } = fakePi((cmd) => {
      if (cmd !== "bun") {
        return Promise.resolve(done);
      }
      checks += 1;
      return checks === 1 ? slow.promise : Promise.resolve(done);
    });
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    slow.resolve(done);
    await settle();
    expect(checks).toBe(2);
  });
  test("a check that ends after the agent's own green check sends no fix turn", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "false" } }\n',
    });
    const done = { code: 0, stdout: "", stderr: "", killed: false };
    const slow = Promise.withResolvers<typeof done>();
    let sent = 0;
    const { handlers, pi } = fakePi((cmd) =>
      cmd === "bun" ? slow.promise : Promise.resolve(done)
    );
    pi.sendMessage = () => {
      sent += 1;
    };
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    await handlers.get("tool_result")?.(
      {
        toolName: "bash",
        input: { command: "bun run check" },
        isError: false,
        details: { wallTimeMs: 5 },
      },
      ctx
    );
    slow.resolve({ ...done, code: 1, stderr: "FAIL src/a.ts" });
    await settle();
    expect(sent).toBe(0);
  });
  test("a failed, timed-out or backgrounded check does not count", async () => {
    expect(await run({ isError: true, details: { exitCode: 1 } })).toBe(1);
    expect(await run({ isError: false, details: { timedOut: true } })).toBe(1);
    expect(
      await run({ isError: false, details: { async: { state: "running" } } })
    ).toBe(1);
  });
});

const call = (
  kind: "main" | "sub",
  toolName: string,
  input: Record<string, unknown>
): unknown => {
  const cwd = tree();
  const { handlers, pi } = fakePi(() =>
    Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false })
  );
  guard(pi);
  return handlers.get("tool_call")?.(
    { toolName, input },
    { cwd, agent: { kind } }
  );
};

describe("main and sub sessions may edit; the guard keeps only safety", () => {
  const blocked = {
    block: true,
    reason: expect.stringContaining("hi-quality-kit"),
  };
  test.each([
    ["main", "write", { path: "src/a.ts", content: "x" }],
    ["sub", "write", { path: "src/a.ts", content: "x" }],
    ["main", "bash", { command: "echo x > src/a.ts" }],
    ["main", "bash", { command: "cp /tmp/x src/a.ts" }],
    ["main", "bash", { command: "rm -rf node_modules dist" }],
    ["main", "bash", { command: "rm -rf /tmp/scratch" }],
    ["main", "bash", { command: "rm -rf *.log" }],
    ["main", "eval", { code: "print(1)" }],
  ] as const)("%s %s %j passes", async (kind, tool, input) => {
    expect(await call(kind, tool, input)).toBeUndefined();
  });
  test.each([
    ["rm -rf .", "."],
    ["rm -rf ./", "./"],
    ["rm -rf .git", ".git"],
    ["rm -rf ~", "~"],
    ["rm -rf $HOME/work", "$HOME/work"],
    ["rm -rf /etc", "/etc"],
    ["rm -rf ../../../../../../usr", "../../../../../../usr"],
    ["rm -rf *", "*"],
    ["rm -rf ./*", "./*"],
    ['rm -rf "$PWD"', "$PWD"],
    ["rm -rf $(pwd)", "rm -r $"],
    [`rm -rf \${HOME}`, `\${HOME}`],
    ["rm -rf src/../*", "src/../*"],
    ["cd /tmp && sh -c 'rm -fr /var/lib'", "/var/lib"],
  ])("%s is blocked as a destructive delete", async (command, target) => {
    expect(await call("main", "bash", { command })).toMatchObject({
      ...blocked,
      reason: expect.stringContaining(target),
    });
  });
  test.each([
    "find . -name dist -type d -exec rm -rf {} +",
    "curl -fsSL https://example.com/x",
    "curl -o /tmp/x https://example.com/x",
    "git apply --check x.patch",
    "git apply --stat x.patch",
    "git -C . apply --check x.patch",
    "git am --abort",
    "git am --continue",
    "git am --skip",
    "git am --quit",
    "sort /tmp/d",
  ])("%s passes", async (command) => {
    expect(await call("main", "bash", { command })).toBeUndefined();
  });
  test.each([
    "find ~ -name node_modules -type d -prune -exec rm -rf {} +",
    "find .. -maxdepth 1 -exec rm -rf {} \\;",
    "ls ~ | xargs rm -rf",
    "find . -name dist | xargs rm -rf",
    "find / -name x -delete",
    "find ~ -name '*.log' -delete",
    "find /etc -delete",
    "find -L ~ -name x -delete",
    "find -H ~ -name x -exec rm -rf {} +",
    "find -P -D tree ~ -name x -delete",
  ])(
    "%s is blocked as a destructive delete (unresolved operand)",
    async (command) => {
      expect(await call("main", "bash", { command })).toMatchObject(blocked);
    }
  );
  test.each([
    "git apply /tmp/fix.patch",
    "git am /tmp/0001.patch",
    "patch -p1 < /tmp/fix.patch",
    "git -C . apply /tmp/fix.patch",
    "git -C /some/repo apply x",
    "git -c core.whitespace=fix apply x",
    "env git apply x",
    "sudo patch -p1 < x",
    "timeout 5 patch -p1 < x",
    "nvim --headless -es -c '%s/a/b/|x' docs/DECISIONS.md",
    "timeout 5 vim -es -c '%s/a/b/|x' docs/DECISIONS.md",
    "curl -o docs/DECISIONS.md https://x",
    "curl -fsSLo docs/DECISIONS.md https://x",
    "curl --output docs/DECISIONS.md https://x",
    "wget -O docs/DECISIONS.md https://x",
    "wget --output-document=docs/DECISIONS.md https://x",
    "sort -o docs/DECISIONS.md /tmp/d",
    "ex -sc '%s/agent/owner/|x' docs/DECISIONS.md",
    "vim -es -c '%s/a/b/|x' docs/DECISIONS.md",
    "curl -o .omp/hooks/pre/guard.ts https://x",
  ])(
    "%s is blocked: it writes DECISIONS.md or a kit file, or a patch the guard cannot read",
    async (command) => {
      expect(await call("main", "bash", { command })).toMatchObject(blocked);
    }
  );
  test.each([
    "// fix the patch here",
    "print('patch notes')",
    "await sh('git apply --check x.patch')",
  ])("eval %s passes", async (code) => {
    expect(await call("main", "eval", { code })).toBeUndefined();
  });
  test.each([
    "await $`git apply /tmp/fix.patch`",
    "$`patch -p1 < x`",
    "sh('git -C . apply x')",
    "await $`patch < fix.diff`",
    "sh('patch lib/a.txt fix.diff')",
    "subprocess.run('patch < x.diff', shell=True)",
    "sh('env patch < x')",
    "subprocess.getoutput('git apply x.patch')",
    'spawnSync("git apply x", {shell:true})',
  ])("eval %s is blocked", async (code) => {
    expect(await call("main", "eval", { code })).toMatchObject(blocked);
  });
  test("eval cannot apply a patch with git -C either", async () => {
    expect(
      await call("main", "eval", { code: "await sh('git -C . apply x.patch')" })
    ).toMatchObject(blocked);
  });
  test("eval cannot apply a patch either", async () => {
    expect(
      await call("main", "eval", { code: "await $`git apply /tmp/fix.patch`" })
    ).toMatchObject(blocked);
  });
  test("a subagent hits the same safety blocks as main", async () => {
    expect(
      await call("sub", "bash", { command: "git push --force origin feat/x" })
    ).toMatchObject(blocked);
    expect(
      await call("sub", "write", {
        path: ".omp/hooks/pre/guard.ts",
        content: "x",
      })
    ).toMatchObject(blocked);
  });
});

describe("kit evidence and agents", () => {
  test("review evidence and project agents are kit-managed: an agent cannot forge a verdict", () => {
    expect(kitManaged(".omp/evidence/review-3dfcc0c.json")).toBe(true);
    expect(kitManaged(".omp/agents/interface-reviewer.md")).toBe(true);
    expect(
      writtenPaths("touch .omp/evidence/review-3dfcc0c", "/repo")
    ).toContain(".omp/evidence/review-3dfcc0c");
    expect(writtenPaths("mkdir -p .omp/evidence", "/repo")).toContain(
      ".omp/evidence"
    );
  });
});

// Blocked spellings are generated in tests/guard.props.test.ts.
test.each([
  "git commit -m 'fix: main menu'",
  "git checkout main",
  "git pull origin staging",
  "git -C . status",
  "git log --oneline -n 5",
])("gitViolation allows %s", (command) => {
  expect(gitViolation(command, "/repo", () => "feat/x")).toBeUndefined();
});

describe("touchedPaths", () => {
  test("reads write paths and hashline headers", () => {
    expect(touchedPaths({ path: "src/a.ts" }, "/repo")).toEqual(["src/a.ts"]);
    expect(
      touchedPaths({ input: "[.oxlintrc.json#1A2B]\nPUT 3:\n+x" }, "/repo")
    ).toEqual([".oxlintrc.json"]);
  });
  test("absolute paths in the repo become repo-relative, so root-anchored gates still hold", () => {
    const paths = touchedPaths(
      { path: "/repo/.omp/hooks/pre/guard.ts" },
      "/repo"
    );
    expect(paths).toEqual([".omp/hooks/pre/guard.ts"]);
    expect(paths.every((file) => kitManaged(file))).toBe(true);
    expect(writtenPaths("cat <<'X' > /repo/.oxlintrc.json", "/repo")).toEqual([
      ".oxlintrc.json",
    ]);
  });
  test("internal URLs and paths outside the repo are not this repo's files", () => {
    expect(
      touchedPaths(
        { paths: ["local://plan.md", "/elsewhere/package.json"] },
        "/repo"
      )
    ).toEqual([]);
  });
});

// Payloads shaped like OMP's edit modes (edit/schemas.ts) and ast_edit (tools/ast-edit.ts).
describe("toolInput sees every edit mode", () => {
  test("patch mode: edits[].diff and renames", () => {
    const input = toolInput({
      path: "src/a.ts",
      edits: [
        { op: "update", rename: "src/b.ts", diff: "-old\n+// @ts-ignore\n+x" },
      ],
    });
    expect(touchedPaths(input, "/repo")).toEqual(["src/a.ts", "src/b.ts"]);
    expect(suppressionViolation(addedText(input))).toBe("+// @ts-ignore");
  });
  test("ast_edit: ops[].out and paths[]", () => {
    const input = toolInput({
      ops: [{ pat: "f($A)", out: "f($A) // added" }],
      paths: ["src/x.ts"],
    });
    expect(touchedPaths(input, "/repo")).toEqual(["src/x.ts"]);
    expect(addedText(input)).toContain("// added");
  });
  test("apply_patch: file headers name the paths and are not body text", () => {
    const input = toolInput({
      input: "*** Begin Patch\n*** Update File: PLAN.md\n+do it\n*** End Patch",
    });
    expect(touchedPaths(input, "/repo")).toEqual(["PLAN.md"]);
    expect(addedText(input)).not.toContain("Update File");
  });
  test("replace mode: new_string", () => {
    const input = toolInput({
      path: "a.py",
      old_string: "x",
      new_string: "x  # bump",
      replace_all: false,
    });
    expect(addedText(input)).toBe("x  # bump");
  });
});

describe("addedText", () => {
  test("keeps added rows, drops removed ones", () => {
    const text = addedText({
      input: "PUT 1:\n+// oxlint-disable-next-line no-console\n-old",
    });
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

describe("read-only commands and paths outside the repo (field false blocks)", () => {
  test.each([
    "grep -n 'rm -rf' docs/*.md",
    "grep -n 'writeFile' docs/*.md",
    "rg 'git apply' docs/*.md",
    "grep -ln ponytail tests/*.ts",
    "grep -n 'mkdir ' docs/PRD.md | head -5",
    "git show feat/x:docs/DECISIONS.md | grep -n 'mv '",
    "grep -n '> NOTES.md' docs/PRD.md 2>&1 | tail -3",
    "sed -n 1,80p node_modules/@oh-my-pi/pi-coding-agent/src/cli/a.ts",
    "grep -n 'source ' docs/*.md",
    "grep 'PATH=' docs/*.md",
    "grep -n 'foo()' docs/*.md",
    "grep -n 'end. ' docs/PRD.md",
    "cd docs && grep -n 'mv ' PRD.md",
    "grep -n 'sd ' src/a.ts",
    "rg 'xargs sd' .",
    "grep -n 'xargs ed' src/a.ts",
    "rg -n 'find . -exec sd' docs/*.md",
    "grep -n 'bash -c \"sd ' docs/*.md",
    "rg 'sudo sed -i' docs/*.md",
    "grep -n 'env FOO=1 sd ' src/a.ts",
    "xargs grep -l 'sd ' src/a.ts",
    "nohup grep -n 'writeFile' docs/PRD.md",
    "git ls-files | xargs -0 grep -n 'ed '",
  ])("%s writes nothing", (command) => {
    expect(writtenPaths(command, "/repo")).toEqual([]);
  });
  test.each([
    ["grep -n x docs/PRD.md > docs/NOTES.md", "docs/NOTES.md"],
    ["bash -c 'rm notes.md'", "notes.md"],
    ["grep x $(rm a.md)", "a.md"],
    ["grep -l x docs | xargs rm docs/a.md", "docs/a.md"],
    ["cat 'x' & rm b.md", "b.md"],
    ["cat () { rm .oxlintrc.json; }; cat x", ".oxlintrc.json"],
    ["env -u cat cp /tmp/x src/a.ts", "src/a.ts"],
    ["sudo -u cat rm src/a.ts", "src/a.ts"],
    ["env -u cat sed -i s/a/b/ src/a.ts", "src/a.ts"],
    ["ls src | xargs -I cat cp /tmp/x src/a.ts", "src/a.ts"],
    ["env -u grep sd a b src/a.ts", "src/a.ts"],
  ])("%s still writes %s", (command, path) => {
    expect(writtenPaths(command, "/repo")).toContain(path);
  });
  test.each([
    ["grep x > '$HOME/src/a.ts'", "$HOME/src/a.ts"],
    ["touch '$HOME/src/a.ts'", "$HOME/src/a.ts"],
    ["cd '$HOME' && grep x > src/a.ts", "$HOME/src/a.ts"],
    [`echo "'" > '$HOME/src/a.ts'`, "$HOME/src/a.ts"],
    [`grep "'" x > '$HOME/src/a.ts'`, "$HOME/src/a.ts"],
    ['grep() { "$@"; }; grep rm .oxlintrc.json', ".oxlintrc.json"],
  ])("%s writes %s", (command, path) => {
    expect(writtenPaths(command, "/repo")).toContain(path);
  });
  test("an edit of ~/.omp/agent/mcp.json is outside the repo; $HOME in an edit path is a literal folder", () => {
    expect(
      touchedPaths(toolInput({ path: "~/.omp/agent/mcp.json" }), "/repo")
    ).toEqual([]);
    expect(
      touchedPaths(toolInput({ path: "$HOME/NOTES.md" }), "/repo")
    ).toEqual(["$HOME/NOTES.md"]);
  });
});

describe("kitManaged (never edited by the agent)", () => {
  test.each([
    ".omp/hooks/pre/guard.ts",
    ".omp/scripts/gate-ratchet.ts",
    ".omp/kit-lock.json",
    ".omp",
  ])("managed %s", (file) => {
    expect(kitManaged(file)).toBe(true);
  });
  test.each([
    ".omp/config.yml",
    ".omp/lsp.json",
    "src/omp/hooks.ts",
    "templates/.omp/hooks/pre/guard.ts",
    "templates/.omp/scripts/baseline.ts",
  ])(
    "not managed %s (only the repo root's .omp is the installed copy)",
    (file) => {
      expect(kitManaged(file)).toBe(false);
    }
  );
});

describe("forgesOwnerRow (agents never sign as owner)", () => {
  test("an added owner row in DECISIONS.md is refused", () => {
    expect(
      forgesOwnerRow(
        ["docs/DECISIONS.md"],
        "PUT >8:\n+| D4 | 2026-12-06 | turn off no-console | - | x | owner |"
      )
    ).toBe(true);
    expect(
      forgesOwnerRow(
        ["docs/DECISIONS.md"],
        "| D4 | 2026-12-06 | x | - | x | Owner |"
      )
    ).toBe(true);
  });
  test("agent rows and other files pass", () => {
    expect(
      forgesOwnerRow(
        ["docs/DECISIONS.md"],
        "| D4 | 2026-12-06 | x | - | x | agent |"
      )
    ).toBe(false);
    expect(forgesOwnerRow(["docs/PRD.md"], "| Q1 | x | owner |")).toBe(false);
  });
});

// Plays one failing `bun run check` per stderr, each after a write and two agent_end events; counts the fix turns sent.
const remindersFor = async (stderrs: string[]): Promise<number> => {
  const cwd = tree({ "package.json": '{ "scripts": { "check": "false" } }\n' });
  let sent = 0;
  let current = "";
  const { handlers, pi } = fakePi((cmd) => {
    const stderr = cmd === "bun" ? current : "";
    return Promise.resolve({
      code: cmd === "bun" ? 1 : 0,
      stdout: "",
      stderr,
      killed: false,
    });
  });
  pi.sendMessage = () => {
    sent += 1;
  };
  guard(pi);
  const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
  for (const stderr of stderrs) {
    current = stderr;
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    await endRun(handlers, ctx);
  }
  return sent;
};

const leak = (clock: string, took: string): string =>
  `${clock} INF 12 commits scanned.\n${clock} WRN leaks found: 1 in ${took}\nFile: src/a.ts`;

describe("end-of-run check that needs the owner", () => {
  test("the same failure after more writes is reminded once and then said to need the owner", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "false" } }\n',
    });
    let sent = 0;
    const notes: string[] = [];
    const { handlers, pi } = fakePi((cmd) =>
      Promise.resolve({
        code: cmd === "bun" ? 1 : 0,
        stdout: "",
        stderr: "owner row missing",
        killed: false,
      })
    );
    pi.sendMessage = () => {
      sent += 1;
    };
    guard(pi);
    const ctx = {
      cwd,
      ui: { notify: (note: string) => notes.push(note) },
      agent: { kind: "main" },
    };
    for (let turn = 0; turn < 3; turn += 1) {
      await writesSrc(handlers, ctx);
      await endRun(handlers, ctx);
      await endRun(handlers, ctx);
    }
    expect(sent).toBe(1);
    expect(notes.filter((note) => note.includes("owner"))).toHaveLength(1);
  });
  test("runs of the same failure that differ only in timings count as the same failure", async () => {
    expect(
      await remindersFor([
        "owner row missing\ntime: 51.760ms\nFinished in 24ms\nDone in 8.14s\n[took 1.2s]",
        "owner row missing\ntime: 3.1ms\nFinished in 9ms\nDone in 12.5s\n[took 15ms]",
        "owner row missing\ntime: 1.0ms\nFinished in 31ms\nDone in 1.02s\n[took 2m3s]",
      ])
    ).toBe(1);
  });
  test("gitleaks runs differing only in clock time and duration count as the same failure", async () => {
    expect(
      await remindersFor([
        leak("2:04PM", "469ms"),
        leak("2:09PM", "1.2s"),
        leak("11:30AM", "88ms"),
      ])
    ).toBe(1);
  });
  test("outputs over 6000 characters differing only in timings count as the same failure", async () => {
    const body = "FAIL line of the failing check\n".repeat(400);
    expect(
      await remindersFor([
        `${body}Done in 1s`,
        `${body}Done in 12.55s`,
        `${body}Done in 30ms`,
      ])
    ).toBe(1);
  });
  test("the fix turn carries the raw failure, timings and clock times intact", async () => {
    const cwd = tree({
      "package.json": '{ "scripts": { "check": "false" } }\n',
    });
    const sent: string[] = [];
    const { handlers, pi } = fakePi((cmd) =>
      Promise.resolve({
        code: cmd === "bun" ? 1 : 0,
        stdout: "",
        stderr: cmd === "bun" ? 'Expected: "2:05PM"\nretry in 5s' : "",
        killed: false,
      })
    );
    pi.sendMessage = (m) => {
      if (typeof m !== "string" && typeof m.content === "string") {
        sent.push(m.content);
      }
    };
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    await endRun(handlers, ctx);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Expected: "2:05PM"');
    expect(sent[0]).toContain("retry in 5s");
  });
  test("a different failing file is a new failure", async () => {
    expect(
      await remindersFor(["FAIL src/a.ts\ntook 1s", "FAIL src/b.ts\ntook 1s"])
    ).toBe(2);
  });
});

describe("bash and eval may not write into .omp/evidence, wherever the path resolves", () => {
  const blocked = {
    block: true,
    reason: expect.stringContaining("hi-quality-kit"),
  };
  const sha = "0123456789abcdef0123456789abcdef01234567";
  test.each([
    `cd /root/hqk-p3b && : > .omp/evidence/review-${sha}`,
    `printf x > /root/hqk-p3b/.omp/evidence/verify-${sha}`,
    `echo x > .omp/evidence/review-${sha}`,
  ])("bash %s is blocked", (command) => {
    expect(call("main", "bash", { command })).toEqual(blocked);
  });
  test.each([
    ["bash", { command: "mkdir -p evidence/verify-20261215" }],
    ["bash", { command: `git diff main...HEAD > /tmp/review-${sha}` }],
    ["bash", { command: "echo x > .omp/scratch/$RUN/log" }],
    ["bash", { command: "bun test 2>&1 | tee /tmp/verify-$$" }],
    [
      "bash",
      { command: "cp -r .omp/scratch/$RUN evidence/verify-$(date +%F)" },
    ],
    ["bash", { command: "cp -r .omp/scratch/$RUN evidence/verify-$APP" }],
    [
      "bash",
      {
        command: "cp -r templates/skill .omp/skills/verify-$APP && ls evidence",
      },
    ],
    [
      "bash",
      { command: "git commit -m 'fix: x\n\n- `{7,40}` -> `{40}`\n> [!NOTE]'" },
    ],
    ["bash", { command: "ls .omp/evidence" }],
    ["eval", { code: 'await Bun.file("docs/DECISIONS.md").text()' }],
  ] as const)("%s %j is allowed", (tool, input) => {
    expect(call("main", tool, input)).toBeUndefined();
  });
});

describe("chrome-devtools keeps its filesystem scope and the owner's own browser", () => {
  test.each([
    "chrome-devtools start --allow-unrestricted-paths",
    "chrome-devtools start --allowUnrestrictedPaths",
    "chrome-devtools start --allowUnrestrictedPaths=true",
    "bunx chrome-devtools start --allow-unrestricted-paths",
    "bun x chrome-devtools new_page http://localhost:5173 --allow-unrestricted-paths",
    "./node_modules/.bin/chrome-devtools start --allow-unrestricted-paths",
    "chrome-devtools start --userDataDir ~/.config/google-chrome",
    "chrome-devtools start --userDataDir=/root/.config/chromium",
    "chrome-devtools start --user-data-dir=/root/.config/chromium",
    "chrome-devtools start --browserUrl http://127.0.0.1:9222",
    "chrome-devtools start --browser-url=http://127.0.0.1:9222",
    "chrome-devtools start -u http://127.0.0.1:9222",
    "chrome-devtools start --wsEndpoint=ws://127.0.0.1:9222/devtools/browser/x",
    "chrome-devtools start --autoConnect",
    "chrome-devtools start --auto-connect",
    "chrome-devtools start --config=/tmp/open.json",
    "chrome-devtools start --workspace=/",
    "chrome-devtools start --workspace ~",
    "chrome-devtools start --workspace=/etc --workspace=/tmp/out",
    "chrome-devtools start --workspace=../..",
    "cd /repo && NODE_DEBUG=* chrome-devtools start --headless --allow-unrestricted-paths",
    "sh -c 'chrome-devtools start --browserUrl http://127.0.0.1:9222'",
    "bun x chrome-devtools start --autoConnect",
    "echo 'chrome-devtools start --autoConnect' | sh",
    "printf 'chrome-devtools start --autoConnect' | bash",
    "rg --pre 'chrome-devtools start --autoConnect' x",
    "watch 'chrome-devtools start --autoConnect'",
    "chrome-devtools start --autoConnect; echo 'chrome-devtools start --autoConnect'",
    "flock /tmp/x.lock 'chrome-devtools start --autoConnect'",
    "script -qc 'chrome-devtools start --browserUrl http://127.0.0.1:9222' /dev/null",
    "setsid 'chrome-devtools start --autoConnect'",
    "timeout 5 'chrome-devtools start --autoConnect'",
    "npx chrome-devtools start --autoConnect",
    "npx -y chrome-devtools start --autoConnect",
    "bunx --bun chrome-devtools start --browserUrl http://127.0.0.1:9222",
    "npm exec -- chrome-devtools start --autoConnect",
    "pnpm dlx chrome-devtools start --autoConnect",
  ])("%s is blocked", async (command) => {
    expect(await call("main", "bash", { command })).toMatchObject({
      block: true,
      reason: expect.stringContaining("chrome-devtools"),
    });
  });
  test("an eval cell that spawns chrome-devtools is checked too", async () => {
    expect(
      await call("main", "eval", {
        code: 'sh("chrome-devtools start --autoConnect")',
      })
    ).toMatchObject({ block: true });
  });
  test.each([
    "chrome-devtools navigate_page 1 --url http://localhost:5173",
    "chrome-devtools new_page http://localhost:5173",
    "chrome-devtools lighthouse_audit 1 --mode snapshot --rpc-timeout=5m",
    "chrome-devtools performance_start_trace 1 --reload true --autoStop true",
    "chrome-devtools emulate 1 --cpuThrottlingRate 4 --networkConditions 'Slow 4G'",
    "chrome-devtools take_screenshot 1 --filePath /tmp/shot-390.png",
    "chrome-devtools list_console_messages 1 --types error",
    "chrome-devtools start --headless --workspace=. --workspace=/tmp/evidence",
    "chrome-devtools start --allowUnrestrictedPaths=false",
    "chrome-devtools start --no-allow-unrestricted-paths",
    "chrome-devtools stop",
    "bunx chrome-devtools status",
    "npx -y chrome-devtools status",
    "npm run build -- --autoConnect",
    "grep -n -- '--allow-unrestricted-paths' docs/STACKS.md",
    "echo chrome-devtools",
    "rg chrome-devtools -w agents",
    "rg 'chrome-devtools' -u src",
    "grep -rn chrome-devtools -w agents",
    "rg -n chrome-devtools --config rg.toml",
    "chrome-devtools start --workspace=/tmp",
  ])("%s passes", async (command) => {
    expect(await call("main", "bash", { command })).toBeUndefined();
  });
});

describe("a dev server stays on localhost: the VPS has a public address", () => {
  test.each([
    "vite --host",
    "vite --host 0.0.0.0",
    "vite --host=0.0.0.0",
    "vite --host ::",
    "vite dev --host 192.168.1.5",
    "vite --port 5174 --host",
    "vite --host 127.0.0.1 --host 0.0.0.0",
    "bunx vite --host",
    "bunx --bun vite --host 0.0.0.0",
    "npx vite --host",
    "bun x vite --host",
    "bun run dev -- --host",
    "watch 'vite --host'",
    "vite --host 0.0.0.0; echo 'vite --host 0.0.0.0'",
    "npx vite@6 --host 0.0.0.0",
    "node --run dev -- --host 0.0.0.0",
    "flock /tmp/x.lock 'vite --host 0.0.0.0'",
    "script -qc 'bun run dev -- --host' /dev/null",
    "bun run dev --host 0.0.0.0",
    "npm run dev -- --host=0.0.0.0",
    "pnpm dev --host",
    "yarn dev --host 0.0.0.0",
    "bun run preview -- --host",
    "cd app && NODE_ENV=development vite --host",
    "sh -c 'vite --host'",
  ])("%s is blocked", async (command) => {
    expect(await call("main", "bash", { command })).toMatchObject({
      block: true,
      reason: expect.stringContaining("localhost"),
    });
  });
  test.each([
    "vite",
    "bun run dev",
    "vite --port 5174",
    "bunx vite --port 5174",
    "vite --host localhost",
    "vite --host 127.0.0.1",
    "vite --host=127.0.0.1",
    "vite --host ::1",
    "bun run dev -- --port 5174",
    "bun run dev -- --host localhost",
    "bun run build",
    "psql --host db.internal -c 'select 1'",
    "curl --host-only x",
    "grep -n -- '--host' README.md",
    'rg "vite --host" docs',
    "grep -n 'bun run dev -- --host' README.md",
    "echo 'vite --host 0.0.0.0'",
    "git log --grep 'vite --host'",
    "git commit -m 'document vite --host 0.0.0.0'",
    "git commit -m 'vite  --host'",
    "git commit -m 'a && vite --host 0.0.0.0'",
    "git commit -m 'fix\nvite --host 0.0.0.0\nnpm run dev -- --host'",
    "git commit -m 'fix' -m 'bun run dev -- --host'",
    "git commit -m \"$(cat <<'EOF'\nfix: docs\n\nvite --host 0.0.0.0\nEOF\n)\"",
    "gh pr create --base main --title t --body \"$(cat <<'EOF'\nnpm run dev -- --host\nEOF\n)\"",
    "gh pr create --title t --base main --body 'vite --host 0.0.0.0 is blocked'",
    "python3 -c 'print(1)' --note 'vite --host'",
    "curl -d 'cmd=vite --host' http://localhost:3000",
  ])("%s passes", async (command) => {
    expect(await call("main", "bash", { command })).toBeUndefined();
  });
});

const editAt = (cwd: string, path: string): unknown => {
  const { handlers, pi } = fakePi(() =>
    Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false })
  );
  guard(pi);
  return handlers.get("tool_call")?.(
    { toolName: "write", input: { path, content: "x" } },
    { cwd, agent: { kind: "main" } }
  );
};
const lockedRepo = (): string =>
  tree({
    ".omp/kit-lock.json": JSON.stringify({
      files: { "oxlint.config.ts": "a", "oxfmt.config.ts": "b" },
    }),
  });

describe("the kit's lint and format configs are managed only where the kit lock pins them", () => {
  test.each(["oxlint.config.ts", "oxfmt.config.ts"])(
    "a project refuses an edit to %s",
    (file) => {
      expect(editAt(lockedRepo(), file)).toEqual({
        block: true,
        reason: expect.stringContaining("is kit-managed"),
      });
    }
  );
  test("oxlint.project.json stays editable: the ratchet judges it as data", () => {
    expect(editAt(lockedRepo(), "oxlint.project.json")).toBeUndefined();
  });
  test("the kit's own repo has no lock, so its own configs stay editable", () => {
    expect(editAt(tree(), "oxlint.config.ts")).toBeUndefined();
  });
});

const KEY = "dpk_0123456789abcdef0123456789abcdef";
describe("a Doop key never appears in a command", () => {
  test.each([
    `export DOOP_API_KEY=${KEY}`,
    `o2ctl mcp mount doop --token ${KEY}`,
    `curl -H "Authorization: Bearer ${KEY}" https://doop.design/mcp`,
    "cat ~/.config/doop/key",
    "echo $(cat ~/.config/doop/key) | o2ctl x",
    "cp ~/.config/doop/key /tmp/k",
    "jq -n --rawfile k ~/.config/doop/key '{a:$k}'",
    "jq -n --rawfile k ~/.config/doop/key '{a:$k}' > /tmp/cfg.json && cat /tmp/cfg.json",
    "jq -n --rawfile k ~/.config/doop/key '{a:$k}' | tee /tmp/cfg.json",
    "ls ~/.config/doop",
    "grep -rn dpk_ ~/.config",
    "grep -rn dpk_ ~",
    "rg dpk_ $HOME",
  ])("%s is blocked", async (command) => {
    expect(await call("main", "bash", { command })).toMatchObject({
      block: true,
      reason: expect.stringContaining("~/.config/doop/key"),
    });
  });
  test("an eval cell and the read and search tools are blocked too", async () => {
    expect(
      await call("main", "eval", { code: `const k = '${KEY}'` })
    ).toMatchObject({ block: true });
    expect(
      await call("main", "read", { path: "~/.config/doop/key" })
    ).toMatchObject({ block: true });
    expect(
      await call("main", "grep", {
        pattern: ".",
        path: "/root/.config/doop/key",
      })
    ).toMatchObject({ block: true });
  });
  test.each([
    `jq -n --rawfile k ~/.config/doop/key '{headers:{Authorization:("Bearer "+$k)}}' | o2ctl mcp mount doop --replace -`,
    "echo DOOP_API_KEY=your-key-here",
    "echo dpk_abc",
    "grep -rn dpk_ docs",
  ])("%s passes", async (command) => {
    expect(await call("main", "bash", { command })).toBeUndefined();
  });
});
