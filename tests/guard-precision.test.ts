import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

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

describe("a chained merge is told to run alone", () => {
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
