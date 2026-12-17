import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

// Runs the check job's "what this run must check" script as a push of one commit on top of a first one,
// with a stub `gh` that reports how many live, non-fork check-pass artifacts exist for the code key.
const runTested = (
  found: number,
  files: Record<string, string>
): Map<string, string> => {
  const step = workflow.jobs["check"]?.steps.find((s) => s.id === "tested");
  const dir = mkdtempSync(nodePath.join(tmpdir(), "tested-"));
  const out = nodePath.join(dir, "out.txt");
  const bin = nodePath.join(dir, "bin");
  const git = (...args: string[]) =>
    Bun.spawnSync(
      ["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd: dir }
    );
  try {
    git("init", "-q");
    writeFileSync(nodePath.join(dir, "app.ts"), "export const a = 1;\n");
    git("add", "app.ts");
    git("commit", "-qm", "first");
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(nodePath.dirname(nodePath.join(dir, name)), {
        recursive: true,
      });
      writeFileSync(nodePath.join(dir, name), body);
    }
    git("add", "-A");
    git("commit", "-qm", "second");
    mkdirSync(bin, { recursive: true });
    writeFileSync(nodePath.join(bin, "gh"), `#!/bin/sh\necho ${found}\n`, {
      mode: 0o755,
    });
    Bun.spawnSync(["bash", "-c", step?.run ?? "exit 9"], {
      cwd: dir,
      env: {
        GITHUB_OUTPUT: out,
        GITHUB_REPOSITORY: "o/r",
        BASE_REF: "",
        PATH: `${bin}:/usr/bin:/bin`,
      },
    });
    return new Map(
      readFileSync(out, "utf-8")
        .trim()
        .split("\n")
        .map((line): [string, string] => [
          line.slice(0, line.indexOf("=")),
          line.slice(line.indexOf("=") + 1),
        ])
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("code that already passed check skips the run; docs-only changes run lint and docs; code runs it all", () => {
  expect(runTested(1, { "app.ts": "export const a = 2;\n" }).get("mode")).toBe(
    "skip"
  );
  expect(
    runTested(0, { "docs/PRD.md": "# PRD\n", "README.md": "hi\n" }).get("mode")
  ).toBe("docs");
  expect(runTested(0, { ".omp/evidence/review-abc": "" }).get("mode")).toBe(
    "docs"
  );
  expect(runTested(0, { "app.ts": "export const a = 2;\n" }).get("mode")).toBe(
    "full"
  );
  expect(
    runTested(0, { "docs/PRD.md": "x\n", "src/x.ts": "x\n" }).get("mode")
  ).toBe("full");
});

test("a commit that only records a review verdict keeps the code key, so a passed run is not repeated", () => {
  const plain = runTested(0, { "app.ts": "export const a = 2;\n" }).get("key");
  const withVerdict = runTested(0, {
    "app.ts": "export const a = 2;\n",
    ".omp/evidence/review-abc": "",
  }).get("key");
  expect(withVerdict).toBe(plain);
  expect(
    runTested(0, { "app.ts": "export const a = 3;\n" }).get("key")
  ).not.toBe(plain);
});

test("lint and the docs check run unless skipped; build, tests, journeys and the pass record only in a full run", () => {
  const steps = workflow.jobs["check"]?.steps ?? [];
  const after = steps.slice(steps.findIndex((s) => s.id === "tested") + 1);
  const full = new Set(["bun run coverage", "bun run build"]);
  for (const step of after) {
    const heavy =
      full.has(step.run ?? "") ||
      (step.run ?? "").includes("journeys") ||
      (step.uses ?? "").startsWith("actions/upload-artifact@") ||
      step.name === "code that passed";
    expect(step.if, step.name ?? step.run ?? step.uses).toBe(
      heavy
        ? "steps.tested.outputs.mode == 'full'"
        : "steps.tested.outputs.mode != 'skip'"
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
