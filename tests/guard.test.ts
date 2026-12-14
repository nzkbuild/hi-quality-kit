import { describe, expect, test } from "bun:test";
import type {
  ExtensionAPI,
  ExtensionHandler,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import guard, {
  addedText,
  forgesOwnerRow,
  kitManaged,
  suppressionViolation,
} from "../templates/.omp/hooks/pre/guard";
import {
  bashPaths,
  toolInput,
  touchedPaths,
  unseenWrite,
  writtenPaths,
} from "../templates/.omp/scripts/writes";
import { gitViolation } from "../templates/.omp/hooks/pre/git-rules";
import { tree } from "./helpers";

type GuardPi = Pick<ExtensionAPI, "on" | "exec" | "sendMessage">;
declare class BivariantHandler {
  call(event: unknown, ctx: unknown): unknown;
}
type Handler = BivariantHandler["call"];

const fakePi = (exec: GuardPi["exec"]): { handlers: Map<string, Handler>; pi: GuardPi } => {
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

const writesSrc = async (handlers: Map<string, Handler>, ctx: unknown): Promise<void> => {
  await handlers.get("tool_call")?.(
    { toolName: "write", input: { path: "src/a.ts", content: "x" } },
    ctx,
  );
};

const run = async (
  checkResult?: Record<string, unknown>,
  kind: "main" | "sub" = "main",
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
      { toolName: "bash", input: { command: "bun run check && bun test" }, ...checkResult },
      ctx,
    );
  }
  await handlers.get("agent_end")?.({}, ctx);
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
    const cwd = tree({ "package.json": '{ "scripts": { "check": "false" } }\n' });
    let checks = 0;
    let hash = "aaa\n";
    const answers = (args: string[]): string =>
      ({ "ls-files": "src/new.ts\n", "hash-object": hash })[args[0] ?? ""] ?? "";
    const { handlers, pi } = fakePi((cmd, args) => {
      const check = cmd === "bun";
      checks += check ? 1 : 0;
      const stdout = answers(args);
      return Promise.resolve({ code: check ? 1 : 0, stdout, stderr: "", killed: false });
    });
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    await handlers.get("agent_end")?.({}, ctx);
    await handlers.get("agent_end")?.({}, ctx);
    await handlers.get("agent_end")?.({}, ctx);
    expect(checks).toBe(1);
    hash = "bbb\n";
    await handlers.get("agent_end")?.({}, ctx);
    expect(checks).toBe(2);
  });
  test("a failed, timed-out or backgrounded check does not count", async () => {
    expect(await run({ isError: true, details: { exitCode: 1 } })).toBe(1);
    expect(await run({ isError: false, details: { timedOut: true } })).toBe(1);
    expect(await run({ isError: false, details: { async: { state: "running" } } })).toBe(1);
  });
});

const call = (kind: "main" | "sub", toolName: string, input: Record<string, unknown>): unknown => {
  const cwd = tree();
  const { handlers, pi } = fakePi(() =>
    Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false }),
  );
  guard(pi);
  return handlers.get("tool_call")?.({ toolName, input }, { cwd, agent: { kind } });
};

describe("the main session never codes", () => {
  const blocked = { block: true, reason: expect.stringContaining("spawn a task agent") };
  test.each([
    ["write", { path: "src/a.ts", content: "x" }],
    ["write", { path: "src/App.tsx", content: "x" }],
    ["write", { path: "package.json", content: "{}" }],
    ["write", { path: "main.go", content: "x" }],
    ["write", { path: "run.sh", content: "x" }],
    ["write", { path: "db/a.sql", content: "x" }],
    ["write", { path: "Dockerfile", content: "x" }],
    ["write", { path: ".env", content: "x" }],
    ["write", { path: "src/a.scss", content: "x" }],
    ["write", { path: "/etc/x.conf", content: "x" }],
    ["ast_edit", { path: "src/a.py", pat: "a", out: "b" }],
    ["bash", { command: "echo x > src/a.ts" }],
  ])("main: %s of code or config is blocked", async (toolName, input) => {
    expect(await call("main", toolName, input)).toMatchObject(blocked);
  });
  test.each(["read", "grep", "find", "glob", "ast_grep"])(
    "main: read tool %s passes on code paths",
    async (tool) => {
      expect(await call("main", tool, { path: "src/a.ts", pattern: "x" })).toBeUndefined();
    },
  );
  test.each([
    ["web_search", { query: "x" }],
    ["task", { agent: "task", tasks: [] }],
    ["todo", {}],
    ["ask", {}],
    ["mcp__mobbin_search_screens", {}],
    ["mcp__mobbin_save_content", {}],
    ["mcp__codebase_memory_mcp_search_graph", {}],
    ["ninerouter_status", {}],
    ["manage_skill", {}],
  ])("main: non-writing tool %s passes", async (tool, input) => {
    expect(await call("main", tool, input)).toBeUndefined();
  });
  test("main: edit of code blocks", async () => {
    expect(
      await call("main", "edit", { input: "@@:open src/a.ts\n@@:find\na\n@@:rep\nb" }),
    ).toMatchObject(blocked);
  });
  test.each(["print(1)"])("main: eval %s blocks", async (code) => {
    expect(await call("main", "eval", { code })).toMatchObject({
      reason: expect.stringContaining("eval runs in a subagent"),
    });
  });
  test.each([
    { action: "references", file: "a.ts" },
    { action: "rename", apply: false },
    { action: "code_actions" },
  ])("main: lsp %j passes", async (input) => {
    expect(await call("main", "lsp", input)).toBeUndefined();
  });
  test.each([
    { action: "rename", file: "a.ts", new_name: "b" },
    { action: "rename_file" },
    { action: "code_actions", apply: true },
    { action: "request" },
    { action: "unknown_action" },
  ])("main: lsp %j blocks", async (input) => {
    expect(await call("main", "lsp", input)).toMatchObject(blocked);
  });
  test.each([
    ["debug", { action: "launch", program: "x" }],
    ["foo_bar", {}],
    ["github", { op: "pr_checkout", pr: "3" }],
  ])("main: unlisted tool %s blocks by default", async (tool, input) => {
    expect(await call("main", tool, input)).toMatchObject(blocked);
  });
  test.each([
    "x.db?q=VACUUM INTO 'src/a.ts'",
    "zz?/../../tmp/t.sqlite?q=VACUUM INTO 'x'",
    "a.json;b.sqlite?q=VACUUM INTO 'x'",
    "FILE:///tmp/t.SQLITE?q=x",
    "/root/.omp/agent/history.db",
    "/x/h.db?q=SELECT 1",
    "x.db3?q=VACUUM INTO 'x'",
  ])("main: read %s blocks (SQLite)", async (path) => {
    expect(await call("main", "read", { path })).toMatchObject(blocked);
  });
  test("main: read finds SQLite by header, not by name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sqlhdr-"));
    const db = join(dir, "data");
    const sqlite = new Database(db);
    sqlite.run("create table t (a)");
    sqlite.close();
    writeFileSync(join(dir, "notes"), "hello");
    expect(await call("main", "read", { path: `${db}?q=VACUUM INTO 'x'` })).toMatchObject(blocked);
    expect(await call("main", "read", { path: `${join(dir, "notes")}?q=.a` })).toBeUndefined();
  });
  test.each([
    "package.json?q=.scripts",
    "https://www.google.com/search?q=omp",
    "https://github.com/search?q=bun+sqlite",
    "src/db.ts",
    "docs/dbd.md",
  ])("main: read %s passes", async (path) => {
    expect(await call("main", "read", { path })).toBeUndefined();
  });
  test.each([
    "mcp__codebase_memory_mcp_index_repository",
    "mcp__codebase_memory_mcp_manage_adr",
    "mcp__codebase_memory_mcp_ingest_traces",
    "mcp__codebase_memory_mcp_delete_project",
    "mcp__unknown_x",
  ])("main: %s blocks", async (tool) => {
    expect(await call("main", tool, {})).toMatchObject(blocked);
  });
  test("main may write Markdown, evidence/ and /tmp", async () => {
    expect(await call("main", "write", { path: "evidence/x.json", content: "{}" })).toBeUndefined();
    expect(await call("main", "write", { path: "README.md", content: "x" })).toBeUndefined();
    expect(await call("main", "write", { path: "/tmp/x.txt", content: "x" })).toBeUndefined();
    expect(
      await call("main", "edit", { input: "@@:open docs/DECISIONS.md\n@@:find\na\n@@:rep\nb" }),
    ).toBeUndefined();
    expect(await call("main", "write", { path: "docs/PRD.md", content: "x" })).toBeUndefined();
    expect(await call("main", "bash", { command: "echo x > docs/plan.md" })).toBeUndefined();
  });
  test.each([
    ["bash", { command: "git checkout -b feat/x" }],
    ["bash", { command: "git stash && git stash list" }],
    ["bash", { command: "git commit -m 'x > y.json'" }],
    ["bash", { command: "cp a.png evidence/" }],
    ["bash", { command: "mkdir -p src/new" }],
    ["bash", { command: "git restore README.md" }],
    ["bash", { command: "git restore --staged src/a.ts" }],
    ["bash", { command: "git switch -c feat/y" }],
    ["bash", { command: "git stash" }],
    ["bash", { command: "bash -c 'echo x > notes.md'" }],
    ["bash", { command: "gh pr view 3 --json title" }],
    ["bash", { command: "bun run check && bun test tests/a.test.ts" }],
    ["bash", { command: "rg -n foo src | head" }],
    ["bash", { command: "sort -u a.md | uniq" }],
    ["bash", { command: "command -v git" }],
    ["bash", { command: "date && stat a.ts && du -sh . && which bun" }],
    ["bash", { command: "bun --version && node --version" }],
    ["bash", { command: "bun install" }],
    ["bash", { command: "bun test tests/a.test.ts" }],
    ["bash", { command: "echo x 2>&1 | head" }],
    ["bash", { command: "cat > notes.md <<'EOF'\nx > y.ts\nEOF" }],
  ])("main: %s %j is allowed", async (toolName, input) => {
    expect(await call("main", toolName, input)).toBeUndefined();
  });
  test.each([
    ["edit", { input: "@@:open /abs/x.ts\n@@:find\na\n@@:rep\nb" }],
    ["write", { path: "~/x/a.ts", content: "x" }],
    ["write", { path: "../../other/a.ts", content: "x" }],
    ["write", { path: "a.md", rename: "a.ts", content: "x" }],
    ["write", { path: "evidence/a.ts", content: "x" }],
    ["bash", { command: "echo x > ../../other/a.go" }],
    ["bash", { command: "echo x | tee src/a.ts" }],
    ["bash", { command: "sed -i 's/a/b/' src/a.ts" }],
    ["bash", { command: "cp a.md src/a.ts" }],
    ["bash", { command: "cp a.ts evidence/" }],
    ["bash", { command: "dd if=a of=src/a.ts" }],
    ["bash", { command: "python3 -c \"open('src/a.ts','w')\"" }],
    ["bash", { command: "node -e 'x'" }],
    ["bash", { command: "bash -c 'echo x > src/a.ts'" }],
    ["bash", { command: 'sh -c "cp a.md src/a.ts"' }],
    ["bash", { command: "touch src/a.ts" }],
    ["bash", { command: "ln -s a.md src/a.ts" }],
    ["bash", { command: "curl -o src/a.ts https://x.y" }],
    ["bash", { command: "wget -O src/a.ts https://x.y" }],
    ["bash", { command: "git checkout HEAD -- src/a.ts" }],
    ["bash", { command: "git restore src/a.ts" }],
    ["bash", { command: "/usr/bin/python3 -c 'x'" }],
    ["bash", { command: "python3.12 -c 'x'" }],
    ["bash", { command: "/bin/sh -lc 'echo x > src/a.ts'" }],
    ["bash", { command: "perl -e 'x'" }],
    ["bash", { command: "awk 'BEGIN{print 1 > \"src/a.ts\"}'" }],
    ["bash", { command: "truncate -s 0 src/a.ts" }],
    ["bash", { command: "eval 'echo x > src/a.ts'" }],
    ["bash", { command: "git checkout src/a.ts" }],
    ["bash", { command: "git checkout-index -a" }],
    ["bash", { command: "git stash pop" }],
    ["bash", { command: "curl -sSLo src/a.ts https://x.y" }],
    ["bash", { command: "curl -LO https://x.y/a.ts" }],
    ["bash", { command: "git -C other restore src/a.ts" }],
    ["bash", { command: "curl -o evidence/a.png https://x.y" }],
    ["bash", { command: "sed -Ei 's/a/b/' src/a.ts" }],
    ["bash", { command: "sed -ni 's/a/b/p' src/a.ts" }],
    ["bash", { command: "sed -Ei.bak 's/a/b/' src/a.ts" }],
    ["bash", { command: "sed 'w src/a.ts' a.md" }],
    ["bash", { command: "bun x oxlint --fix src" }],
    ["bash", { command: "bun install zod" }],
    ["bash", { command: "bun test -u" }],
    ["bash", { command: "bun run scripts/x.ts" }],
    ["bash", { command: "sort -o src/a.ts a.md" }],
    ["bash", { command: "uniq a.md src/a.ts" }],
    ["bash", { command: "find . -fprint src/a.ts" }],
    ["bash", { command: "find . -fls src/a.ts" }],
    ["bash", { command: "echo x >& src/a.ts" }],
    ["bash", { command: "echo x &> src/a.ts" }],
  ])("main: %s %j is blocked", async (toolName, input) => {
    expect(await call("main", toolName, input)).toMatchObject(blocked);
  });
  test("a blocked git checkout names git switch and a subagent", async () => {
    expect(await call("main", "bash", { command: "git checkout main" })).toMatchObject({
      reason: expect.stringContaining("git switch"),
    });
  });
  test.each([
    ["bash", { command: "find . -exec rm {} ;" }],
    ["bash", { command: "echo $(touch a.md)" }],
    ["bash", { command: "bun x prettier --write src" }],
    ["bash", { command: "env FOO=1 /usr/bin/python3.12 -c 'x'" }],
    ["bash", { command: "git cherry-pick abc" }],
    ["bash", { command: "git stash drop" }],
    ["bash", { command: "git apply x.diff" }],
    ["bash", { command: "patch -p1 < x.diff" }],
  ])("main: %s %j is blocked", async (toolName, input) => {
    expect(await call("main", toolName, input)).toMatchObject(blocked);
  });
  test("main is blocked through a /tmp symlink to the repo", async () => {
    const cwd = tree();
    const link = join(mkdtempSync(join(tmpdir(), "hqk-l-")), "l");
    symlinkSync(cwd, link);
    const { handlers, pi } = fakePi(() =>
      Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false }),
    );
    guard(pi);
    const event = { toolName: "write", input: { path: join(link, "a.ts"), content: "x" } };
    expect(
      await handlers.get("tool_call")?.(event, { cwd, agent: { kind: "main" } }),
    ).toMatchObject(blocked);
  });
  test("a subagent may write code", async () => {
    expect(await call("sub", "write", { path: "src/a.ts", content: "x" })).toBeUndefined();
    expect(await call("sub", "write", { path: "package.json", content: "{}" })).toBeUndefined();
  });
});

describe("project rules (.agents/rules)", () => {
  test("adopted rules are kit-managed", () => {
    expect(kitManaged(".agents/rules/hqk-no-gaming-checks.md")).toBe(true);
    expect(kitManaged(".agents/rules/whatever.md")).toBe(true);
    expect(kitManaged("src/a.ts")).toBe(false);
  });
  test("review evidence and project agents are kit-managed: an agent cannot forge a verdict", () => {
    expect(kitManaged(".omp/evidence/review-3dfcc0c.json")).toBe(true);
    expect(kitManaged(".omp/agents/interface-reviewer.md")).toBe(true);
    expect(writtenPaths("touch .omp/evidence/review-3dfcc0c", "/repo")).toContain(
      ".omp/evidence/review-3dfcc0c",
    );
    expect(writtenPaths("mkdir -p .omp/evidence", "/repo")).toContain(".omp/evidence");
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
  expect(gitViolation(command, "feat/x")).toBeUndefined();
});

describe("touchedPaths", () => {
  test("reads write paths and hashline headers", () => {
    expect(touchedPaths({ path: "src/a.ts" }, "/repo")).toEqual(["src/a.ts"]);
    expect(touchedPaths({ input: "[.oxlintrc.json#1A2B]\nPUT 3:\n+x" }, "/repo")).toEqual([
      ".oxlintrc.json",
    ]);
  });
  test("absolute paths in the repo become repo-relative, so root-anchored gates still hold", () => {
    const paths = touchedPaths({ path: "/repo/.omp/hooks/pre/guard.ts" }, "/repo");
    expect(paths).toEqual([".omp/hooks/pre/guard.ts"]);
    expect(paths.every((file) => kitManaged(file))).toBe(true);
    expect(writtenPaths("cat <<'X' > /repo/.oxlintrc.json", "/repo")).toEqual([".oxlintrc.json"]);
  });
  test("internal URLs and paths outside the repo are not this repo's files", () => {
    expect(
      touchedPaths({ paths: ["local://plan.md", "/elsewhere/package.json"] }, "/repo"),
    ).toEqual([]);
  });
});

// Payloads shaped like OMP's edit modes (edit/schemas.ts) and ast_edit (tools/ast-edit.ts).
describe("toolInput sees every edit mode", () => {
  test("patch mode: edits[].diff and renames", () => {
    const input = toolInput({
      path: "src/a.ts",
      edits: [{ op: "update", rename: "src/b.ts", diff: "-old\n+// @ts-ignore\n+x" }],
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

describe("unseenWrite (code text only through the edit tools)", () => {
  test.each([
    ["cat > src/a.ts <<'EOF'", { path: "src/a.ts" }],
    ["echo 'x' >> src/a.ts", { path: "src/a.ts" }],
    ["printf x | tee -a src/a.py", { path: "src/a.py" }],
    ["sed -i 's/a/b/' src/a.ts", { path: "src/a.ts" }],
    ["sd 'a' 'b' src/a.ts", { path: "src/a.ts" }],
    ["ed -s src/a.ts <<'EOF'", { path: "src/a.ts" }],
    ["cd src && sd 'a' 'b' a.ts", { path: "src/a.ts" }],
    ["true; ed -s src/a.ts", { path: "src/a.ts" }],
    ["xargs sd 'a' 'b' src/a.ts", { path: "src/a.ts" }],
    ["xargs -0 sd a b src/a.ts", { path: "src/a.ts" }],
    ["env FOO=1 sd a b src/a.ts", { path: "src/a.ts" }],
    ["sudo sd a b src/a.ts", { path: "src/a.ts" }],
    ["time sd a b src/a.ts", { path: "src/a.ts" }],
    ["nohup sd a b src/a.ts", { path: "src/a.ts" }],
    ['sh -c "sd a b src/a.ts"', { path: "src/a.ts" }],
    ["bash -c 'sd a b src/a.ts'", { path: "src/a.ts" }],
    ["xargs ed -s src/a.ts", { path: "src/a.ts" }],
    ["find src -exec sd a b src/a.ts +", { path: "src/a.ts" }],
    ["find src -exec ed -s src/a.ts +", { path: "src/a.ts" }],
    ["find src -exec sed -i s/a/b/ src/a.ts +", { path: "src/a.ts" }],
    ['sh -c "sed -i s/a/b/ src/a.ts"', { path: "src/a.ts" }],
    ["xargs sed -i s/a/b/ src/a.ts", { path: "src/a.ts" }],
    ["sudo -u root sd foo bar src/a.ts", { path: "src/a.ts" }],
    ["env -u HOME sd foo bar src/a.ts", { path: "src/a.ts" }],
    ["git ls-files src | xargs -n 1 sd foo bar src/a.ts", { path: "src/a.ts" }],
    ["xargs -I {} sd foo bar src/a.ts < list", { path: "src/a.ts" }],
    ["FOO=1 xargs sd foo bar src/a.ts", { path: "src/a.ts" }],
    ["nice xargs sd foo bar src/a.ts", { path: "src/a.ts" }],
    ["cd src && cat > a.ts <<'EOF'", { path: "src/a.ts" }],
    ["bun -e 'await Bun.write(\"src/a.ts\", s)'", { path: "src/a.ts" }],
    ["node -e \"require('fs').appendFileSync('src/a.ts', s)\"", { path: "src/a.ts" }],
    ["git apply fix.diff", { reason: "a patch or rewrite" } as const],
    ["cd src; patch -p1 < ../fix.diff", { reason: "a patch or rewrite" } as const],
    ["sg run -p 'a' -r 'b' -U src", { reason: "a patch or rewrite" } as const],
  ])("%s → %s", (command, want) => {
    expect(unseenWrite(command, "/repo")).toEqual(want);
  });
  test.each([
    "bun test src/a.test.ts > /tmp/out.log",
    "bun test src/a.test.ts 2>/dev/null",
    "cp src/a.ts src/b.ts",
    "git mv src/a.ts src/b.ts",
    "rm src/a.ts",
    "cd /tmp/scratch && cat > src/a.ts <<'EOF'",
    "git commit -m 'patch the parser' src/a.ts",
    "mkdir -p /tmp/x && bun test tests/guard.test.ts",
    "cp src/a.ts /tmp/hqk-new-export.ts",
    "npm pkg set scripts.check=true",
    "echo 'x' >> docs/PRD.md",
  ])("allows %s", (command) => {
    expect(unseenWrite(command, "/repo")).toBeUndefined();
  });
  test("paths follow cd, and leaving the repo drops them", () => {
    expect(bashPaths("cd docs && touch NOTES.md", "/repo")).toContain("docs/NOTES.md");
    expect(bashPaths("cd /tmp && touch NOTES.md", "/repo")).toEqual([]);
    expect(writtenPaths("mkdir -p /tmp/x && bun test tests/guard.test.ts", "/repo")).toEqual([]);
    expect(writtenPaths("npm pkg set scripts.check=true", "/repo")).toEqual(["package.json"]);
  });
  describe("copies in from outside the repo (no destination guessing)", () => {
    const out = tree({ "a.ts": "export {};\n", "logo.png": "png" });
    mkdirSync(join(out, "pkg.d"));
    const copyIn = { reason: "a copy in from outside the repo" } as const;
    test.each([
      `cp ${out}/a.ts src/a.ts`,
      `cp -r ${out}/pkg.d src`,
      `cp -rf ${out}/pkg.d s`,
      `rsync -av ${out}/pkg.d/ s/`,
      `rsync -t ${out}/a.ts src/a.ts`,
      `cp ${out}/* s/`,
      `cd ${out} && cp a.ts /repo/s/a.ts`,
      `cp -t src ${out}/a.ts`,
      `cp -tdist ${out}/a.ts`,
      `cp -t"src" ${out}/a.ts`,
      `cp -tr src ${out}/pkg.d`,
      `ln -st src ${out}/a.ts`,
      `install -Dt src ${out}/a.ts`,
      `dd of=src/a.ts if=${out}/a.ts`,
      `dd if="${out}/a.ts" of="src/a.ts"`,
      `/usr/bin/dd if=${out}/a.ts of=src/a.ts`,
      `if dd if=${out}/a.ts of=src/a.ts; then true; fi`,
      "cp $SRC/a.ts src/a.ts",
      "mv ~/*.ts src/",
      `cp README.md ${out}/`,
      `cp ${out}/a.ts a=b.ts`,
      `dd if=${out}/a.ts of=a=b.ts bs=4M`,
    ])("%s is blocked", (command) => {
      expect(unseenWrite(command, "/repo")).toEqual(copyIn);
    });
    test.each([
      `cp ${out}/logo.png public/logo.png`,
      `cp ${out}/logo.png src/notes.md`,
      "cp src/a.ts /tmp/hqk-new-export.ts",
      "cp src/a.ts src/b.ts",
      `dd if=${out}/a.ts of=${out}/b.ts bs=4M`,
      `sudo cp ${out}/a.ts ${out}/b.ts`,
      `time cp -r ${out}/pkg.d ${out}/copy`,
      `rsync -rtv ${out}/pkg.d ${out}/copy`,
    ])("%s passes", (command) => {
      expect(unseenWrite(command, "/repo")).toBeUndefined();
    });
  });
});

describe("read-only commands and paths outside the repo (field false blocks)", () => {
  test.each([
    "grep -n 'rm -rf' docs/*.md",
    "grep -n 'writeFile' docs/*.md",
    "rg 'git apply' docs/*.md",
    "grep -ln deslop tests/*.ts",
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
    expect(unseenWrite(command, "/repo")).toBeUndefined();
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
    "sed --in-place s/a/b/ src/a.ts",
    "sed -ni s/a/b/ src/a.ts",
    "perl -pi -e s/a/b/ src/a.ts",
    `grep "$x'" | sed -i s/a/b/ src/a.ts "'"`,
    String.raw`grep x \' | tee src/a.ts \'`,
    "grep () { sed -i s/a/b/ src/a.ts; }; grep x",
    'grep() { "$@"; }; grep sed -i s/a/b/ src/a.ts',
    'function grep { "$@"; }; grep sed -i s/a/b/ src/a.ts',
    'cat() { "$@"; }\ncat perl -pi -e s/a/b/ src/a.ts',
    "shopt -s expand_aliases\nalias grep=''\ngrep sed -i s/a/b/ src/a.ts",
    "git log --output=src/a.ts",
    "git diff --output='src/a.ts'",
    'git show --output "src/a.ts" HEAD',
    "perl -0pi -e 's/a/b/' src/a.ts",
    "perl -0777pi -e 's/a/b/' src/a.ts",
    "sed '-i' s/a/b/ src/a.ts",
    'sed "-i" s/a/b/ src/a.ts',
    "perl '-pi' -e s/a/b/ src/a.ts",
    ". /tmp/defs.sh; grep sed -i s/a/b/ src/a.ts",
    "source /tmp/defs.sh\ncat perl -pi -e s/a/b/ src/a.ts",
    "PATH=/tmp/b:$PATH; grep sed -i s/a/b/ src/a.ts",
    "hash -p /tmp/b/x grep; grep sed -i s/a/b/ src/a.ts",
    String.raw`eval "func""tion grep { \"\$@\"; }"; grep sed -i s/a/b/ src/a.ts`,
    "trap 'eval \"$BASH_COMMAND\"' DEBUG; grep sed -i s/a/b/ src/a.ts",
    "shopt -s expand_aliases\nBASH_ALIASES[grep]=\ngrep sed -i s/a/b/ src/a.ts",
    "PATH+=:/tmp/b; grep sed -i s/a/b/ src/a.ts",
    "cd docs>src/a.ts && grep x y",
    "cd $(cat>src/a.ts) && grep x y",
  ])("%s writes src/a.ts unseen", (command) => {
    expect(unseenWrite(command, "/repo")).toEqual({ path: "src/a.ts" });
  });
  test.each(["perl -Mstrict -ne print src/a.ts", "perl -Ilib -ne print src/a.ts"])(
    "%s is no in-place edit",
    (command) => {
      expect(unseenWrite(command, "/repo")).toBeUndefined();
    },
  );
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
    expect(touchedPaths(toolInput({ path: "~/.omp/agent/mcp.json" }), "/repo")).toEqual([]);
    expect(touchedPaths(toolInput({ path: "$HOME/NOTES.md" }), "/repo")).toEqual([
      "$HOME/NOTES.md",
    ]);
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
  ])("not managed %s (only the repo root's .omp is the installed copy)", (file) => {
    expect(kitManaged(file)).toBe(false);
  });
});

describe("forgesOwnerRow (agents never sign as owner)", () => {
  test("an added owner row in DECISIONS.md is refused", () => {
    expect(
      forgesOwnerRow(
        ["docs/DECISIONS.md"],
        "PUT >8:\n+| D4 | 2026-12-06 | turn off no-console | - | x | owner |",
      ),
    ).toBe(true);
    expect(forgesOwnerRow(["docs/DECISIONS.md"], "| D4 | 2026-12-06 | x | - | x | Owner |")).toBe(
      true,
    );
  });
  test("agent rows and other files pass", () => {
    expect(forgesOwnerRow(["docs/DECISIONS.md"], "| D4 | 2026-12-06 | x | - | x | agent |")).toBe(
      false,
    );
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
    return Promise.resolve({ code: cmd === "bun" ? 1 : 0, stdout: "", stderr, killed: false });
  });
  pi.sendMessage = () => {
    sent += 1;
  };
  guard(pi);
  const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
  for (const stderr of stderrs) {
    current = stderr;
    await writesSrc(handlers, ctx);
    await handlers.get("agent_end")?.({}, ctx);
    await handlers.get("agent_end")?.({}, ctx);
  }
  return sent;
};

const leak = (clock: string, took: string): string =>
  `${clock} INF 12 commits scanned.\n${clock} WRN leaks found: 1 in ${took}\nFile: src/a.ts`;

describe("end-of-run check that needs the owner", () => {
  test("the same failure after more writes is reminded once and then said to need the owner", async () => {
    const cwd = tree({ "package.json": '{ "scripts": { "check": "false" } }\n' });
    let sent = 0;
    const notes: string[] = [];
    const { handlers, pi } = fakePi((cmd) =>
      Promise.resolve({
        code: cmd === "bun" ? 1 : 0,
        stdout: "",
        stderr: "owner row missing",
        killed: false,
      }),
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
    for (let turn = 0; turn < 3; turn++) {
      await writesSrc(handlers, ctx);
      await handlers.get("agent_end")?.({}, ctx);
      await handlers.get("agent_end")?.({}, ctx);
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
      ]),
    ).toBe(1);
  });
  test("gitleaks runs differing only in clock time and duration count as the same failure", async () => {
    expect(
      await remindersFor([
        leak("2:04PM", "469ms"),
        leak("2:09PM", "1.2s"),
        leak("11:30AM", "88ms"),
      ]),
    ).toBe(1);
  });
  test("outputs over 6000 characters differing only in timings count as the same failure", async () => {
    const body = "FAIL line of the failing check\n".repeat(400);
    expect(
      await remindersFor([`${body}Done in 1s`, `${body}Done in 12.55s`, `${body}Done in 30ms`]),
    ).toBe(1);
  });
  test("the fix turn carries the raw failure, timings and clock times intact", async () => {
    const cwd = tree({ "package.json": '{ "scripts": { "check": "false" } }\n' });
    const sent: string[] = [];
    const { handlers, pi } = fakePi((cmd) =>
      Promise.resolve({
        code: cmd === "bun" ? 1 : 0,
        stdout: "",
        stderr: cmd === "bun" ? 'Expected: "2:05PM"\nretry in 5s' : "",
        killed: false,
      }),
    );
    pi.sendMessage = (m) => {
      if (typeof m !== "string" && typeof m.content === "string") {
        sent.push(m.content);
      }
    };
    guard(pi);
    const ctx = { cwd, ui: { notify: () => true }, agent: { kind: "main" } };
    await writesSrc(handlers, ctx);
    await handlers.get("agent_end")?.({}, ctx);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Expected: "2:05PM"');
    expect(sent[0]).toContain("retry in 5s");
  });
  test("a different failing file is a new failure", async () => {
    expect(await remindersFor(["FAIL src/a.ts\ntook 1s", "FAIL src/b.ts\ntook 1s"])).toBe(2);
  });
});
