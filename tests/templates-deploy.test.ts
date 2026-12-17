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
  workflow_run: {
    repository_id: repo,
    head_repository_id: head,
    head_sha: `sha-${repo}-${head}-${expired}`,
  },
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
  const result = Bun.spawnSync(["jq", "-r", filter], {
    stdin: Buffer.from(sample),
  });
  expect(result.stdout.toString().trim()).toBe("sha-1-1-false");
});

// A change to apply in one commit: a file body, `null` to delete, or `{ from }` to move a file here.
type Change = string | null | { from: string };

type Run = {
  // commits on top of the first one (app.ts, src/page.tsx, the real check.yml)
  commits: Array<Record<string, Change>>;
  // push: BEFORE is the first commit; root: no BEFORE; pr: base `staging` at the first commit; pr-nobase: no origin ref
  event: "push" | "root" | "pr" | "pr-nobase";
  // which runs report a pass for the code key: one at HEAD, one from an edited check.yml or an added
  // workflow, one whose branch was deleted after a squash merge (only on origin, under refs/pull/), one
  // nowhere to be found, or none
  passed?:
    | "head"
    | "edited-workflow"
    | "added-workflow"
    | "deleted-branch"
    | "missing";
};

const VERDICT = `.omp/evidence/review-${"a".repeat(40)}`;

// Builds the run that `passed` names in `dir` and returns its head sha (what the stub `gh` lists) and the
// folder the step runs in: a fresh clone for the deleted-branch case, else `dir` itself.
const passedRun = ({
  dir,
  git,
  put,
  passed,
}: {
  dir: string;
  git: (...args: string[]) => string;
  put: (name: string, body: string) => void;
  passed: Run["passed"];
}): { shas: string; work: string } => {
  if (passed === undefined) {
    return { shas: "", work: dir };
  }
  if (passed === "head") {
    return { shas: git("rev-parse", "HEAD"), work: dir };
  }
  if (passed === "missing") {
    return { shas: `${"0".repeat(39)}1`, work: dir };
  }
  git("switch", "-qc", "side");
  if (passed === "deleted-branch") {
    git("commit", "-q", "--allow-empty", "-m", "pr head");
  } else {
    const name = passed === "edited-workflow" ? "check.yml" : "x.yml";
    put(`.github/workflows/${name}`, "jobs: {}\n");
    git("add", "-A");
    git("commit", "-qm", "other workflow");
  }
  const sha = git("rev-parse", "HEAD");
  git("switch", "-q", "-");
  if (passed !== "deleted-branch") {
    return { shas: sha, work: dir };
  }
  git("update-ref", "refs/pull/1/head", sha);
  git("branch", "-q", "-D", "side");
  const work = `${dir}-clone`;
  Bun.spawnSync(["git", "clone", "-q", `file://${dir}`, work]);
  return { shas: sha, work };
};

// Runs the check job's "what this run must check" script in a scratch repo, with a stub `gh` that lists
// the head shas of the runs that uploaded a pass for the key.
const runTested = ({ commits, event, passed }: Run): Map<string, string> => {
  const step = workflow.jobs["check"]?.steps.find((s) => s.id === "tested");
  const dir = mkdtempSync(nodePath.join(tmpdir(), "tested-"));
  const out = nodePath.join(dir, ".out");
  const bin = nodePath.join(dir, ".bin");
  const git = (...args: string[]): string =>
    Bun.spawnSync(
      ["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd: dir }
    )
      .stdout.toString()
      .trim();
  const put = (name: string, body: string): void => {
    mkdirSync(nodePath.dirname(nodePath.join(dir, name)), { recursive: true });
    writeFileSync(nodePath.join(dir, name), body);
  };
  try {
    git("init", "-q");
    writeFileSync(
      nodePath.join(dir, ".git", "info", "exclude"),
      ".out\n.bin/\n"
    );
    put("app.ts", "export const a = 1;\n");
    put("src/page.tsx", "export const Page = 1;\n");
    put(".github/workflows/check.yml", readFileSync(file, "utf-8"));
    git("add", "-A");
    git("commit", "-qm", "first");
    const first = git("rev-parse", "HEAD");
    for (const changes of commits) {
      for (const [name, change] of Object.entries(changes)) {
        if (change === null) {
          git("rm", "-q", name);
        } else if (typeof change === "object") {
          mkdirSync(nodePath.dirname(nodePath.join(dir, name)), {
            recursive: true,
          });
          git("mv", change.from, name);
        } else {
          put(name, change);
        }
      }
      git("add", "-A");
      git("commit", "-qm", "change");
    }
    const { shas, work } = passedRun({ dir, git, put, passed });
    if (event === "pr") {
      git("update-ref", "refs/remotes/origin/staging", first);
    }
    mkdirSync(bin, { recursive: true });
    writeFileSync(nodePath.join(bin, "gh"), `#!/bin/sh\necho "${shas}"\n`, {
      mode: 0o755,
    });
    Bun.spawnSync(["bash", "-e", "-c", step?.run ?? "exit 9"], {
      cwd: work,
      env: {
        GITHUB_OUTPUT: out,
        GITHUB_REPOSITORY: "o/r",
        BASE_REF: event === "pr" || event === "pr-nobase" ? "staging" : "",
        BEFORE: event === "push" ? first : "",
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
    rmSync(`${dir}-clone`, { recursive: true, force: true });
  }
};

const mode = (run: Run): string | undefined => runTested(run).get("mode");
const code = { "app.ts": "export const a = 2;\n" };
const docs = { "docs/PRD.md": "# PRD\n", "README.md": "hi\n" };

test("a push skips code a run with the same workflows passed; a PR run never skips; other workflows are not trusted", () => {
  expect(mode({ commits: [code], event: "push", passed: "head" })).toBe("skip");
  expect(mode({ commits: [code], event: "pr", passed: "head" })).toBe("full");
  expect(
    mode({ commits: [code], event: "push", passed: "edited-workflow" })
  ).toBe("full");
  expect(
    mode({ commits: [code], event: "push", passed: "added-workflow" })
  ).toBe("full");
});

test("a passed run whose branch was deleted is fetched from origin; one that cannot be fetched runs everything", () => {
  expect(
    mode({ commits: [code], event: "push", passed: "deleted-branch" })
  ).toBe("skip");
  expect(mode({ commits: [code], event: "push", passed: "missing" })).toBe(
    "full"
  );
});

test("docs-only pushes and PRs run lint and docs only; code, moves into docs/ and MDX run everything", () => {
  expect(mode({ commits: [docs], event: "push" })).toBe("docs");
  expect(mode({ commits: [{ [VERDICT]: "" }], event: "push" })).toBe("docs");
  expect(mode({ commits: [docs], event: "pr" })).toBe("docs");
  expect(mode({ commits: [code], event: "push" })).toBe("full");
  expect(mode({ commits: [code], event: "pr" })).toBe("full");
  expect(
    mode({ commits: [{ ...docs, "src/x.ts": "x\n" }], event: "push" })
  ).toBe("full");
  expect(
    mode({
      commits: [{ "docs/page.md": { from: "src/page.tsx" } }],
      event: "push",
    })
  ).toBe("full");
  expect(
    mode({ commits: [{ "docs/intro.mdx": "# Hi\n" }], event: "push" })
  ).toBe("full");
});

test("any doubt about the range runs everything: code then docs in one push, a first push, a missing base", () => {
  expect(mode({ commits: [code, docs], event: "push" })).toBe("full");
  expect(mode({ commits: [docs], event: "root" })).toBe("full");
  expect(mode({ commits: [docs], event: "pr-nobase" })).toBe("full");
});

test("only a review verdict file leaves the code key unchanged; any other file under .omp/evidence/ changes it", () => {
  const key = (changes: Record<string, Change>): string | undefined =>
    runTested({ commits: [code, changes], event: "push" }).get("key");
  const plain = runTested({ commits: [code], event: "push" }).get("key");
  expect(key({ [VERDICT]: "" })).toBe(plain);
  expect(key({ ".omp/evidence/notes.ts": "export {};\n" })).not.toBe(plain);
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
