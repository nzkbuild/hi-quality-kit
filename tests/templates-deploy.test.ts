import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

const Workflow = z.object({
  jobs: z.record(
    z.string(),
    z.object({
      needs: z.string().optional(),
      permissions: z.record(z.string(), z.string()).optional(),
      if: z.string().optional(),
      environment: z.string().optional(),
      steps: z.array(
        z.object({
          id: z.string().optional(),
          uses: z.string().optional(),
          name: z.string().optional(),
          run: z.string().optional(),
          if: z.string().optional(),
          env: z.record(z.string(), z.string()).optional(),
        })
      ),
    })
  ),
});

const file = nodePath.join(
  import.meta.dir,
  "..",
  "templates/.github/workflows/check.yml"
);
const workflow = Workflow.parse(Bun.YAML.parse(readFileSync(file, "utf-8")));

test("the deploy job runs after release, only on a push to main", () => {
  const { deploy } = workflow.jobs;
  expect(deploy?.needs).toBe("release");
  expect(deploy?.if).toContain("refs/heads/main");
});

test("the rollback step runs only at L3 after a failed step", () => {
  const rollback = workflow.jobs["deploy"]?.steps.find(
    (step) => step.run === "bun run rollback"
  );
  expect(rollback?.if).toBe(
    "failure() && steps.live.outcome == 'failure' && vars.AUTONOMY_LEVEL == 'L3'"
  );
});

test("the deploy job waits on the production environment and runs the TRD §5e deploy", () => {
  const { deploy } = workflow.jobs;
  expect(deploy?.environment).toBe("production");
  expect(deploy?.steps.some((step) => step.run === "bun run deploy")).toBe(
    true
  );
});

test("the deploy job reads Actions so the approval gate can see the production reviewers", () => {
  expect(workflow.jobs["deploy"]?.permissions).toEqual({
    contents: "read",
    actions: "read",
  });
});

// Runs the workflow's own preflight script in a directory holding the given package.json.
const runPreflight = (
  packageJson: object | undefined,
  token: string
): { exitCode: number; output: string } => {
  const preflight = workflow.jobs["deploy"]?.steps.find((step) =>
    (step.name ?? "").startsWith("preflight")
  );
  const dir = mkdtempSync(nodePath.join(tmpdir(), "preflight-"));
  if (packageJson !== undefined) {
    writeFileSync(
      nodePath.join(dir, "package.json"),
      JSON.stringify(packageJson)
    );
  }
  try {
    const result = Bun.spawnSync(["bash", "-c", preflight?.run ?? ""], {
      cwd: dir,
      env: { DEPLOY_TOKEN: token, PATH: "/usr/bin:/bin" },
    });
    return { exitCode: result.exitCode, output: result.stdout.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const complete = {
  scripts: { deploy: "x", "verify:live": "x", rollback: "x" },
};

test("the preflight passes with both scripts and a DEPLOY_TOKEN", () => {
  expect(runPreflight(complete, "token").exitCode).toBe(0);
});

test("the preflight refuses to deploy without a rollback script, before any deploy", () => {
  const result = runPreflight(
    { scripts: { deploy: "x", "verify:live": "x" } },
    "token"
  );
  expect(result.exitCode).not.toBe(0);
  expect(result.output).toContain("TRD §5e");
});

test("the preflight refuses to deploy without verify:live", () => {
  const result = runPreflight(
    { scripts: { deploy: "x", rollback: "x" } },
    "token"
  );
  expect(result.exitCode).not.toBe(0);
});

test("the preflight refuses to deploy with an empty DEPLOY_TOKEN", () => {
  const result = runPreflight(complete, "");
  expect(result.exitCode).not.toBe(0);
  expect(result.output).toContain("DEPLOY_TOKEN");
});

const artifact = (repo: number, head: number, expired: boolean) => ({
  expired,
  workflow_run: { repository_id: repo, head_repository_id: head },
});

test("the tree check counts only live artifacts from this repo's own runs", () => {
  const step = workflow.jobs["check"]?.steps.find((s) => s.id === "tested");
  const filter =
    /--jq '(?<filter>[^']+)'/u.exec(step?.run ?? "")?.groups?.["filter"] ?? "";
  const sample = JSON.stringify({
    artifacts: [
      artifact(1, 1, false),
      artifact(1, 2, false),
      artifact(1, 1, true),
    ],
  });
  const result = Bun.spawnSync(["jq", filter], { stdin: Buffer.from(sample) });
  expect(result.stdout.toString().trim()).toBe("1");
});

// Runs the check job's "same tree already passed" script in a fresh repo, with a stub `gh` that reports
// how many live, non-fork check-pass artifacts exist for the tree.
const runTested = (found: number): string => {
  const step = workflow.jobs["check"]?.steps.find((s) => s.id === "tested");
  const dir = mkdtempSync(nodePath.join(tmpdir(), "tested-"));
  const out = nodePath.join(dir, "out.txt");
  const bin = nodePath.join(dir, "bin");
  try {
    Bun.spawnSync(["git", "init", "-q", dir]);
    Bun.spawnSync(
      [
        "git",
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "x",
      ],
      { cwd: dir }
    );
    Bun.spawnSync(["mkdir", "-p", bin]);
    writeFileSync(nodePath.join(bin, "gh"), `#!/bin/sh\necho ${found}\n`, {
      mode: 0o755,
    });
    Bun.spawnSync(["bash", "-c", step?.run ?? "exit 9"], {
      cwd: dir,
      env: {
        GITHUB_OUTPUT: out,
        GITHUB_REPOSITORY: "o/r",
        PATH: `${bin}:/usr/bin:/bin`,
      },
    });
    return Bun.file(out).size > 0 ? readFileSync(out, "utf-8") : "";
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("a push whose tree already passed check skips the repeat run; any other tree runs it", () => {
  expect(runTested(1)).toBe("skip=true\n");
  expect(runTested(0)).toBe("");
});

test("after the tree check, every check step is skipped on a passed tree, and a pass records its tree", () => {
  const steps = workflow.jobs["check"]?.steps ?? [];
  const after = steps.slice(steps.findIndex((s) => s.id === "tested") + 1);
  expect(after.length).toBeGreaterThan(5);
  for (const step of after) {
    expect(step.if, step.name ?? step.run ?? step.uses).toBe(
      "steps.tested.outputs.skip != 'true'"
    );
  }
  expect(steps.at(-1)?.uses).toStartWith("actions/upload-artifact@");
});

test("the deploy and rollback steps get the DEPLOY_TOKEN secret, and nothing else", () => {
  const steps = workflow.jobs["deploy"]?.steps ?? [];
  for (const run of ["bun run deploy", "bun run rollback"]) {
    const step = steps.find((candidate) => candidate.run === run);
    expect(step?.env).toEqual({ DEPLOY_TOKEN: `\${{ secrets.DEPLOY_TOKEN }}` });
  }
});
