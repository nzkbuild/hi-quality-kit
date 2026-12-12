import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import guard, {
  addedText,
  commentViolation,
  decisionCovers,
  forgesOwnerRow,
  guardedConfig,
  hedgeViolation,
  kitManaged,
  gitViolation,
  suppressionViolation,
  unsolicitedMarkdown,
} from "../templates/.omp/hooks/pre/guard";
import {
  bashPaths,
  repoPath,
  toolInput,
  touchedPaths,
  unseenWrite,
  writtenPaths,
} from "../templates/.omp/scripts/writes";

describe("end-of-run check (agent_end)", () => {
  type Handler = (event: Record<string, unknown>, ctx: unknown) => unknown;
  const run = async (checkResult?: Record<string, unknown>): Promise<number> => {
    const cwd = mkdtempSync(join(tmpdir(), "hqk-stop-"));
    writeFileSync(join(cwd, "package.json"), '{ "scripts": { "check": "true" } }\n');
    const handlers = new Map<string, Handler>();
    let checks = 0;
    const pi = {
      on: (name: string, handler: Handler) => handlers.set(name, handler),
      exec: (cmd: string, args: string[]) => {
        checks += cmd === "bun" && args.join(" ") === "run check" ? 1 : 0;
        return Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false });
      },
      sendMessage: () => true,
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the guard reads only on(), exec() and sendMessage(); a full HookAPI needs a live session
    guard(pi as unknown as Parameters<typeof guard>[0]);
    const ctx = { cwd, ui: { notify: () => true } };
    await handlers.get("tool_call")?.(
      { toolName: "write", input: { path: "src/a.ts", content: "x" } },
      ctx,
    );
    if (checkResult !== undefined) {
      await handlers.get("tool_result")?.(
        { toolName: "bash", input: { command: "bun run check && bun test" }, ...checkResult },
        ctx,
      );
    }
    await handlers.get("agent_end")?.({}, ctx);
    return checks;
  };
  test("a write with no check of its own gets the end-of-run check", async () => {
    expect(await run()).toBe(1);
  });
  test("the agent's own green check after its last write skips it", async () => {
    expect(await run({ isError: false, details: { wallTimeMs: 5 } })).toBe(0);
  });
  test("after a failed end-of-run check, only a changed tree runs it again", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "hqk-stop-tree-"));
    writeFileSync(join(cwd, "package.json"), '{ "scripts": { "check": "false" } }\n');
    const handlers = new Map<string, Handler>();
    let checks = 0;
    let hash = "aaa\n";
    const answers = (args: string[]): string =>
      ({ "ls-files": "src/new.ts\n", "hash-object": hash })[args[0] ?? ""] ?? "";
    const pi = {
      on: (name: string, handler: Handler) => handlers.set(name, handler),
      exec: (cmd: string, args: string[]) => {
        const check = cmd === "bun";
        checks += check ? 1 : 0;
        const stdout = answers(args);
        return Promise.resolve({ code: check ? 1 : 0, stdout, stderr: "", killed: false });
      },
      sendMessage: () => true,
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the guard reads only on(), exec() and sendMessage(); a full HookAPI needs a live session
    guard(pi as unknown as Parameters<typeof guard>[0]);
    const ctx = { cwd, ui: { notify: () => true } };
    await handlers.get("tool_call")?.(
      { toolName: "write", input: { path: "src/a.ts", content: "x" } },
      ctx,
    );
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

const newMarkdown = (command: string, cwd: string): string | undefined =>
  writtenPaths(command, cwd).find((file) => unsolicitedMarkdown(file, cwd));
const writes = (command: string): boolean => writtenPaths(command, "/repo").length > 0;

describe("unsolicited Markdown", () => {
  const cwd = mkdtempSync(join(tmpdir(), "hqk-md-"));
  mkdirSync(join(cwd, "docs"));
  writeFileSync(join(cwd, "docs", "NOTES.md"), "old\n");

  test.each(["PLAN.md", "docs/SUMMARY.md", "src/modules/a/README.md", "CHANGELOG.md"])(
    "blocks new %s",
    (file) => {
      expect(unsolicitedMarkdown(file, cwd)).toBe(true);
    },
  );
  test.each([
    "docs/PRD.md",
    "README.md",
    "packages/ui/README.md",
    ".changeset/brave-cats.md",
    ".omp/skills/verify-app/SKILL.md",
    "docs/NOTES.md",
    "evidence/persona-usability.md",
    "evidence/phase-1/visual-judge.md",
  ])("allows %s (named, or already there)", (file) => {
    expect(unsolicitedMarkdown(file, cwd)).toBe(false);
  });
  test("bash writes are caught; internal URLs and paths outside the repo are not the repo", () => {
    expect(newMarkdown("cat > notes.md <<EOF", cwd)).toBe("notes.md");
    expect(newMarkdown("echo x | tee docs/WHY.md", cwd)).toBe("docs/WHY.md");
    expect(newMarkdown("grep x docs/NOTES.md > out.txt", cwd)).toBeUndefined();
    expect(newMarkdown("find . -name SKILL.md > /tmp/skills.txt", cwd)).toBeUndefined();
    expect(repoPath("local://plan.md", cwd)).toBeUndefined();
    expect(repoPath("/tmp/elsewhere/plan.md", cwd)).toBeUndefined();
  });
});

describe("unsolicited Markdown in an OMP plugin source repo", () => {
  const cwd = mkdtempSync(join(tmpdir(), "hqk-plugin-md-"));
  mkdirSync(join(cwd, ".omp-plugin"));
  writeFileSync(join(cwd, ".omp-plugin", "plugin.json"), "{}\n");

  test.each([
    "skills/new-skill/SKILL.md",
    "agents/new-agent.md",
    "rules/hqk-new.md",
    "templates/.agents/rules/hqk-new.md",
    "templates/docs/NEW.md",
  ])("allows the plugin content %s", (file) => {
    expect(unsolicitedMarkdown(file, cwd)).toBe(false);
  });
  test.each(["PLAN.md", "docs/SUMMARY.md", "scripts/NOTES.md", "templates/NOTES.md"])(
    "still blocks %s",
    (file) => {
      expect(unsolicitedMarkdown(file, cwd)).toBe(true);
    },
  );
  test("a repo that is not a plugin source gets no plugin allowance", () => {
    const project = mkdtempSync(join(tmpdir(), "hqk-project-md-"));
    expect(unsolicitedMarkdown("skills/new-skill/SKILL.md", project)).toBe(true);
  });
});

describe("project rules (.agents/rules)", () => {
  test("edits are kit-managed gate config", () => {
    expect(guardedConfig(".agents/rules/hqk-no-gaming-checks.md")).toBe(true);
    expect(kitManaged(".agents/rules/hqk-no-gaming-checks.md")).toBe(true);
    expect(kitManaged(".agents/rules/whatever.md")).toBe(true);
    expect(kitManaged("src/a.ts")).toBe(false);
  });
  test("review evidence and project agents are kit-managed: an agent cannot forge a verdict", () => {
    expect(kitManaged(".omp/evidence/review-3dfcc0c.json")).toBe(true);
    expect(kitManaged(".omp/agents/verify-driver.md")).toBe(true);
    expect(writtenPaths("touch .omp/evidence/review-3dfcc0c", "/repo")).toContain(
      ".omp/evidence/review-3dfcc0c",
    );
    expect(writtenPaths("mkdir -p .omp/evidence", "/repo")).toContain(".omp/evidence");
  });
});

describe("hedgeViolation", () => {
  test.each([
    "+You should run the tests first.",
    "Consider adding a cache.",
    "Usually the API returns 200.",
    "Try to keep it short.",
    "Add retries if possible.",
  ])("refuses %s", (line) => {
    expect(hedgeViolation(line)).toBeDefined();
  });
  test.each([
    "Run the tests first.",
    "### Should (after MVP)",
    'Ask "How might we help?" in the interview.',
    "Ban `should` in rules.",
    "Could not render: mark the audit code-only.",
    "The job could not connect to the database.",
  ])("allows %s", (line) => {
    expect(hedgeViolation(line)).toBeUndefined();
  });
  test("lines already in a brownfield file pass", () => {
    const existing = "You should back up nightly.\n";
    expect(
      hedgeViolation("+You should back up nightly.\n+Restore weekly.", existing),
    ).toBeUndefined();
    expect(hedgeViolation("+You should restore weekly.", existing)).toBe(
      "You should restore weekly.",
    );
  });
});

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

describe("commentViolation (no-comments keep list)", () => {
  test.each([
    "// added helper for the bug",
    "+// increment i by one",
    "i += 1; // make test pass",
    "/* const old = compute(); */",
    "{/* old header */}",
    "// TODO: handle errors",
    "// shortcut here",
  ])("refuses %s", (line) => {
    expect(commentViolation(line, false)).toBe(line.replace(/^\+/u, ""));
  });

  test.each([
    "/** Parses `30m` into milliseconds. */",
    "/// Rust-style doc line",
    "// SPDX-License-Identifier: MIT",
    "// Safari drops the event: https://bugs.webkit.org/show_bug.cgi?id=1",
    "// oxlint-disable-next-line no-console -- CLI prints its report",
    "// prettier-ignore",
    "// shortcut: one page of results, paginate past 1000 rows",
    "return rows; // shortcut: no retry, add one when the API rate-limits",
    'const url = "https://example.com/a";',
    "#count = 0;",
    "const glob = 'src/**';",
    'const note = "see // docs";',
    "const t = `a /* b */ c`;",
  ])("allows %s", (line) => {
    expect(commentViolation(line, false)).toBeUndefined();
  });

  test("python uses #, keeps shebangs", () => {
    expect(commentViolation("x = 1  # bump x", true)).toBe("x = 1  # bump x");
    expect(commentViolation("#!/usr/bin/env python3", true)).toBeUndefined();
    expect(commentViolation('color = "#fff"', true)).toBeUndefined();
    expect(commentViolation('print("Item #1")', true)).toBeUndefined();
    expect(commentViolation('print("x")  # log it', true)).toBe('print("x")  # log it');
  });

  test("comments already in the file pass, so re-emitted lines do not block", () => {
    const existing = "  // legacy note\nconst a = 1;";
    expect(commentViolation("+// legacy note\n+const a = 2;", false, existing)).toBeUndefined();
    expect(commentViolation("+// legacy note\n+// new note", false, existing)).toBe("// new note");
  });
});

describe("guardedConfig (owner approves gate config edits)", () => {
  test.each([
    ".oxlintrc.json",
    ".oxfmtrc.json",
    "package.json",
    "apps/web/package.json",
    ".gitleaks.toml",
    ".omp/hooks/pre/guard.ts",
    ".omp/config.yml",
    ".github/workflows/check.yml",
    "tsconfig.base.json",
  ])("guards %s", (file) => {
    expect(guardedConfig(file)).toBe(true);
  });
  test.each([
    "src/a.ts",
    "docs/LINT.md",
    "src/omp/x.ts",
    "package.json.bak",
    ".omp/skills/verify-app/SKILL.md",
  ])("skips %s", (file) => {
    expect(guardedConfig(file)).toBe(false);
  });
});

describe("written config paths (bash cannot dodge the config guard)", () => {
  test.each([
    ["sed -i 's/error/off/' .oxlintrc.json", ".oxlintrc.json"],
    ["perl -pi -e 's/x/y/' .oxfmtrc.json", ".oxfmtrc.json"],
    ["jq '.scripts.check=\"true\"' package.json > p && mv p package.json", "package.json"],
    ["echo '{}' >.oxlintrc.json", ".oxlintrc.json"],
    ["cat <<'X' > .omp/hooks/pre/guard.ts", ".omp/hooks/pre/guard.ts"],
    ["rm -rf .omp", ".omp"],
    ["npm pkg set scripts.check=true", "package.json"],
    ["bun pm pkg set scripts.check=true", "package.json"],
    ["git checkout -- .github/workflows/check.yml", ".github/workflows/check.yml"],
    ["bun -e 'await Bun.write(\"package.json\", s)'", "package.json"],
    ["cd .github && echo x > workflows/check.yml", ".github/workflows/check.yml"],
  ])("%s → %s", (command, want) => {
    expect(writes(command)).toBe(true);
    expect(writtenPaths(command, "/repo").find((file) => guardedConfig(file))).toBe(want);
  });
  test.each([
    "cat templates/.agents/rules/*.md | wc -c",
    "sed 's/<[^>]*>//g' .oxlintrc.json > /tmp/rules.txt",
    "jq .rules .oxlintrc.json > /tmp/rules.json",
  ])("%s writes no config (reads it, writes elsewhere)", (command) => {
    expect(writtenPaths(command, "/repo").filter((file) => guardedConfig(file))).toEqual([]);
  });
  test.each([
    "cat package.json",
    "jq .scripts package.json",
    "bun run check 2>&1 | tail -5",
    "grep -n rules .oxlintrc.json",
    "bun -e 'const f = (x) => x' package.json",
  ])("allows %s (reads, never writes)", (command) => {
    expect(writes(command)).toBe(false);
  });
  test("npm pkg set still counts as a write", () => {
    expect(writes("npm pkg set scripts.check=true")).toBe(true);
  });
});

describe("unseenWrite (code and Markdown text only through the edit tools)", () => {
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
    ["echo 'x' >> docs/PRD.md", { path: "docs/PRD.md" }],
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
    const out = mkdtempSync(join(tmpdir(), "hqk-copy-"));
    writeFileSync(join(out, "a.ts"), "export {};\n");
    writeFileSync(join(out, "logo.png"), "png");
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
      `cp ${out}/logo.png src/notes.md`,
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
  test.each([
    "jq . a.json > $HOME/.omp/agent/mcp.json",
    `jq . a.json > "${["$", "{HOME}"].join("")}/.omp/agent/mcp.json"`,
    "touch ~/.omp/agent/mcp.json",
  ])("%s writes no repo config", (command) => {
    expect(writtenPaths(command, "/repo").filter((file) => guardedConfig(file))).toEqual([]);
  });
  test("an edit of ~/.omp/agent/mcp.json is outside the repo; $HOME in an edit path is a literal folder", () => {
    expect(touchedPaths(toolInput({ path: "~/.omp/agent/mcp.json" }), "/repo")).toEqual([]);
    expect(touchedPaths(toolInput({ path: "$HOME/NOTES.md" }), "/repo")).toEqual([
      "$HOME/NOTES.md",
    ]);
  });
});

describe("gitViolation: option prefixes, refspecs, hook bypasses, branch", () => {
  test.each([
    "git -C . push origin main",
    "git -C ../app push -f origin feat/x",
    "git --git-dir=.git push origin HEAD:refs/heads/main",
    "git push origin +staging",
    "git push origin +HEAD:feat/x",
    "git commit -n -m x",
    "git merge --no-verify feat/x",
    "LEFTHOOK=0 git commit -m x",
    "git -c core.hooksPath=/dev/null commit -m x",
    "git -C sub rebase -i HEAD~2",
  ])("blocks %s", (command) => {
    expect(gitViolation(command)).toBeDefined();
  });

  test("blocks any push while on main or staging, and pushes naming them", () => {
    expect(gitViolation("git push", "main")).toBeDefined();
    expect(gitViolation("git push", "staging")).toBeDefined();
    expect(gitViolation("git push origin staging")).toBeDefined();
    expect(gitViolation("git push origin HEAD:refs/heads/staging")).toBeDefined();
    expect(gitViolation("git push -u origin feat/x", "feat/x")).toBeUndefined();
  });

  test.each(["git -C . status", "git push -u origin feat/a+b", "git log --oneline -n 5"])(
    "allows %s",
    (command) => {
      expect(gitViolation(command, "feat/x")).toBeUndefined();
    },
  );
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

describe("decisionCovers (gate config needs a new DECISIONS row naming the file)", () => {
  const head = "| # | Date | Decision |\n|---|---|---|\n| D1 | 2026-12-01 | use oxlint |";
  test("a new row naming the file covers it", () => {
    const now = `${head}\n| D2 | 2026-12-06 | enable eslint/no-console in .oxlintrc.json |`;
    expect(decisionCovers(now, head, ".oxlintrc.json")).toBe(true);
    expect(decisionCovers(now, head, "./.oxlintrc.json")).toBe(true);
  });
  test("an old row, another file, or prose does not", () => {
    expect(decisionCovers(head, head, "use oxlint")).toBe(false);
    const other = `${head}\n| D2 | 2026-12-06 | tighten knip.json |`;
    expect(decisionCovers(other, head, ".oxlintrc.json")).toBe(false);
    expect(decisionCovers(`${head}\nnote: .oxlintrc.json`, head, ".oxlintrc.json")).toBe(false);
  });
  test("a nested path matches its row by base name", () => {
    const now = `${head}\n| D2 | 2026-12-06 | apps/web tsconfig.json: strict on |`;
    expect(decisionCovers(now, head, "apps/web/tsconfig.json")).toBe(true);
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

test("forgesOwnerRow catches an owner row appended through bash", () => {
  expect(
    forgesOwnerRow(
      ["DECISIONS.md"],
      'echo "| D9 | 2026-12-06 | x | - | y | owner |" >> docs/DECISIONS.md',
    ),
  ).toBe(true);
});
