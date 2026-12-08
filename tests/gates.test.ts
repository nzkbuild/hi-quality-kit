import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CODE_FILE,
  assumedClaims,
  branchDiff,
  editProblem,
  evidenceFile,
  gatePassed,
  prKind,
  prProblems,
  requiredKinds,
} from "../templates/.omp/scripts/gates";
import type { Exec, Kind } from "../templates/.omp/scripts/gates";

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

const docs = (root: string, files: Record<string, string>): void => {
  mkdirSync(join(root, "docs"), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, "docs", name), text);
  }
};

describe("editProblem (docs before code, design before screens)", () => {
  test("product code waits for a filled PRD and IPD", () => {
    const root = mkdtempSync(join(tmpdir(), "hqk-spec-"));
    expect(editProblem(root, ["src/modules/cart/index.ts"])?.skill).toBe("product-spec");
    docs(root, { "PRD.md": "# PRD — <product>\n", "IPD.md": "# IPD — Shop\n" });
    expect(editProblem(root, ["src/modules/cart/index.ts"])?.reason).toContain("docs/PRD.md");
    docs(root, { "PRD.md": "# PRD — Shop\n" });
    expect(editProblem(root, ["src/modules/cart/index.ts"])).toBeUndefined();
  });
  test("screen code waits for a passed Design gate; tests, config and design drafts do not", () => {
    const root = mkdtempSync(join(tmpdir(), "hqk-design-"));
    docs(root, { "PRD.md": "# PRD — Shop\n", "IPD.md": "# IPD — Shop\n" });
    expect(editProblem(root, ["src/app/Home.tsx"])?.skill).toBe("ux-ui");
    for (const file of [
      "src/app/Home.test.tsx",
      "vite.config.ts",
      "design/home.html",
      "apps/web/design/a.css",
    ]) {
      expect(editProblem(root, [file])).toBeUndefined();
    }
    writeFileSync(join(root, "frames.png"), "x");
    docs(root, {
      "VERIFICATION.md":
        "| # | Gate | Phase | Date | Result | Defects | Evidence |\n|---|---|---|---|---|---|---|\n| 1 | Design gate | 0 | 2026-12-08 | pass | none | `frames.png` |\n",
    });
    expect(editProblem(root, ["src/app/Home.tsx"])).toBeUndefined();
  });
});

describe("requiredKinds (the reviews a diff needs)", () => {
  test.each([
    [["docs/PRD.md"], false, ["review"]],
    [["src/modules/cart/index.ts"], false, ["review", "verify"]],
    [["src/modules/cart/index.test.ts"], false, ["review"]],
    [["src/app/globals.css", "src/app/Page.vue"], false, ["review", "verify", "ui"]],
    [["src/app/Home.tsx"], true, ["review", "verify", "ui", "comments"]],
    [["src/modules/billing/charge.ts"], false, ["review", "verify", "security"]],
    [["src/app/signIn.tsx"], false, ["review", "verify", "ui", "security"]],
    [["src/modules/oauth/callback.ts"], false, ["review", "verify", "security"]],
    [["src/modules/authors/list.ts", "src/lib/tokenizer.ts"], false, ["review", "verify"]],
    [[], false, []],
  ])("%j (comment added: %p) needs %j", (files, addsComment, kinds) => {
    expect<string[]>(requiredKinds({ files, addsComment })).toEqual(kinds);
  });
});

const exec =
  (cwd: string): Exec =>
  async (cmd, args) => {
    const proc = Bun.spawn([cmd, ...args], { cwd, stdout: "pipe", stderr: "ignore" });
    const stdout = await new Response(proc.stdout).text();
    return { code: await proc.exited, stdout };
  };

type Repo = { root: string; git: (...args: string[]) => Promise<string> };

const repo = async (): Promise<Repo> => {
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

const AGENT: Record<Kind, string> = {
  review: "thermo-nuclear-code-quality-review",
  verify: "verify-driver",
  ui: "interface-reviewer",
  security: "security-auditor",
  comments: "comment-sicko",
};

const record = (root: string, kind: Kind, reviewed: string, agent = AGENT[kind]): void => {
  mkdirSync(join(root, ".omp", "evidence"), { recursive: true });
  writeFileSync(join(root, evidenceFile(kind, reviewed)), JSON.stringify({ agent, reviewed }));
};

const feature = { base: "staging", branch: "feat/login", head: "HEAD" };

describe("prProblems on a feature PR (a clean verdict per required kind, added on the branch)", () => {
  test("a diff touching auth screens with a comment needs all five; added verdicts satisfy it", async () => {
    const { root, git } = await repo();
    expect(await branchDiff(exec(root), "staging", "HEAD")).toEqual({
      files: ["src/auth/Login.tsx"],
      addsComment: true,
    });
    const before = await prProblems(exec(root), root, feature);
    expect(before.problems).toHaveLength(5);
    const head = await git("rev-parse", "HEAD");
    for (const kind of ["review", "verify", "ui", "security", "comments"] as const) {
      record(root, kind, head);
    }
    const uncommitted = await prProblems(exec(root), root, feature);
    expect(uncommitted.problems).toHaveLength(5);
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    expect(await prProblems(exec(root), root, feature)).toEqual({ kind: "feature", problems: [] });
  });
  test("code changed after a verdict, a verdict from another agent, a ref instead of a sha, or one not added on the branch is stale", async () => {
    const { root, git } = await repo();
    const reviewed = await git("rev-parse", "HEAD");
    for (const kind of ["review", "verify", "ui"] as const) {
      record(root, kind, reviewed);
    }
    record(root, "security", reviewed, AGENT.review);
    record(root, "comments", "HEAD");
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "// why\nexport const a = 2;\n");
    await git("commit", "-qam", "change");
    const { problems } = await prProblems(exec(root), root, feature);
    expect(problems).toHaveLength(5);
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/next");
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "export const a = 3;\n");
    await git("commit", "-qam", "next");
    const next = await prProblems(exec(root), root, { ...feature, branch: "feat/next" });
    expect(next.problems.map((line) => line.split(":")[0])).toEqual([
      "review",
      "verify",
      "ui",
      "security",
    ]);
  });
  test("a base that does not exist fails loudly instead of passing", async () => {
    const { root } = await repo();
    const failure = await prProblems(exec(root), root, { ...feature, base: "nope" }).then(
      () => "",
      String,
    );
    expect(failure).toContain("git diff");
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
| 5 | Persona usability | 1 | 2026-12-02 | n/a | no screens | D7 |
| 6 | Docs audit | 1 | 2026-12-02 | n/a | none | D8 |
| 7 | Honesty and trust | 1 | TBD | pass | none | \`a.txt\` |
`;

const sources = { exists: (path: string): boolean => path === "a.txt", decisions: new Set(["D7"]) };

describe("phase gates (a pass row with file evidence, or n/a backed by a DECISIONS row)", () => {
  test("rows count by an ISO date, existing evidence, a recorded decision, and the rows counted", () => {
    expect(gatePassed(VERIFICATION, "accessibility", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Copy", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Copy", sources, (line) => line !== 9)).toBe(false);
    expect(gatePassed(VERIFICATION, "Performance", sources)).toBe(false);
    expect(gatePassed(VERIFICATION, "Visual judge", sources)).toBe(false);
    expect(gatePassed(VERIFICATION, "Persona usability", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Docs audit", sources)).toBe(false);
    expect(gatePassed(VERIFICATION, "Honesty and trust", sources)).toBe(false);
  });
  test("Assumed claims are listed", () => {
    expect(assumedClaims(VERIFICATION)).toEqual(["Stripe refunds settle in 5 days"]);
  });
  test("a release PR from staging into main is held by the phase gates since the newest tag", async () => {
    const { root, git } = await repo();
    docs(root, {
      "VERIFICATION.md": VERIFICATION,
      "DECISIONS.md": "| D7 | 2026-12-01 | API only |\n",
    });
    writeFileSync(join(root, "a.txt"), "evidence");
    await git("add", ".");
    await git("commit", "-qm", "phase 1 gates");
    const pr = { base: "origin/main", branch: "staging", head: "HEAD" };
    const firstRelease = await prProblems(exec(root), root, pr);
    expect(firstRelease.kind).toBe("release");
    expect(firstRelease.problems).toContain("Assumed claim: Stripe refunds settle in 5 days");
    expect(firstRelease.problems).toHaveLength(6);
    await git("tag", "v1.0.0");
    writeFileSync(
      join(root, "docs", "VERIFICATION.md"),
      `${VERIFICATION}| 8 | Accessibility | 2 | 2026-12-09 | pass | none | \`a.txt\` |\n`,
    );
    await git("commit", "-qam", "phase 2 accessibility");
    const next = await prProblems(exec(root), root, pr);
    expect(next.problems.filter((line) => line.startsWith("Accessibility"))).toEqual([]);
    expect(next.problems.filter((line) => line.startsWith("Copy"))).toHaveLength(1);
    expect(next.problems).toHaveLength(8);
  });
});

describe("prKind (what a PR into main is)", () => {
  test("staging is a release, fix/ a hotfix; other branches go to staging once it exists", async () => {
    const { root, git } = await repo();
    await git("branch", "-m", "staging", "trunk");
    expect(await prKind(exec(root), "origin/main", "feat/x")).toBe("feature");
    await git("branch", "-f", "staging", "HEAD");
    expect(await prKind(exec(root), "origin/main", "staging")).toBe("release");
    expect(await prKind(exec(root), "main", "fix/login")).toBe("feature");
    expect(await prKind(exec(root), "origin/main", "feat/x")).toBe("wrong-base");
    expect(await prKind(exec(root), "origin/staging", "feat/x")).toBe("feature");
  });
});

describe("branchDiff comment lines (the same per-line test as the guard)", () => {
  test.each([
    ["export const a = 1; // why", true],
    ["return <div>{/* why */}</div>;", true],
    ["/** Public contract. */", true],
    ['const url = "http://x";', false],
  ])("%s → %p", async (line, comment) => {
    const { root, git } = await repo();
    writeFileSync(join(root, "src", "auth", "Login.tsx"), `${line}\n`);
    await git("commit", "-qam", "line");
    const diff = await branchDiff(exec(root), "staging", "HEAD");
    expect(diff.addsComment).toBe(comment);
  });
});
