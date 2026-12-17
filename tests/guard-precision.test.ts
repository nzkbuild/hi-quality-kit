import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import guard from "../templates/.omp/hooks/pre/guard";
import skills, {
  createGate,
  mergeGate,
} from "../templates/.omp/hooks/pre/skills";
import { evidenceFile } from "../templates/.omp/scripts/gates";
import type { Exec } from "../templates/.omp/scripts/gates";
import { baseBranch } from "../templates/.omp/scripts/git-base";
import {
  cleanVerdicts,
  recordEvidence,
  verdictSha,
} from "../templates/.omp/scripts/reviews";
import { execIn, gitIn, gitRepo, tree } from "./helpers";

type Handler = (event: unknown, ctx: unknown) => unknown;

const hooks = (
  install: (pi: never) => void,
  exec: (
    cmd: string,
    args: string[],
    opts?: { cwd?: string }
  ) => Promise<unknown>
): Map<string, Handler> => {
  const handlers = new Map<string, Handler>();
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- a minimal fake of the host API
  install({
    on: (name: string, handler: Handler) => handlers.set(name, handler),
    exec,
    sendMessage: () => {},
  } as never);
  return handlers;
};

const idle = () =>
  Promise.resolve({ code: 0, stdout: "", stderr: "", killed: false });

const guardCall = (
  toolName: string,
  input: Record<string, unknown>,
  cwd = tree()
): unknown =>
  hooks(guard, idle).get("tool_call")?.(
    { toolName, input },
    { cwd, agent: { kind: "sub" } }
  );

// Outside the OS temp folder, where the delete rules allow anything.
const outside = mkdtempSync(nodePath.join(import.meta.dir, "outside-"));
afterAll(() => rmSync(outside, { recursive: true, force: true }));

const spy = (): { exec: Exec; calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    exec: (cmd, args) => {
      calls.push(`${cmd} ${args.join(" ")}`);
      return Promise.resolve({ code: 1, stdout: "not green", stderr: "" });
    },
  };
};

describe("gh pr merge and create are judged by what runs, not text that mentions them", () => {
  test.each([
    "cat > f.md <<'EOF'\nrun gh pr merge 3 --squash\nEOF",
    "cat > f.md <<'EOF'\ngh pr create --fill\nEOF",
    'echo "gh pr merge 3"',
    "git commit -m 'docs: explain gh pr merge 3 and gh pr create'",
  ])("%j starts no gate", async (command) => {
    const { exec, calls } = spy();
    expect(await mergeGate(command, exec)).toBeUndefined();
    expect(await createGate(command, exec)).toBeUndefined();
    expect(calls).toEqual([]);
  });
  test.each([
    "gh pr merge 3 --squash",
    "cd /tmp && gh pr merge 3",
    "bash -c 'gh pr merge 3'",
    "FOO=1 gh pr merge 3",
    "cat <<EOF > f\nx\nEOF\ngh pr merge 3",
  ])("%j still waits for green CI", async (command) => {
    const { exec, calls } = spy();
    expect(await mergeGate(command, exec)).toContain("not green");
    expect(calls.length).toBeGreaterThan(0);
  });
  test("a chained merge is told to run alone; a lone one is not", async () => {
    const { exec } = spy();
    expect(await mergeGate("git push && gh pr merge 3", exec)).toContain(
      "`gh pr merge` as its own call"
    );
    expect(await mergeGate("gh pr merge 3", exec)).not.toContain("own call");
    expect(await mergeGate("cd /tmp && gh pr merge 3", exec)).not.toContain(
      "own call"
    );
  });
});

describe("approve.ts is blocked only when run", () => {
  test.each([
    'git commit -m "docs: bun .omp/scripts/approve.ts is owner only"',
    "git commit -m 'fix approve.ts'",
    "cat > notes.md <<'EOF'\nbun .omp/scripts/approve.ts\nEOF",
  ])("bash %j passes", async (command) => {
    expect(await guardCall("bash", { command })).toBeUndefined();
  });
  test.each([
    "bun .omp/scripts/approve.ts",
    'sh -c "bun .omp/scripts/approve.ts"',
    "git commit -m x && bun .omp/scripts/approve.ts",
  ])("bash %j is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
  test("an eval cell that commits a message naming it passes", async () => {
    const code =
      'import subprocess\nsubprocess.run(["git", "commit", "-m", "docs: approve.ts is owner only"])\nsubprocess.run("git commit -m \'bun approve.ts\'", shell=True)';
    expect(await guardCall("eval", { code })).toBeUndefined();
  });
  test.each([
    'import subprocess\nsubprocess.run(["bun", ".omp/scripts/approve.ts"])',
    'import os\nos.system("bun .omp/scripts/approve.ts")',
    'import subprocess\nsubprocess.run(["sh", "-c", "bun approve.ts"])',
  ])("an eval cell that spawns it is blocked", async (code) => {
    expect(await guardCall("eval", { code })).toMatchObject({ block: true });
  });
});

describe("a recursive delete is judged in the repo it targets", () => {
  const other = nodePath.join(outside, "laman");
  beforeAll(() => {
    mkdirSync(nodePath.join(other, ".git"), { recursive: true });
    mkdirSync(nodePath.join(other, "evidence"), { recursive: true });
  });
  test.each([
    `rm -rf ${nodePath.join(other, "evidence")}`,
    `cd ${other} && rm -rf evidence`,
  ])("%s passes", async (command) => {
    expect(await guardCall("bash", { command })).toBeUndefined();
  });
  test.each([
    `rm -rf ${other}`,
    `rm -rf ${nodePath.join(other, ".git")}`,
    `cd ${other} && rm -rf .`,
    `cd ${other} && rm -rf *`,
    "rm -rf /usr/local/share",
    "rm -rf /etc",
  ])("%s is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
});

const BASE = "gh pr create --fill";
const feature = async (): Promise<{ root: string; run: Exec; sha: string }> => {
  const root = gitRepo({ "a.txt": "x\n" }, "staging");
  const git = gitIn(root);
  await git("switch", "-qc", "feat/x");
  writeFileSync(nodePath.join(root, "b.ts"), "export const b = 1;\n");
  await git("add", ".");
  await git("commit", "-qm", "b");
  return { root, run: execIn(root), sha: await git("rev-parse", "HEAD") };
};

describe("createGate says how to proceed", () => {
  test("verdicts recorded but untracked: commit .omp/evidence alone", async () => {
    const { root, run, sha } = await feature();
    mkdirSync(nodePath.join(root, ".omp", "evidence"), { recursive: true });
    writeFileSync(nodePath.join(root, evidenceFile("review", sha)), "");
    const held = await createGate(BASE, run);
    expect(held).toContain("Commit .omp/evidence/ in its own call");
    expect(held).toContain("`gh pr create` alone");
    expect(held).not.toContain("Spawn each named agent");
  });
  test("no verdict at all: spawn the reviewer", async () => {
    const { run } = await feature();
    const held = await createGate(BASE, run);
    expect(held).toContain("Spawn each named agent");
    expect(held).not.toContain("own call");
  });
  test("chained after other work: run gh pr create as its own call", async () => {
    const { run } = await feature();
    const held = await createGate(
      `git commit -qm x && git push && ${BASE}`,
      run
    );
    expect(held).toContain("`gh pr create` as its own call");
    expect(await createGate(`cd /tmp && ${BASE}`, run)).not.toContain(
      "as its own call"
    );
  });
});

const cloneOfMaster = async (): Promise<string> => {
  const origin = gitRepo({ "a.txt": "x\n" }, "master");
  const clone = tree();
  await gitIn(clone)("clone", "-q", origin, ".");
  await gitIn(clone)("switch", "-qc", "feat/y");
  writeFileSync(nodePath.join(clone, "b.ts"), "export const y = 1;\n");
  await gitIn(clone)("add", ".");
  await gitIn(clone)("commit", "-qm", "y");
  return clone;
};
describe("a repo whose default branch is neither staging nor main", () => {
  test("the PR base falls back to origin/HEAD", async () => {
    const clone = await cloneOfMaster();
    expect(await baseBranch(execIn(clone))).toBe("master");
    const held = await createGate(BASE, execIn(clone));
    expect(held).not.toContain("not found");
    expect(held).toContain("review: no clean");
  });
  test("staging still wins, and a repo with no origin keeps `staging`", async () => {
    const { run } = await feature();
    expect(await baseBranch(run)).toBe("staging");
    expect(await baseBranch(execIn(tree()))).toBe("staging");
  });
});

describe("a verdict for another repo is recorded in that repo", () => {
  const SHA = /[0-9a-f]{40}/u;
  test("verdictSha reads an optional Repo line before Reviewed", () => {
    const sha = "a".repeat(40);
    expect(
      verdictSha(`notes\nRepo: /srv/other\nReviewed: ${sha}\nVerdict: clean`)
    ).toEqual({ verdict: "clean", sha, repo: "/srv/other" });
    expect(verdictSha(`Reviewed: ${sha}\nVerdict: clean`)).toEqual({
      verdict: "clean",
      sha,
    });
    expect(
      verdictSha(`Repo: relative/path\nReviewed: ${sha}\nVerdict: clean`)
    ).toEqual({ verdict: "clean", sha });
  });
  test("evidence lands in the named repo, not the session folder", async () => {
    const session = gitRepo({ "s.txt": "s\n" });
    const other = gitRepo({ "o.txt": "o\n" });
    const sha = await gitIn(other)("rev-parse", "HEAD");
    expect(sha).toMatch(SHA);
    await recordEvidence(execIn(session), session, [
      {
        agent: "security-auditor",
        reviewed: sha,
        repo: nodePath.join(other, ""),
      },
    ]);
    expect(
      existsSync(nodePath.join(other, evidenceFile("security", sha)))
    ).toBe(true);
    expect(
      existsSync(nodePath.join(session, evidenceFile("security", sha)))
    ).toBe(false);
  });
  test("a sha that is not on the named repo's HEAD, or a repo path that is missing, records nothing", async () => {
    const session = gitRepo({ "s.txt": "s\n" });
    const other = gitRepo({ "o.txt": "o\n" });
    const sha = "b".repeat(40);
    await recordEvidence(execIn(session), session, [
      { agent: "security-auditor", reviewed: sha, repo: other },
      { agent: "interface-reviewer", reviewed: sha, repo: "/no/such/repo" },
    ]);
    for (const root of [session, other]) {
      expect(existsSync(nodePath.join(root, ".omp", "evidence"))).toBe(false);
    }
  });
  test("cleanVerdicts carries the Repo path", () => {
    expect(cleanVerdicts([])).toEqual([]);
  });
});

describe("a failed cd before gh pr create is a plain block, not an ENOENT", () => {
  test("the tool_call hook blocks with a kit message", async () => {
    const handlers = hooks(skills, (cmd, args, opts) => {
      const proc = Bun.spawn([cmd, ...args], {
        cwd: opts?.cwd ?? ".",
        stdout: "pipe",
        stderr: "ignore",
      });
      return new Response(proc.stdout)
        .text()
        .then((stdout) => ({ code: 0, stdout }));
    });
    const result = await handlers.get("tool_call")?.(
      {
        toolName: "bash",
        input: { command: "cd /no/such/folder && gh pr create --fill" },
      },
      { cwd: tree(), sessionManager: { getSessionId: () => "s" } }
    );
    expect(result).toMatchObject({
      block: true,
      reason: expect.stringContaining("/no/such/folder"),
    });
    expect(result).not.toMatchObject({
      reason: expect.stringContaining("ENOENT"),
    });
  });
});

describe("a quoted mention never hides a real run or a substitution", () => {
  const APPROVE = "bun .omp/scripts/approve.ts";
  test.each([
    `gh pr comment 5 --body "Merging now with 'gh pr merge 5 --squash'" && gh pr merge 5 --squash`,
    'echo "$(gh pr merge 5 --squash)"',
    "echo `gh pr merge 5 --squash`",
  ])("%s waits for green CI", async (command) => {
    const { exec } = spy();
    expect(await mergeGate(command, exec)).toContain("not green");
  });
  test('echo "$(gh pr create --fill)" is gated', async () => {
    const { run } = await feature();
    expect(await createGate('echo "$(gh pr create --fill)"', run)).toContain(
      "Spawn each named agent"
    );
  });
  test.each([
    `git commit -m "docs: the owner runs '${APPROVE}'" && ${APPROVE}`,
    `echo "$(${APPROVE})"`,
    `git commit -m "log: $(${APPROVE} --yes)"`,
    `python3 -c 'import os; os.system("${APPROVE}")'`,
    `find . -maxdepth 0 -exec sh -c '${APPROVE}' \\;`,
    `find . -maxdepth 0 -exec ${APPROVE} \\;`,
    `node -e 'require("child_process").execSync("${APPROVE}")'`,
  ])("bash %s is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
  test("a heredoc quoted inside a commit message stays data", async () => {
    const command = `git commit -m "$(cat <<'EOF'\ndocs: ${APPROVE}\nEOF\n)"`;
    expect(await guardCall("bash", { command })).toBeUndefined();
  });
  test.each([
    `import subprocess\nsubprocess.run("""\n${APPROVE}\n""", shell=True)`,
    `import subprocess\nsubprocess.run('''\n${APPROVE}\n''', shell=True)`,
  ])("an eval cell with a triple-quoted command is blocked", async (code) => {
    expect(await guardCall("eval", { code })).toMatchObject({ block: true });
  });
});

describe("another repo's root, .git and kit folders are fenced off", () => {
  const other = nodePath.join(outside, "laman");
  test.each([
    `find ${other} -delete`,
    `find ${nodePath.join(other, ".git")} -delete`,
    `find ${other} -exec rm -rf {} +`,
    `find ${other} -name .git -exec rm -rf {} +`,
    `rm -rf ${nodePath.join(other, ".omp")}`,
    `rm -rf ${nodePath.join(other, ".omp", "hooks")}`,
    "rm -rf /etc/nginx",
  ])("%s is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
  test("find inside another repo's own subfolder passes", async () => {
    const command = `find ${nodePath.join(other, "evidence")} -delete`;
    expect(await guardCall("bash", { command })).toBeUndefined();
  });
});

describe("the gate failure message names the folder only when it is the cause", () => {
  test("a non-filesystem failure gets the generic message", async () => {
    const handlers = hooks(skills, () => Promise.reject(new Error("boom")));
    const result = await handlers.get("tool_call")?.(
      { toolName: "bash", input: { command: "gh pr create --fill" } },
      { cwd: tree(), sessionManager: { getSessionId: () => "s" } }
    );
    expect(result).toMatchObject({
      block: true,
      reason: expect.stringContaining("cannot judge"),
    });
    expect(result).not.toMatchObject({
      reason: expect.stringContaining("does not exist"),
    });
  });
});

const wrap = (run: string): string[] => [
  `tmux new '${run}'`,
  `screen -dm sh -c '${run}'`,
  `trap '${run}' EXIT`,
  `ssh host '${run}'`,
  `nodemon --exec '${run}'`,
  `watchexec -- '${run}'`,
  `echo '${run}' | sh`,
  `echo '${run}' | bash`,
  `echo '${run}' | xargs -0 sh -c`,
  `source /dev/stdin <<< '${run}'`,
  `sh <<EOF\n${run}\nEOF`,
  `ksh -c '${run}'`,
  `fish -c '${run}'`,
  `busybox sh -c '${run}'`,
  `env -S '${run}'`,
  `builtin eval '${run}'`,
  `setsid sh -c '${run}'`,
  `stdbuf -oL sh -c '${run}'`,
  `exec -a x sh -c '${run}'`,
  `python3 -c"import os; os.system('${run}')"`,
  `awk 'BEGIN{system("${run}")}'`,
  `node -p 'require("child_process").execSync("${run}")'`,
  `node --eval='require("child_process").execSync("${run}")'`,
  `perl -E 'system("${run}")'`,
  `ruby -e 'system("${run}")'`,
];

describe("fail closed: a string any command is handed may run", () => {
  const APPROVE = "bun .omp/scripts/approve.ts";
  const MERGE = "gh pr merge 5 --squash";
  test.each(wrap(APPROVE))("bash %s is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
  test.each(wrap(MERGE))("%s waits for green CI", async (command) => {
    const { exec } = spy();
    expect(await mergeGate(command, exec)).toContain("not green");
  });
  test.each([
    `if true; then ${MERGE}; fi`,
    `{ ${MERGE}; }`,
    `! ${MERGE}`,
    `builtin ${MERGE}`,
    `setsid ${MERGE}`,
    `stdbuf -oL ${MERGE}`,
    `tmux new ${MERGE}`,
  ])("%s still reaches the merge gate", async (command) => {
    const { exec } = spy();
    expect(await mergeGate(command, exec)).toContain("not green");
  });
  test.each([
    `if true; then ${APPROVE}; fi`,
    `builtin ${APPROVE}`,
    `setsid ${APPROVE}`,
    `stdbuf -oL ${APPROVE}`,
    `exec -a x ${APPROVE}`,
  ])("bash %s is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
  test.each([
    `git commit -m "docs: ${APPROVE}, then ${MERGE}"`,
    `git commit -F msg.txt -m 'mentions ${MERGE}'`,
    `git tag -m "release: ${APPROVE}" v1`,
    `gh pr comment 5 --body "run ${MERGE} and ${APPROVE}"`,
    `gh issue create --title "${APPROVE}" --body "${MERGE}"`,
    `echo "${APPROVE} and ${MERGE}"`,
    `printf '%s\\n' '${APPROVE}'`,
    `cat > f.md <<'EOF'\n${APPROVE}\n${MERGE}\nEOF`,
  ])("%s starts no gate and is not blocked", async (command) => {
    const { exec, calls } = spy();
    expect(await mergeGate(command, exec)).toBeUndefined();
    expect(calls).toEqual([]);
    expect(await guardCall("bash", { command })).toBeUndefined();
  });
  test.each([
    `import os\nos.system("echo hi\\n${APPROVE}")`,
    `import subprocess\nsubprocess.run("true\\t&&\\n${APPROVE}", shell=True)`,
    `import subprocess\nsubprocess.run('${APPROVE}\\'', shell=True)`,
  ])("an eval cell with escapes in its string is blocked", async (code) => {
    expect(await guardCall("eval", { code })).toMatchObject({ block: true });
  });
  test("an eval cell whose string only mentions the file passes", async () => {
    const code = `import subprocess\nsubprocess.run(["git", "commit", "-m", "docs: ${APPROVE}"])`;
    expect(await guardCall("eval", { code })).toBeUndefined();
  });
});

describe("another repo: kit folders at any depth, globs and braces", () => {
  const other = nodePath.join(outside, "laman");
  test.each([
    `rm -rf ${nodePath.join(other, ".omp", "hooks", "pre")}`,
    `rm -rf ${nodePath.join(other, ".omp", "hooks", "pre", "guard.ts")}`,
    `rm -rf ${other}/{.git,src}`,
    `rm -rf ${other}/.g*`,
    `rm -rf ${other}/.[!.]*`,
    `rm -rf ${other}/ev*`,
  ])("%s is blocked", async (command) => {
    expect(await guardCall("bash", { command })).toMatchObject({ block: true });
  });
});
