import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CODE_FILE,
  assumedClaims,
  branchDiff,
  designProblem,
  evidenceProblems,
  gatePassed,
  releaseProblems,
  requiredKinds,
  specProblem,
} from "../templates/.omp/scripts/gates";
import type { Exec } from "../templates/.omp/scripts/gates";

describe("CODE_FILE (suppressions and gates apply to code only)", () => {
  test.each(["src/a.ts", "src/b.tsx", "x.mjs", "y.cjs", "z.js", "app/m.py"])(
    "%s is code",
    (file) => {
      expect(CODE_FILE.test(file)).toBe(true);
    },
  );
  test.each(["docs/LINT.md", "README.md", "notes.txt", ".oxlintrc.json"])("%s is not", (file) => {
    expect(CODE_FILE.test(file)).toBe(false);
  });
});

describe("specProblem and designProblem (docs before code, design before screens)", () => {
  test("a missing or template PRD and a missing Design gate row hold", () => {
    const root = mkdtempSync(join(tmpdir(), "hqk-spec-"));
    expect(specProblem(root)).toContain("docs/PRD.md and docs/IPD.md");
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "docs", "PRD.md"), "# PRD — Shop\n");
    writeFileSync(join(root, "docs", "IPD.md"), "# IPD — Shop\n");
    expect(specProblem(root)).toBeUndefined();
    expect(designProblem(root)).toContain("Design gate");
  });
});

describe("requiredKinds (the reviews a diff needs)", () => {
  test.each([
    [{ files: ["docs/PRD.md"], addsComment: false }, ["review"]],
    [{ files: ["src/modules/cart/index.ts"], addsComment: false }, ["review", "verify"]],
    [{ files: ["src/app/Home.tsx"], addsComment: true }, ["review", "verify", "ui", "comments"]],
    [
      { files: ["src/modules/billing/charge.ts"], addsComment: false },
      ["review", "verify", "security"],
    ],
    [{ files: ["src/auth/session.ts"], addsComment: false }, ["review", "verify", "security"]],
    [{ files: ["design/home.html"], addsComment: false }, ["review"]],
    [{ files: [], addsComment: false }, []],
  ])("%j needs %j", (diff, kinds) => {
    expect<string[]>(requiredKinds(diff)).toEqual(kinds);
  });
});

const exec =
  (cwd: string): Exec =>
  async (cmd, args) => {
    const proc = Bun.spawn([cmd, ...args], { cwd, stdout: "pipe", stderr: "ignore" });
    const stdout = await new Response(proc.stdout).text();
    return { code: await proc.exited, stdout };
  };

const repo = async (): Promise<{ root: string; git: (...args: string[]) => Promise<string> }> => {
  const root = mkdtempSync(join(tmpdir(), "hqk-gates-"));
  const git = async (...args: string[]): Promise<string> => {
    const result = await exec(root)("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args]);
    return result.stdout.trim();
  };
  await git("init", "-q", "-b", "staging");
  writeFileSync(join(root, "README.md"), "x\n");
  await git("add", ".");
  await git("commit", "-qm", "base");
  await git("switch", "-qc", "feat/login");
  mkdirSync(join(root, "src", "auth"), { recursive: true });
  writeFileSync(join(root, "src", "auth", "Login.tsx"), "// why\nexport const a = 1;\n");
  await git("add", ".");
  await git("commit", "-qm", "login");
  return { root, git };
};

const record = (root: string, kind: string, reviewed: string): void => {
  mkdirSync(join(root, ".omp", "evidence"), { recursive: true });
  writeFileSync(
    join(root, ".omp", "evidence", `${kind}.json`),
    JSON.stringify({ agent: "a", reviewed }),
  );
};

describe("evidenceProblems (a clean verdict per required kind, on the code at head)", () => {
  test("a diff touching auth screens with a comment needs all five; recorded verdicts satisfy it", async () => {
    const { root, git } = await repo();
    expect(await branchDiff(exec(root), "staging", "HEAD")).toEqual({
      files: ["src/auth/Login.tsx"],
      addsComment: true,
    });
    expect(await evidenceProblems(exec(root), root, "staging", "HEAD")).toHaveLength(5);
    const head = await git("rev-parse", "HEAD");
    for (const kind of ["review", "verify", "ui", "security", "comments"]) {
      record(root, kind, head);
    }
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    expect(await evidenceProblems(exec(root), root, "staging", "HEAD")).toEqual([]);
  });
  test("code changed after a verdict, or a verdict for an unknown commit, is stale", async () => {
    const { root, git } = await repo();
    const reviewed = await git("rev-parse", "HEAD");
    for (const kind of ["review", "verify", "ui", "security"]) {
      record(root, kind, reviewed);
    }
    record(root, "comments", "0000000");
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "// why\nexport const a = 2;\n");
    await git("add", ".");
    await git("commit", "-qm", "change");
    const problems = await evidenceProblems(exec(root), root, "staging", "HEAD");
    expect(problems).toHaveLength(5);
    expect(problems.join("\n")).toContain("changed since");
  });
});

const VERIFICATION = `| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | Stripe refunds settle in 5 days | **Assumed** | task 2.3 |
| 2 | Postgres 18 supports uuidv7 | **Verified** | docs |

| # | Gate | Phase | Date | Result | Defects | Evidence |
|---|---|---|---|---|---|---|
| 1 | Accessibility | 1 | 2026-12-01 | pass | none | \`a.txt\` |
| 2 | Copy | 1 | 2026-11-01 | pass | none | \`a.txt\` |
| 3 | Performance | 1 | 2026-12-02 | fail | LCP | \`a.txt\` |
| 4 | Visual judge | 1 | 2026-12-02 | pass | none | \`missing.png\` |
`;

const exists = (path: string): boolean => path === "a.txt";

describe("release gates (phase gates since the last tag, no Assumed claim)", () => {
  test("a pass row counts only on or after the date and with existing evidence", () => {
    expect(gatePassed(VERIFICATION, "accessibility", "2026-12-01", exists)).toBe(true);
    expect(gatePassed(VERIFICATION, "Copy", "2026-11-15", exists)).toBe(false);
    expect(gatePassed(VERIFICATION, "Copy", "", exists)).toBe(true);
    expect(gatePassed(VERIFICATION, "Performance", "", exists)).toBe(false);
    expect(gatePassed(VERIFICATION, "Visual judge", "", exists)).toBe(false);
  });
  test("Assumed claims are listed", () => {
    expect(assumedClaims(VERIFICATION)).toEqual(["Stripe refunds settle in 5 days"]);
  });
  test("releaseProblems names every missing gate and every Assumed claim", () => {
    const root = mkdtempSync(join(tmpdir(), "hqk-release-"));
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "docs", "VERIFICATION.md"), VERIFICATION);
    writeFileSync(join(root, "a.txt"), "evidence");
    const problems = releaseProblems(root, "2026-11-15");
    expect(problems.filter((line) => line.startsWith("Accessibility"))).toEqual([]);
    expect(problems.filter((line) => line.startsWith("Copy"))).toHaveLength(1);
    expect(problems).toContain("Assumed claim: Stripe refunds settle in 5 days");
    expect(problems).toHaveLength(8);
  });
});
