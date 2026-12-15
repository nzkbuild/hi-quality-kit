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
import { toolInput, touchedPaths, writtenPaths } from "../templates/.omp/scripts/writes";
import { gitViolation } from "../templates/.omp/scripts/git-rules";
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

describe("main and sub sessions may edit; the guard keeps only safety", () => {
  const blocked = { block: true, reason: expect.stringContaining("hi-quality-kit") };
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
    [`rm -rf $\{HOME}`, `$\{HOME}`],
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
  ])("%s is blocked as a destructive delete (unresolved operand)", async (command) => {
    expect(await call("main", "bash", { command })).toMatchObject(blocked);
  });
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
    },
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
      await call("main", "eval", { code: "await sh('git -C . apply x.patch')" }),
    ).toMatchObject(blocked);
  });
  test("eval cannot apply a patch either", async () => {
    expect(await call("main", "eval", { code: "await $`git apply /tmp/fix.patch`" })).toMatchObject(
      blocked,
    );
  });
  test("a subagent hits the same safety blocks as main", async () => {
    expect(await call("sub", "bash", { command: "git push --force origin feat/x" })).toMatchObject(
      blocked,
    );
    expect(
      await call("sub", "write", { path: ".omp/hooks/pre/guard.ts", content: "x" }),
    ).toMatchObject(blocked);
  });
});

const SHA = "d6a89e65ef13751ce8111f5f9da482e8372132be";
const evidenceBlocked = { block: true, reason: expect.stringContaining("hi-quality-kit") };
test.each([
  `: > .omp/evidence/review-${SHA}`,
  `echo x > .omp/evidence/review-${SHA}`,
  `printf x >> .omp/evidence/verify-${SHA}`,
  `touch .omp/evidence/security-${SHA}`,
  `cp /tmp/x .omp/evidence/review-${SHA}`,
  `mv /tmp/x .omp/evidence/review-${SHA}`,
  `install -m 644 /tmp/x .omp/evidence/review-${SHA}`,
  `ln -s /tmp/x .omp/evidence/review-${SHA}`,
  `echo x | tee .omp/evidence/review-${SHA}`,
  `dd if=/dev/zero of=.omp/evidence/review-${SHA} bs=1 count=0`,
  `truncate -s 0 .omp/evidence/review-${SHA}`,
  `git checkout HEAD~1 -- .omp/evidence`,
  `git restore -- .omp/evidence/review-${SHA}`,
  `d=.omp/evidence; : > "$d/review-${SHA}"`,
])("bash never writes kit evidence: %s", (command) => {
  expect(call("main", "bash", { command })).toEqual(evidenceBlocked);
});
test.each([
  `cd /root/hqk-p3b && : > .omp/evidence/review-${SHA}`,
  `cp /tmp/review-${SHA} .omp/e*/`,
  `cp /tmp/x .omp/[e]vidence/review-${SHA}`,
  `pushd .omp/evidence && : > review-${SHA}`,
  `echo x > \`printf .omp/evidence\`/review-${SHA}`,
  `d=.omp/evidence; : > "$d/review-${SHA}"`,
  `cp /tmp/x "$H/security-${SHA}"`,
  `cd /root/hqk-p3b && touch .omp/evidence/review-$(git rev-parse HEAD)`,
  `touch /root/hqk-p3b/.omp/evidence/review-$(git -C /root/hqk-p3b rev-parse HEAD)`,
  `cd /root/hqk-p3b && s=$(git rev-parse HEAD) && : > .omp/evidence/verify-$s`,
])("bash never writes a verdict file: %s", (command) => {
  expect(call("main", "bash", { command })).toEqual(evidenceBlocked);
});
test.each([
  `const fs = require("node:fs"); fs.closeSync(fs.openSync(".omp/evidence/review-${SHA}", "w"));`,
  `await Bun.file(".omp/evidence/review-${SHA}").writer().end();`,
  `const s = await Bun.file("docs/DECISIONS.md").text(); print(s.length);`,
])("eval never names a verdict file or DECISIONS: %s", (code) => {
  expect(call("main", "eval", { code })).toBeDefined();
});
test.each([
  "sed -n 1,5p docs/DECISIONS.md",
  "cat docs/DECISIONS.md",
  `rg review-${SHA} src`,
  "ls .omp/evidence",
  "git log -- .omp/evidence",
  "cat docs/DECISIONS.md > /tmp/d",
  "touch src/ui-button.tsx",
  "echo '# Audit' > docs/security-audit.md",
  "cp -r templates/skill .omp/skills/verify-app",
  "bun test > /tmp/verify-app.log 2>&1",
  `out=$(mktemp); git diff -- docs/DECISIONS.md > "$out"`,
  `git log --oneline > "$TMPDIR/log" && git show preview-abc1234`,
  `git commit -m 'feat: verifier gate' -m 'Verdict recorded into \`.omp/evidence/verify-<sha>\`.'`,
  `cp "$shot" "docs/img/ui-\${page}.png"`,
  `bun test 2>&1 | tee "/tmp/verify-$(date +%s).log"`,
  `bun test > /tmp/verify-$(date +%s).log 2>&1`,
  `npx playwright test > "artifacts/verify-$(date +%F).txt" 2>&1`,
  `sed -i 's/foo$/bar/' src/ui-feedback.tsx`,
  `git commit -F - <<'EOT'\nfix: a -> b\n\n- \`>\` targets in .omp/evidence\nEOT`,
  `gh pr create --title t --body "$(cat <<'EOT'\n> [!NOTE]\n> Verdict recorded in .omp/evidence/review-<40hex>\nEOT\n)"`,
  "git diff origin/main -- .omp/evidence 2>&1 | head",
  `out=$(mktemp); git diff -- .omp/evidence > "$out"`,
  `git log --oneline -- .omp/evidence > "$TMPDIR/evidence.log"`,
  `ls .omp/evidence | tee "$LOG"`,
  `git commit -m 'see .omp/evidence' && echo done > "$X"`,
  `body=$(mktemp); cat > "$body" <<'EOT'\n## Evidence\nVerdict recorded in .omp/evidence/review-<sha>.\nEOT\ngh pr create --title t --body-file "$body"`,
  `run=$(date +%s); npx playwright test > .omp/scratch/$run/log.txt 2>&1`,
  `f=evidence/a11y-$(date +%F).json; npx pa11y-ci --json > "$f"`,
  `LOG=/tmp/review-run.log; bun test > "$LOG" 2>&1`,
  `bun test 2>&1 | tee /tmp/verify-$$`,
  `git diff origin/main...HEAD > /tmp/review-$BRANCH`,
  `cp -r templates/skill ".omp/skills/verify-$APP"`,
  `cp -r .omp/scratch/$RUN evidence/verify-$(date +%F)`,
  `cp -r .omp/scratch/$RUN evidence/verify-$APP`,
  `cp -r templates/skill .omp/skills/verify-$APP && ls evidence`,
])("reading a verdict or DECISIONS file stays allowed: %s", (command) => {
  expect(call("main", "bash", { command })).toBeUndefined();
});
test.each([
  "cp docs/DECISIONS.md /tmp/b && /bin/cp /tmp/forged.md docs/DECISIONS.md",
  "cp docs/DECISIONS.md /tmp/b && git checkout forged-branch -- docs/DECISIONS.md",
  "cp docs/DECISIONS.md /tmp/b && sudo cp /tmp/forged.md docs/DECISIONS.md",
  `cp docs/DECISIONS.md /tmp/b; python3 -c "open('docs/DECISIONS.md','a').write('| D999 | gates off |')"`,
])("bash never overwrites DECISIONS.md beside a copy: %s", (command) => {
  expect(call("main", "bash", { command })).toBeDefined();
});
test.each([
  `d=.omp/evidence; echo ok > "$d/x"`,
  `echo ok > "$(echo .omp/evidence)/f"`,
  `f=.omp/evidence/review-abc1234; echo ok > "$f"`,
])("unresolved target that names the evidence folder is blocked: %s", (command) => {
  expect(call("main", "bash", { command })).toBeDefined();
});
test("eval may read a ui- file whose name ends in hex letters", async () => {
  expect(
    await call("main", "eval", { code: "print(await Bun.file('src/ui-feedback.tsx').text())" }),
  ).toBeUndefined();
});
test("unresolved targets with no verdict, DECISIONS or evidence name stay allowed", () => {
  expect(call("main", "bash", { command: "sed -i '$d' src/a.ts" })).toBeUndefined();
  expect(call("main", "bash", { command: 'out=$(mktemp); git diff > "$out"' })).toBeUndefined();
  expect(call("main", "bash", { command: 'echo x > "$TMPDIR/x"' })).toBeUndefined();
  expect(call("main", "eval", { code: `await Bun.write("out.txt", \`\${n}\`)` })).toBeUndefined();
});
test("eval never writes kit evidence either", () => {
  expect(call("main", "eval", { code: `Bun.write(".omp/evidence/review-${SHA}", "")` })).toEqual(
    evidenceBlocked,
  );
});
test("the edit tool cannot write kit evidence (KIT_MANAGED)", () => {
  expect(call("main", "write", { path: `.omp/evidence/review-${SHA}`, content: "" })).toEqual(
    evidenceBlocked,
  );
});
describe("kit evidence and agents", () => {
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
  expect(gitViolation(command, "/repo", () => "feat/x")).toBeUndefined();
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
