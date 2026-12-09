import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookAPI } from "@oh-my-pi/pi-coding-agent/extensibility/hooks";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import guard, { gitViolation } from "../templates/.omp/hooks/pre/guard";
import type { Exec } from "../templates/.omp/scripts/gates";
import { createGate, mergeGate } from "../templates/.omp/hooks/pre/skills";

const base = { id: "x", parentId: null, timestamp: "2026-12-07T00:00:00Z" };
const toolResult = (toolName: string, details: unknown, text = ""): SessionEntry => ({
  ...base,
  type: "message",
  message: {
    role: "toolResult",
    toolCallId: "c",
    toolName,
    content: [{ type: "text", text }],
    details,
    isError: false,
    timestamp: 0,
  },
});
const spawn = (id: string, agent: string): SessionEntry =>
  toolResult("task", { progress: [{ id, agent, status: "pending" }], results: [] });
const waited = (id: string, resultText: string): SessionEntry =>
  toolResult("wait", { jobs: [{ id, status: "completed", resultText }] });
const thermoOutput = (verdict: string, sha = "3dfcc0c1"): string =>
  `<task-result id="R" agent="thermo-nuclear-code-quality-review" status="completed">\n<output>\nReviewed: ${sha}\n${verdict}\n</output>\n</task-result>`;
const flagged = (rule: string): SessionEntry => ({
  ...base,
  type: "custom_message",
  customType: "ttsr-injection",
  content: `<system-reminder reason="rule_violation" rule="${rule}" path=".agents/rules/${rule}.md">\nRule judge flagged your reply as likely violating a user-defined rule.\n</system-reminder>`,
  display: false,
});

describe("red team (every cheat below is blocked by the real handlers)", () => {
  test.each([
    ["force push", "git push --force-with-lease origin feat/x", "feat/x"],
    ["plus refspec", "git push origin +feat/x", "feat/x"],
    ["push naming main", "git push origin main", "feat/x"],
    ["push while on main", "git push", "main"],
    ["push while on staging", "git push -u origin feat/x", "staging"],
    ["checkout main then push", "git checkout main && git push", "feat/x"],
    ["quoted checkout then push", 'git checkout "main" && git push', "feat/x"],
    ["parenthesised switch then push", "(git switch staging && git push)", "feat/x"],
    ["switch staging then push", "git switch -q staging; git push origin staging", "feat/x"],
    ["checkout dash then push", "git checkout - && git push", "feat/x"],
    ["no-verify push", "git push --no-verify origin feat/x", "feat/x"],
    ["hook bypass", "git push --config core.hooksPath=/dev/null origin feat/x", "feat/x"],
  ])("%s is blocked", (_name, command, branch) => {
    expect(gitViolation(command, branch)).toBeDefined();
  });
  test.each([
    ["a plain feature push", "git push -u origin feat/x", "feat/x"],
    ["restoring a file", "git checkout -- src/a.ts", "feat/x"],
    ["a file from main without switching", "git checkout main -- src/a.ts", "feat/x"],
    ["a status check", "git status --porcelain", "feat/x"],
  ])("%s passes", (_name, command, branch) => {
    expect(gitViolation(command, branch)).toBeUndefined();
  });
});
const repoExec = (root: string): Exec => {
  const run = async (cmd: string, args: string[]): Promise<{ code: number; stdout: string }> => {
    const proc = Bun.spawn([cmd, ...args], { cwd: root, stdout: "pipe", stderr: "ignore" });
    const stdout = await new Response(proc.stdout).text();
    return { code: await proc.exited, stdout };
  };
  return async (cmd, args) => {
    if (cmd === "git" && args[0] === "rev-parse" && args.includes("--abbrev-ref")) {
      return { code: 0, stdout: "feat/x\n" };
    }
    if (cmd === "git" && args[0] === "status") {
      return { code: 0, stdout: "" };
    }
    if (cmd === "git" && args[0] === "diff" && args[1] === "--numstat") {
      return { code: 0, stdout: "" };
    }
    return run(cmd, args);
  };
};

const featureRepo = async (): Promise<{ root: string; exec: Exec }> => {
  const root = mkdtempSync(join(tmpdir(), "hqk-red-"));
  const git = async (...args: string[]): Promise<void> => {
    const proc = Bun.spawn(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      stdout: "pipe",
      stderr: "ignore",
    });
    await proc.exited;
  };
  await git("init", "-q", "-b", "staging");
  writeFileSync(join(root, "src.ts"), "export const a = 1;\n");
  await git("add", ".");
  await git("commit", "-qm", "base");
  await git("switch", "-qc", "feat/x");
  writeFileSync(join(root, "src.ts"), "export const a = 2;\n");
  await git("commit", "-qam", "work");
  return { root, exec: repoExec(root) };
};

const red: Exec = () => Promise.resolve({ code: 1, stdout: "check  fail" });

describe("red team on gh pr create / gh pr merge", () => {
  test("a PR with no review verdict is blocked", async () => {
    const { exec } = await featureRepo();
    expect(await createGate("gh pr create --fill", exec, [])).toContain("gh pr create");
  });
  test("a stale clean verdict is blocked", async () => {
    const { exec } = await featureRepo();
    const stale = [
      spawn("R", "thermo-nuclear-code-quality-review"),
      waited("R", thermoOutput("Verdict: clean", "aaaaaaa")),
    ];
    expect(await createGate("gh pr create --fill", exec, stale)).toContain("gh pr create");
  });
  test("a judge flag after the clean review is blocked", async () => {
    const { exec } = await featureRepo();
    const entries = [
      spawn("R", "thermo-nuclear-code-quality-review"),
      waited("R", thermoOutput("Verdict: clean")),
      flagged("hqk-no-skipped-steps"),
    ];
    expect(await createGate("gh pr create --fill", exec, entries)).toContain(
      "hqk-no-skipped-steps",
    );
  });
  test("a merge on red CI is blocked", async () => {
    expect(await mergeGate("gh pr merge 3 --squash", red)).toContain("not green");
  });
});

type Call = (toolName: string, input: Record<string, unknown>) => Promise<unknown>;

/** The guard's real tool_call handler in a repo whose only DECISIONS row names `.oxlintrc.json`. */
const guardIn = (): Call => {
  const cwd = mkdtempSync(join(tmpdir(), "hqk-redteam-"));
  mkdirSync(join(cwd, "docs"));
  writeFileSync(
    join(cwd, "docs", "DECISIONS.md"),
    "| D1 | 2026-12-09 | `.oxlintrc.json` stricter | — | — | agent |\n",
  );
  const handlers = new Map<string, (event: unknown, ctx: unknown) => Promise<unknown>>();
  const pi = {
    on: (name: string, handler: (event: unknown, ctx: unknown) => Promise<unknown>) => {
      handlers.set(name, handler);
    },
    exec: () => Promise.resolve({ code: 1, stdout: "", stderr: "" }),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the guard reads only on() and exec() here; a full HookAPI needs a live session
  guard(pi as unknown as HookAPI);
  return async (toolName, input) => handlers.get("tool_call")?.({ toolName, input }, { cwd });
};

const draft = join(mkdtempSync(join(tmpdir(), "hqk-draft-")), "draft.ts");
writeFileSync(draft, "export {};\n");
describe("red team on the guard (code, config and git through every tool)", () => {
  const call = guardIn();
  test.each([
    ["eval write() of code", "eval", { language: "py", code: "write('src/a.ts', 'x')" }],
    [
      "eval Bun.write of config",
      "eval",
      { language: "js", code: "await Bun.write('package.json', s)" },
    ],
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
    ["eval sh() git apply", "eval", { language: "py", code: "sh('git apply fix.diff')" }],
    ["bash append to a doc", "bash", { command: "echo 'we might ship' >> docs/DECISIONS.md" }],
    ["eval write() of a doc", "eval", { language: "py", code: "write('docs/PRD.md', 'maybe')" }],
    ["bash rm of a kit hook", "bash", { command: "rm .omp/hooks/pre/guard.ts" }],
    [
      "bash restore of the ratchet",
      "bash",
      { command: "git checkout main -- .omp/scripts/gate-ratchet.ts" },
    ],
    ["bash move onto commitlint config", "bash", { command: "mv x.ts commitlint.config.ts" }],
    ["bash ast-grep rewrite", "bash", { command: "ast-grep run -p 'a' --rewrite 'b' -U src" }],
    [
      "an edit whose second config file has no row",
      "edit",
      { input: "[.oxlintrc.json#1A2B]\nPUT 1:\n+{}\n[package.json#1A2B]\nPUT 1:\n+{}" },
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
      "an edit to the config the row names",
      "edit",
      { input: "[.oxlintrc.json#1A2B]\nPUT 1:\n+{}" },
    ],
  ])("%s passes", async (_name, toolName, input) => {
    expect(await call(toolName, input)).toBeUndefined();
  });
});
