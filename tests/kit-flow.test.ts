import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { flowState, promptBlock } from "../extensions/kit-flow/repo";
import type { FlowState } from "../extensions/kit-flow/model";
import { execIn, gitRepo, gitSync } from "./helpers";

const flow = (root: string): Promise<FlowState | undefined> => flowState(root, execIn(root));

const template = (name: string): string =>
  readFileSync(join(KIT_ROOT, "templates", "docs", name), "utf8");

const filledIpd = (ticked: string[]): string =>
  template("IPD.md")
    .replaceAll("<product>", "demo")
    .replaceAll(/^\| (\d\.\d) \|.*\| \[ \] \|$/gmu, (row, id: string) =>
      ticked.includes(id) ? row.replace("[ ]", "[x]") : row,
    )
    .replace("| 0.3 |", "| 1.3 | Sign-in form | 0.3 | form submits | M | [ ] |\n| 0.3 |");

const project = (ticked: string[] = ["0.1", "0.2", "0.3"]): string =>
  gitRepo(
    {
      ".omp/kit-lock.json": "{}",
      "docs/PRD.md": "# PRD — demo\n",
      "docs/IPD.md": filledIpd(ticked),
      "docs/TRD.md": "# TRD — demo\n",
      "docs/VERIFICATION.md": "# Verification\n",
    },
    "staging",
  );

type Git = (args: string[]) => string | undefined;

const sha = (git: Git): string => (git(["rev-parse", "HEAD"]) ?? "").trim();

/** A task branch with one committed code file and no review verdict. */
const committed = (): { root: string; git: Git } => {
  const root = project();
  const git = gitSync(root);
  git(["switch", "-c", "feat/signin"]);
  writeFileSync(join(root, "form.ts"), "export const x = 1;\n");
  git(["add", "."]);
  git(["commit", "-qm", "form"]);
  return { root, git };
};

const writeVerdict = (root: string, name: string): void => {
  mkdirSync(join(root, ".omp", "evidence"), { recursive: true });
  writeFileSync(join(root, ".omp", "evidence", name), "");
};

describe("flowState", () => {
  test("not a kit project: undefined", async () => {
    expect(await flow(gitRepo({ "a.txt": "x" }))).toBeUndefined();
  });

  test("intake while the PRD is still the template", async () => {
    const root = project();
    writeFileSync(join(root, "docs/PRD.md"), template("PRD.md"));
    const state = await flow(root);
    expect(state?.stage).toBe("intake");
  });

  test("loop: current task is the first unticked row after phase 0", async () => {
    const state = await flow(project());
    expect(state?.stage).toBe("loop");
    expect(state?.task?.id).toBe("1.3");
    expect(state?.step).toBe(1);
    expect(state?.stranded).toBeUndefined();
  });

  test("uncommitted code on a task branch is stranded at step 3", async () => {
    const root = project();
    gitSync(root)(["switch", "-c", "feat/signin"]);
    writeFileSync(join(root, "form.ts"), "export const x = 1;\n");
    const state = await flow(root);
    expect(state?.step).toBe(3);
    expect(state?.stranded).toContain("not committed");
  });

  test("a new file in a new directory counts as uncommitted code, spaces included", async () => {
    const root = project();
    gitSync(root)(["switch", "-c", "feat/signin"]);
    mkdirSync(join(root, "src", "my dir"), { recursive: true });
    writeFileSync(join(root, "src", "my dir", "form.ts"), "export const x = 1;\n");
    const state = await flow(root);
    expect(state?.step).toBe(3);
    expect(state?.stranded).toContain("1 code file(s)");
  });

  test("a new file on staging is step 2 and stranded", async () => {
    const root = project();
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "form.ts"), "export const x = 1;\n");
    const state = await flow(root);
    expect(state?.step).toBe(2);
    expect(state?.stranded).toContain("not on a task branch");
  });

  test("a renamed code file is counted once, under its new path", async () => {
    const { root, git } = committed();
    git(["mv", "form.ts", "signin form.ts"]);
    const state = await flow(root);
    expect(state?.stranded).toContain("1 code file(s)");
  });

  test("committed code without a verdict is stranded", async () => {
    const { root } = committed();
    const state = await flow(root);
    expect(state?.stranded).toContain("review verdict");
  });

  test("a verdict file that is not committed does not count", async () => {
    const { root, git } = committed();
    writeVerdict(root, `review-${sha(git)}`);
    const state = await flow(root);
    expect(state?.step).not.toBe(7);
    expect(state?.stranded).toContain("review verdict");
  });

  test("a bare review- file does not count", async () => {
    const { root, git } = committed();
    writeVerdict(root, "review-");
    git(["add", "."]);
    git(["commit", "-qm", "evidence"]);
    const state = await flow(root);
    expect(state?.stranded).toContain("review verdict");
  });

  test("a committed verdict still holds after a docs-only commit", async () => {
    const { root, git } = committed();
    writeVerdict(root, `review-${sha(git)}`);
    git(["add", "."]);
    git(["commit", "-qm", "evidence"]);
    writeFileSync(join(root, "README.md"), "# demo\n");
    git(["add", "."]);
    git(["commit", "-qm", "readme"]);
    const state = await flow(root);
    expect(state?.step).toBe(7);
    expect(state?.stranded).toBeUndefined();
  });

  test("a [X] row counts as done and an escaped pipe stays in the title", async () => {
    const root = project();
    const ipd = readFileSync(join(root, "docs/IPD.md"), "utf8")
      .replace("| 1.3 | Sign-in form |", String.raw`| 1.3 | Sign-in a\|b form |`)
      .replace("| 1.3 |", "| 1.1 | Earlier | 0.3 | works | S | [X] |\n| 1.3 |");
    writeFileSync(join(root, "docs/IPD.md"), ipd);
    const state = await flow(root);
    expect(state?.task).toEqual({
      id: "1.3",
      title: "Sign-in a|b form",
    });
  });
});

describe("stages before the loop and after it", () => {
  test("stack while the TRD is still the template", async () => {
    const root = project();
    writeFileSync(join(root, "docs/TRD.md"), template("TRD.md"));
    const state = await flow(root);
    expect(state?.stage).toBe("stack");
  });

  test("design while no task is ticked and the design gate has not passed", async () => {
    const root = project([]);
    const state = await flow(root);
    expect(state?.stage).toBe("design");
    expect(state?.owner).toEqual([{ text: "sign in to Doop and Mobbin", at: "design" }]);
  });

  test("release when every task is ticked", async () => {
    const root = project();
    const ipd = readFileSync(join(root, "docs/IPD.md"), "utf8");
    writeFileSync(
      join(root, "docs/IPD.md"),
      ipd.replace("form submits | M | [ ]", "form submits | M | [x]"),
    );
    const state = await flow(root);
    expect(state?.stage).toBe("release");
    expect(state?.task).toBeUndefined();
  });
});

describe("prompt text", () => {
  test("carries the task, the step and what was left open", async () => {
    const { root } = committed();
    const state = await flow(root);
    if (state === undefined) {
      throw new Error("expected a kit project");
    }
    const prompt = promptBlock(state);
    expect(prompt).toContain("- task: 1.3 Sign-in form (phase 1)");
    expect(prompt).toContain("- loop step: 5/8 review");
    expect(prompt).toContain(`- left open: ${state.stranded}`);
  });
});

describe("pushed, no PR", () => {
  test("a pushed branch at step 7 reports pushed", async () => {
    const { root, git } = committed();
    writeVerdict(root, `review-${sha(git)}`);
    git(["add", "."]);
    git(["commit", "-qm", "evidence"]);
    git(["update-ref", "refs/remotes/origin/feat/signin", "HEAD"]);
    const state = await flow(root);
    expect(state?.step).toBe(7);
    expect(state?.pushed).toBe(true);
  });

  test("an unpushed branch does not", async () => {
    const { root } = committed();
    const state = await flow(root);
    expect(state?.pushed).toBe(false);
  });
});
