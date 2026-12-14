import { beforeAll, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CODE_FILE,
  KINDS,
  assumedClaims,
  branchDiff,
  editProblem,
  evidenceFile,
  PR_MAX_LINES,
  gatePassed,
  prKind,
  prProblems,
  requiredKinds,
  sizeGate,
} from "../templates/.omp/scripts/gates";
import type { Exec, Kind } from "../templates/.omp/scripts/gates";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { mergeGate } from "../templates/.omp/hooks/pre/skills";
import { recordEvidence, reviewState } from "../templates/.omp/scripts/reviews";
import { execIn as exec, gitIn, gitRepo, tree } from "./helpers";

describe("CODE_FILE (suppressions and gates apply to code only)", () => {
  test.each(["src/a.ts", "src/b.tsx", "x.mjs", "y.cjs", "z.js", "app/m.py"])(
    "%s is code",
    (file) => {
      expect(CODE_FILE.test(file)).toBe(true);
    },
  );
  test.each(["docs/TRD.md", "README.md", "notes.txt", ".oxlintrc.json"])("%s is not", (file) => {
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
    const root = tree();
    expect(editProblem(root, ["src/modules/cart/index.ts"])?.gate).toBe("spec");
    docs(root, { "PRD.md": "# PRD — <product>\n", "IPD.md": "# IPD — Shop\n" });
    expect(editProblem(root, ["src/modules/cart/index.ts"])?.reason).toContain("docs/PRD.md");
    docs(root, { "PRD.md": "# PRD — Shop\n" });
    expect(editProblem(root, ["src/modules/cart/index.ts"])).toBeUndefined();
  });
  test("screen code waits for a passed Design gate; tests, config and design drafts do not", () => {
    const root = tree();
    docs(root, { "PRD.md": "# PRD — Shop\n", "IPD.md": "# IPD — Shop\n" });
    expect(editProblem(root, ["src/app/Home.tsx"])?.gate).toBe("design");
    for (const file of [
      "src/app/Home.test.tsx",
      "vite.config.ts",
      "design/home.html",
      "apps/web/design/a.css",
      "packages/ui/src/Button.tsx",
      "packages/ui/src/theme.css",
    ]) {
      expect(editProblem(root, [file])).toBeUndefined();
    }
    mkdirSync(join(root, "evidence"), { recursive: true });
    writeFileSync(join(root, "evidence", "design-gate.png"), "x");
    docs(root, {
      "VERIFICATION.md":
        "| # | Gate | Phase | Date | Result | Defects | Evidence |\n|---|---|---|---|---|---|---|\n| 1 | Design gate | 0 | 2026-12-08 | pass | none | `evidence/design-gate.png` |\n",
    });
    expect(editProblem(root, ["src/app/Home.tsx"])).toBeUndefined();
  });
});

describe("requiredKinds (the reviews a diff needs)", () => {
  test.each([
    [["docs/PRD.md", "README.md"], []],
    [["src/modules/cart/index.ts"], ["review"]],
    [["src/modules/cart/index.test.ts"], ["review"]],
    [
      ["src/app/globals.css", "src/app/Page.vue"],
      ["review", "ui"],
    ],
    [["src/app/Home.tsx"], ["review", "ui"]],
    [["src/modules/billing/charge.ts"], ["review", "security"]],
    [["src/app/signIn.tsx"], ["review", "ui", "security"]],
    [["src/modules/oauth/callback.ts"], ["review", "security"]],
    [["src/modules/authors/list.ts", "src/lib/tokenizer.ts"], ["review"]],
    [["src/app/Home.test.tsx"], ["review"]],
    [["design/login.html"], ["review", "security"]],
    [[], []],
  ])("%j needs %j", (files, kinds) => {
    expect<string[]>(requiredKinds(files)).toEqual(kinds);
  });
});

let template = "";

beforeAll(async () => {
  template = gitRepo({ "README.md": "x\n" }, "staging");
  const git = gitIn(template);
  await git("switch", "-qc", "feat/login");
  mkdirSync(join(template, "src", "auth"), { recursive: true });
  writeFileSync(join(template, "src", "auth", "Login.tsx"), "// why\nexport const a = 1;\n");
  await git("add", ".");
  await git("commit", "-qm", "login");
});

const repo = () => {
  const root = tree();
  cpSync(template, root, { recursive: true });
  return { root, git: gitIn(root) };
};

const record = (root: string, kind: Kind, reviewed: string): void => {
  mkdirSync(join(root, ".omp", "evidence"), { recursive: true });
  writeFileSync(join(root, evidenceFile(kind, reviewed)), "");
};

const kinds = (problems: string[]): string[] => problems.map((line) => line.split(":")[0] ?? "");

const feature = { kind: "feature", base: "staging", branch: "feat/login", head: "HEAD" } as const;

describe("prProblems on a feature PR (a clean verdict per required kind, added on the branch)", () => {
  test("a diff touching auth screens needs every kind it names; added verdicts satisfy it", async () => {
    const { root, git } = repo();
    expect(await branchDiff(exec(root), "staging", "HEAD")).toEqual(["src/auth/Login.tsx"]);
    expect(await prProblems(exec(root), feature)).toHaveLength(3);
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    expect(await prProblems(exec(root), feature)).toHaveLength(3);
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
  test("code changed after a verdict, a ref instead of a sha, or a verdict not added on the branch is stale", async () => {
    const { root, git } = repo();
    const reviewed = await git("rev-parse", "HEAD");
    for (const kind of ["review", "ui"] as const) {
      record(root, kind, reviewed);
    }
    mkdirSync(join(root, ".omp", "evidence"), { recursive: true });
    writeFileSync(join(root, ".omp", "evidence", "security-HEAD"), "");
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "// why\nexport const a = 2;\n");
    await git("commit", "-qam", "change");
    expect(await prProblems(exec(root), feature)).toHaveLength(3);
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/next");
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "export const a = 3;\n");
    await git("commit", "-qam", "next");
    const next = await prProblems(exec(root), { ...feature, branch: "feat/next" });
    expect(next.map((line) => line.split(":")[0])).toEqual(["review", "ui", "security"]);
  });
  test("recording gate evidence or the gate ledger after a review keeps its verdict fresh", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    docs(root, { "VERIFICATION.md": "| # | Gate |\n" });
    mkdirSync(join(root, "evidence"), { recursive: true });
    writeFileSync(join(root, "evidence", "drive.png"), "x");
    await git("add", ".");
    await git("commit", "-qm", "evidence and ledger");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
  test("a later commit voids only the verdicts whose area it touches", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    writeFileSync(join(root, "README.md"), "y\n");
    await git("add", ".");
    await git("commit", "-qm", "evidence and a doc");
    expect(await prProblems(exec(root), feature)).toEqual([]);
    mkdirSync(join(root, "src", "cart"), { recursive: true });
    writeFileSync(join(root, "src", "cart", "total.ts"), "export const t = 1;\n");
    await git("add", ".");
    await git("commit", "-qm", "logic");
    expect(kinds(await prProblems(exec(root), feature))).toEqual(["review"]);
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "// why\nexport const a = 2; // more\n");
    await git("commit", "-qam", "screen");
    expect(kinds(await prProblems(exec(root), feature))).toEqual([...KINDS]);
  });
  test("a branch that only moves an auth screen out of src/auth still needs the security review", async () => {
    const { root, git } = repo();
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/move");
    mkdirSync(join(root, "src", "ui"), { recursive: true });
    await git("mv", "src/auth/Login.tsx", "src/ui/Panel.tsx");
    await git("commit", "-qm", "move");
    const diff = await branchDiff(exec(root), "staging", "HEAD");
    expect(requiredKinds(diff)).toContain("security");
  });
  test("an evidence file added while the branch deletes another empty one still counts", async () => {
    const { root, git } = repo();
    await git("switch", "-q", "staging");
    record(root, "review", "0000000000000000000000000000000000000000");
    await git("add", ".");
    await git("commit", "-qm", "old evidence");
    await git("switch", "-q", "feat/login");
    await git("rebase", "-q", "staging");
    await git("rm", "-q", "-r", ".omp/evidence");
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
  test("adding or upgrading the kit's own files needs no review of kit code", async () => {
    const { root, git } = repo();
    await git("switch", "-qc", "chore/kit");
    mkdirSync(join(root, ".omp", "scripts"), { recursive: true });
    writeFileSync(
      join(root, ".omp", "scripts", "gates.ts"),
      "// kit comment\nexport const a = 1;\n",
    );
    await git("add", ".");
    await git("commit", "-qm", "kit");
    expect(
      await prProblems(exec(root), { ...feature, base: "feat/login", branch: "chore/kit" }),
    ).toEqual([]);
  });
  test("a base that does not exist fails loudly instead of passing", async () => {
    const { root } = repo();
    const failure = await prProblems(exec(root), { ...feature, base: "nope" }).then(
      () => "",
      String,
    );
    expect(failure).toMatch(/git .*nope.* exited/u);
  });
});

const VERIFICATION = `| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | Stripe refunds settle in 5 days | **Assumed** | task 2.3 |
| 2 | Postgres 18 supports uuidv7 | **Verified** | docs |

| # | Gate | Phase | Date | Result | Defects | Evidence |
|---|---|---|---|---|---|---|
| 1 | Accessibility | 1 | 2026-12-01 | pass | none | \`evidence/a.txt\` |
| 2 | Copy | 1 | 2026-11-01 | pass | none | \`evidence/a.txt\` |
| 3 | Performance | 1 | 2026-12-02 | fail | LCP | \`evidence/a.txt\` |
| 4 | Visual judge | 1 | 2026-12-02 | pass | none | \`missing.png\` |
| 5 | Persona usability | 1 | 2026-12-02 | n/a | no screens | D7 |
| 6 | Docs audit | 1 | 2026-12-02 | n/a | none | D8 |
| 7 | Honesty and trust | 1 | TBD | pass | none | \`evidence/a.txt\` |
`;

const sources = {
  evidence: (path: string): boolean => path === "evidence/a.txt",
  decisions: new Set(["D7"]),
  since: "",
};

describe("phase gates (a pass row with counted evidence, or n/a backed by a DECISIONS row)", () => {
  test("rows count by an ISO date on or after the release, counted evidence, or a recorded decision", () => {
    expect(gatePassed(VERIFICATION, "accessibility", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Copy", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Copy", { ...sources, since: "2026-11-15" })).toBe(false);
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
    const { root, git } = repo();
    docs(root, {
      "VERIFICATION.md": VERIFICATION,
      "DECISIONS.md": "| D7 | 2026-12-01 | API only |\n",
    });
    mkdirSync(join(root, "evidence"), { recursive: true });
    writeFileSync(join(root, "evidence", "a.txt"), "evidence");
    await git("add", ".");
    await git("commit", "-qm", "phase 1 gates");
    const pr = { kind: "release", base: "origin/main", branch: "staging", head: "HEAD" } as const;
    const firstRelease = await prProblems(exec(root), pr);
    expect(firstRelease).toContain("Assumed claim: Stripe refunds settle in 5 days");
    expect(firstRelease).toHaveLength(6);
    await git("tag", "v1.0.0");
    const tagged = await git("log", "-1", "--format=%cs");
    const row = (file: string): string =>
      `| 8 | Accessibility | 2 | ${tagged} | pass | none | \`${file}\` |\n`;
    writeFileSync(join(root, "docs", "VERIFICATION.md"), `${VERIFICATION}${row("evidence/a.txt")}`);
    await git("commit", "-qam", "phase 2 row citing old evidence");
    const stale = await prProblems(exec(root), pr);
    expect(stale.filter((line) => line.startsWith("Accessibility"))).toHaveLength(1);
    writeFileSync(
      join(root, "docs", "VERIFICATION.md"),
      `${VERIFICATION}${row("docs/VERIFICATION.md")}`,
    );
    await git("commit", "-qam", "row citing the ledger itself");
    const ledger = await prProblems(exec(root), pr);
    expect(ledger.filter((line) => line.startsWith("Accessibility"))).toHaveLength(1);
    writeFileSync(join(root, "evidence", "b.txt"), "phase 2 evidence");
    writeFileSync(join(root, "docs", "VERIFICATION.md"), `${VERIFICATION}${row("evidence/b.txt")}`);
    await git("add", ".");
    await git("commit", "-qm", "phase 2 accessibility");
    const next = await prProblems(exec(root), pr);
    expect(next.filter((line) => line.startsWith("Accessibility"))).toEqual([]);
    expect(next.filter((line) => line.startsWith("Copy"))).toHaveLength(1);
    expect(next).toHaveLength(8);
    writeFileSync(
      join(root, "docs", "PRD.md"),
      "## 6b. Edge cases (expected behaviour)\n| # | Case | Expected | Test |\n|---|---|---|---|\n| E1 | Empty cart | Pay is disabled | `<test file>` |\n",
    );
    await git("add", ".");
    await git("commit", "-qm", "edge case without its test");
    expect(await prProblems(exec(root), pr)).toContain("PRD rule or edge case E1 has no test file");
  });
});

describe("prKind (what a PR into main is)", () => {
  test("staging is a release, fix/ a hotfix; other branches go to staging once it exists", async () => {
    const { root, git } = repo();
    await git("branch", "-m", "staging", "trunk");
    expect(await prKind(exec(root), "origin/main", "feat/x")).toBe("feature");
    await git("branch", "-f", "staging", "HEAD");
    expect(await prKind(exec(root), "origin/main", "staging")).toBe("release");
    expect(await prKind(exec(root), "main", "fix/login")).toBe("feature");
    expect(await prKind(exec(root), "origin/main", "feat/x")).toBe("wrong-base");
    expect(await prKind(exec(root), "origin/staging", "feat/x")).toBe("feature");
  });
});

const adds =
  (n: number): Exec =>
  () =>
    Promise.resolve({ code: 0, stdout: `${n}\t0\tsrc/a.ts\n` });

// Counting, deletions, binary rows and branch rows: tests/gates.props.test.ts. The rest run real git.
describe("sizeGate (PRs stay reviewable)", () => {
  test("a PR at the limit passes; one line over is blocked", async () => {
    const pr = { base: "staging", branch: "feat/x", head: "HEAD" };
    expect(await sizeGate(adds(PR_MAX_LINES), pr)).toBeUndefined();
    expect(await sizeGate(adds(PR_MAX_LINES + 1), pr)).toContain(`adds ${PR_MAX_LINES + 1} lines`);
  });
  test("a PR's own .gitattributes cannot hide its lines (`* -diff`)", async () => {
    const { root, git } = repo();
    writeFileSync(join(root, ".gitattributes"), "* -diff\n");
    writeFileSync(join(root, "src", "big.ts"), "export const a = 1;\n".repeat(PR_MAX_LINES));
    await git("add", ".");
    await git("commit", "-qm", "big");
    expect(
      await sizeGate(exec(root), { base: "staging", branch: "feat/login", head: "HEAD" }),
    ).toContain("Split it");
  });
  test("a branch row never approves a code file git counts as binary", async () => {
    const { root, git } = repo();
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "src", "config.ts"), "export const k = 1; // \0\n");
    writeFileSync(
      join(root, "docs", "DECISIONS.md"),
      "| D1 | 2026-12-13 | `feat/login` | x | agent |\n",
    );
    await git("add", ".");
    await git("commit", "-qm", "nul");
    expect(await sizeGate(exec(root), { ...feature, head: "HEAD" })).toContain("src/config.ts");
  });
  test("a branch row approves a binary file of an unlisted type; a .glb needs none", async () => {
    const { root, git } = repo();
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "src", "scene.glb"), "\0glTF");
    await git("add", ".");
    await git("commit", "-qm", "glb");
    expect(await sizeGate(exec(root), { ...feature, head: "HEAD" })).toBeUndefined();
    writeFileSync(join(root, "src", "model.dat"), "\0data");
    await git("add", ".");
    await git("commit", "-qm", "dat");
    expect(await sizeGate(exec(root), { ...feature, head: "HEAD" })).toContain("model.dat");
    writeFileSync(
      join(root, "docs", "DECISIONS.md"),
      "| D1 | 2026-12-13 | `feat/login` ships a model | x | agent |\n",
    );
    await git("add", ".");
    await git("commit", "-qm", "row");
    expect(await sizeGate(exec(root), { ...feature, head: "HEAD" })).toBeUndefined();
  });
  test.each(["src/nul.ts", "src/1.sql"])(
    "a text file a NUL byte makes binary is blocked, whatever its size: %s",
    async (file) => {
      const { root, git } = repo();
      writeFileSync(join(root, file), "select 1; -- \0\n");
      writeFileSync(join(root, "src", "logo.png"), "\0PNG");
      await git("add", ".");
      await git("commit", "-qm", "nul");
      const problem = await sizeGate(exec(root), { ...feature, head: "HEAD" });
      expect(problem).toContain(file);
      expect(problem).not.toContain("logo.png");
    },
  );
});

describe("size gate leaves out generated files", () => {
  const pr = { base: "staging", branch: "feat/login", head: "HEAD" };
  const big = "{}\n".repeat(PR_MAX_LINES + 1);
  test("drizzle snapshots under migrations/meta do not count", async () => {
    const { root, git } = repo();
    mkdirSync(join(root, "db", "migrations", "meta"), { recursive: true });
    writeFileSync(join(root, "db", "migrations", "meta", "0001_snapshot.json"), big);
    await git("add", ".");
    await git("commit", "-qm", "snap");
    expect(await sizeGate(exec(root), pr)).toBeUndefined();
  });
  test("a file the base .gitattributes marks linguist-generated does not count; other files do", async () => {
    const { root, git } = repo();
    writeFileSync(join(root, ".gitattributes"), "gen/** linguist-generated\n");
    await git("add", ".");
    await git("commit", "-qm", "attrs");
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/next");
    mkdirSync(join(root, "gen"), { recursive: true });
    writeFileSync(join(root, "gen", "routeTree.gen.ts"), big);
    await git("add", ".");
    await git("commit", "-qm", "gen");
    const next = { ...pr, branch: "feat/next" };
    expect(await sizeGate(exec(root), next)).toBeUndefined();
    writeFileSync(join(root, "src", "big.ts"), big);
    await git("add", ".");
    await git("commit", "-qm", "big");
    expect(await sizeGate(exec(root), next)).toContain("Split it");
  });
  test("a generated or snapshot code file with a NUL byte is still blocked as binary", async () => {
    const { root, git } = repo();
    writeFileSync(join(root, ".gitattributes"), "**/*.gen.ts linguist-generated\n");
    await git("add", ".");
    await git("commit", "-qm", "attrs");
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/next");
    writeFileSync(join(root, "src", "x.gen.ts"), "export const a = 1; // \0\n");
    await git("add", ".");
    await git("commit", "-qm", "nul");
    expect(await sizeGate(exec(root), { ...pr, branch: "feat/next" })).toContain(
      "code must be text",
    );
  });
  test("the PR's own .gitattributes cannot mark its code generated", async () => {
    const { root, git } = repo();
    writeFileSync(join(root, ".gitattributes"), "src/** linguist-generated\n");
    writeFileSync(join(root, "src", "big.ts"), big);
    await git("add", ".");
    await git("commit", "-qm", "sneaky");
    expect(await sizeGate(exec(root), pr)).toContain("Split it");
  });
});

describe("docs after a clean review keep the verdict; code voids it (report item 9)", () => {
  test("docs-only commits keep every verdict, a code commit voids the review", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    docs(root, { "PRD.md": "x\n", "DECISIONS.md": "| D1 | x |\n", "VERIFICATION.md": "v\n" });
    await git("add", ".");
    await git("commit", "-qm", "docs");
    expect(await prProblems(exec(root), feature)).toEqual([]);
    writeFileSync(join(root, "src", "auth", "Login.tsx"), "export const a = 9;\n");
    await git("commit", "-qam", "code");
    expect(kinds(await prProblems(exec(root), feature))).toContain("review");
  });
});

const turn = (agent: string, id: string, sha: string): SessionEntry => ({
  id,
  parentId: null,
  timestamp: "2026-12-07T00:00:00Z",
  type: "message",
  message: {
    role: "toolResult",
    toolCallId: id,
    toolName: "task",
    content: [],
    details: { results: [{ id, agent, output: `done\nReviewed: ${sha}\nVerdict: clean` }] },
    isError: false,
    timestamp: 0,
  },
});

describe("kit upgrade from a project whose pinned gates ask for verify and comments (D81)", () => {
  test("verdicts of verify-driver and comment-sicko are recorded under the old kinds", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    const sha = head.slice(0, 12);
    const { clean } = reviewState([
      turn("verify-driver", "a", sha),
      turn("comment-sicko", "b", sha),
    ]);
    expect(clean.map(({ agent }) => agent)).toEqual(["verify-driver", "comment-sicko"]);
    await recordEvidence(exec(root), root, clean);
    expect(existsSync(join(root, ".omp", "evidence", `verify-${sha}`))).toBe(true);
    expect(existsSync(join(root, ".omp", "evidence", `comments-${sha}`))).toBe(true);
  });
  test("a PR of kit-managed files, the lock and package.json pins needs no review", async () => {
    const { root, git } = repo();
    await git("switch", "-qc", "chore/kit-upgrade");
    mkdirSync(join(root, ".omp", "hooks", "pre"), { recursive: true });
    writeFileSync(join(root, ".omp", "hooks", "pre", "guard.ts"), "// c\nexport const g = 1;\n");
    writeFileSync(join(root, ".omp", "kit-lock.json"), "{}\n");
    writeFileSync(join(root, "package.json"), '{"devDependencies":{"jscpd":"4.0.5"}}\n');
    await git("add", ".");
    await git("commit", "-qm", "upgrade");
    const pr = { ...feature, base: "feat/login", branch: "chore/kit-upgrade" };
    expect(await prProblems(exec(root), pr)).toEqual([]);
  });
});

// A stubbed `gh`: `pr view` names the base and PR url, `api` answers the ruleset, `pr checks` the checks.
const ghStub =
  (rules: { code: number; stdout: string }, checks: string, exit = 8): Exec =>
  (_cmd, args) => {
    const key = args.slice(0, 2).join(" ");
    if (key === "pr view") {
      return Promise.resolve({ code: 0, stdout: "staging https://github.com/o/r/pull/3\n" });
    }
    return key === "api repos/o/r/rules/branches/staging"
      ? Promise.resolve(rules)
      : Promise.resolve({ code: exit, stdout: checks });
  };

describe("mergeGate waits only on the checks the ruleset requires (report item 6)", () => {
  const ruleset = { code: 0, stdout: "ci\n" };
  const merge = "gh pr merge 3 --squash";
  test("an unrelated pending check does not hold the merge; a required one does", async () => {
    const checks = "ci\tpass\nWeb-Update approval\tpending\n";
    expect(await mergeGate(merge, ghStub(ruleset, checks))).toBeUndefined();
    expect(await mergeGate(merge, ghStub(ruleset, "ci\tfail\n", 1))).toContain("ci");
    expect(await mergeGate(merge, ghStub(ruleset, ""))).toContain("ci");
  });
  test("when the ruleset cannot be read, every check must pass", async () => {
    const noRules = { code: 1, stdout: "" };
    expect(await mergeGate(merge, ghStub(noRules, "Web-Update approval\tpending\n"))).toContain(
      "exit 8",
    );
    expect(await mergeGate(merge, ghStub(noRules, "", 0))).toBeUndefined();
  });
});
