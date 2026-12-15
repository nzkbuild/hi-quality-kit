import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const Workflow = z.object({
  jobs: z.record(
    z.string(),
    z.object({
      needs: z.string().optional(),
      if: z.string().optional(),
      environment: z.string().optional(),
      steps: z.array(
        z.object({
          run: z.string().optional(),
          if: z.string().optional(),
          env: z.record(z.string(), z.string()).optional(),
        }),
      ),
    }),
  ),
});

const file = join(import.meta.dir, "..", "templates/.github/workflows/check.yml");
const workflow = Workflow.parse(Bun.YAML.parse(readFileSync(file, "utf8")));

test("the deploy job runs after release, only on a push to main", () => {
  const deploy = workflow.jobs["deploy"];
  expect(deploy?.needs).toBe("release");
  expect(deploy?.if).toContain("refs/heads/main");
});

test("the rollback step runs only at L3 after a failed step", () => {
  const rollback = workflow.jobs["deploy"]?.steps.find((step) => step.run === "bun run rollback");
  expect(rollback?.if).toBe(
    "failure() && steps.live.outcome == 'failure' && vars.AUTONOMY_LEVEL == 'L3'",
  );
});

test("the deploy job waits on the production environment and runs the TRD §5e deploy", () => {
  const deploy = workflow.jobs["deploy"];
  expect(deploy?.environment).toBe("production");
  expect(deploy?.steps.some((step) => step.run === "bun run deploy")).toBe(true);
});

test("the deploy and rollback steps get the DEPLOY_TOKEN secret, and nothing else", () => {
  const steps = workflow.jobs["deploy"]?.steps ?? [];
  for (const run of ["bun run deploy", "bun run rollback"]) {
    const step = steps.find((candidate) => candidate.run === run);
    expect(step?.env).toEqual({ DEPLOY_TOKEN: `\${{ secrets.DEPLOY_TOKEN }}` });
  }
});
