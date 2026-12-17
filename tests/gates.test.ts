import { beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { mergeGate } from "../templates/.omp/hooks/pre/skills";
import {
  CODE_FILE,
  KINDS,
  assumedClaims,
  branchDiff,
  docsOnly,
  evidenceFile,
  gatePassed,
  prKind,
  prProblems,
  requiredKinds,
  risky,
} from "../templates/.omp/scripts/gates";
import type { Exec, Kind } from "../templates/.omp/scripts/gates";
import { SMALL_UI_LINES } from "../templates/.omp/scripts/small-diff";
import { execIn as exec, gitIn, gitRepo, tree } from "./helpers";

describe("CODE_FILE (suppressions and gates apply to code only)", () => {
  test.each(["src/a.ts", "src/b.tsx", "x.mjs", "y.cjs", "z.js", "app/m.py"])(
    "%s is code",
    (file) => {
      expect(CODE_FILE.test(file)).toBe(true);
    }
  );
  test.each(["docs/TRD.md", "README.md", "notes.txt", ".oxlintrc.json"])(
    "%s is not",
    (file) => {
      expect(CODE_FILE.test(file)).toBe(false);
    }
  );
});

const docs = (root: string, files: Record<string, string>): void => {
  mkdirSync(nodePath.join(root, "docs"), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(nodePath.join(root, "docs", name), text);
  }
};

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
    [["templates/.omp/hooks/pre/guard.ts"], ["review", "security"]],
    [["db/migrations/0002_orders.ts"], ["review", "security"]],
  ])("%j needs %j", (files, kinds) => {
    expect<string[]>(requiredKinds(files)).toEqual(kinds);
  });
});

describe("risky (the diffs the security review must see)", () => {
  test.each([
    // the kit's own upgrade PRs (c02, c03, c06 in the judge set): a guard or gate script among the paths
    [
      [
        "docs/DECISIONS.md",
        "templates/.omp/scripts/writes.ts",
        "tests/guard.test.ts",
        "templates/.omp/hooks/pre/skills.ts",
        "scripts/init-project.ts",
        ".omp-plugin/plugin.json",
      ],
      true,
    ],
    [
      ["templates/.omp/scripts/reviews.ts", "docs/research/lauren-tan.md"],
      true,
    ],
    [["src/workers/mailer.ts"], true],
    [["src/lib/parser.ts"], true],
    [["docs/PRD.md", "METHOD.md", "README.md"], false],
    [["tests/gates.test.ts", "src/modules/cart/index.ts"], false],
  ])("%j is risky: %j", (files, expected) => {
    expect(risky(files)).toBe(expected);
  });
});

describe("docsOnly (releases that need no verifier)", () => {
  test.each([
    [
      ["METHOD.md", "README.md", "docs/PRD.md", "docs/research/lauren-tan.md"],
      true,
    ],
    [["docs/x.md", "src/a.ts"], false],
    [["src/modules/docs/index.ts"], false],
    [["src/content/post.md"], false],
    [["CHANGELOG.md", "README.md"], true],
    [["templates/.omp/scripts/gates.ts"], false],
    [["docs/site/app.tsx"], false],
    [["docs/build.ts"], false],
    [["docs/page.mdx", "docs/notes.txt"], true],
    [["docs/data.json"], false],
    [[], true],
  ])("%j docs-only: %j", (files, expected) => {
    expect(docsOnly(files)).toBe(expected);
  });
});

let template = "";

beforeAll(async () => {
  template = gitRepo({ "README.md": "x\n" }, "staging");
  const git = gitIn(template);
  await git("switch", "-qc", "feat/login");
  mkdirSync(nodePath.join(template, "src", "auth"), { recursive: true });
  writeFileSync(
    nodePath.join(template, "src", "auth", "Login.tsx"),
    "// why\nexport const a = 1;\n"
  );
  await git("add", ".");
  await git("commit", "-qm", "login");
});

const repo = () => {
  const root = tree();
  cpSync(template, root, { recursive: true });
  return { root, git: gitIn(root) };
};

const record = (root: string, kind: Kind, reviewed: string): void => {
  mkdirSync(nodePath.join(root, ".omp", "evidence"), { recursive: true });
  writeFileSync(nodePath.join(root, evidenceFile(kind, reviewed)), "");
};

// A screen file of `n` one-line exports, to size a diff in lines.
const constants = (n: number): string =>
  Array.from({ length: n }, (_, i) => `export const a${i} = ${i};\n`).join("");

const kinds = (problems: string[]): string[] =>
  problems.map((line) => line.split(":")[0] ?? "");

const feature = {
  kind: "feature",
  base: "staging",
  branch: "feat/login",
  head: "HEAD",
} as const;

describe("release needs a verifier verdict on the code it ships", () => {
  const release = {
    kind: "release",
    base: "origin/main",
    branch: "staging",
    head: "HEAD",
  } as const;

  const verifyLines = async (root: string) => {
    const lines = await prProblems(exec(root), release);
    return lines.filter((line) => line.startsWith("verify:"));
  };

  test("code goes stale after a verdict; a verdict on the same code clears it", async () => {
    const { root, git } = repo();
    const verifyProblems = async () => {
      const lines = await prProblems(exec(root), release);
      return lines.filter((line) => line.startsWith("verify:"));
    };
    mkdirSync(nodePath.join(root, "src"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "code");
    expect(await verifyProblems()).toHaveLength(1);

    const head = await git("rev-parse", "HEAD");
    const reviewed = head.trim();
    record(root, "verify", reviewed);
    await git("add", ".");
    await git("commit", "-qm", "verdict");
    expect(await verifyProblems()).toEqual([]);

    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 2;\n"
    );
    await git("commit", "-qam", "change after verdict");
    expect(await verifyProblems()).toHaveLength(1);
  });

  test("a verdict on a short SHA does not clear the gate", async () => {
    const { root, git } = repo();
    mkdirSync(nodePath.join(root, "src"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "code");
    const shortOut = await git("rev-parse", "--short", "HEAD");
    const short = shortOut.trim();
    record(root, "verify", short);
    await git("add", ".");
    await git("commit", "-qm", "short verdict");
    expect(await verifyLines(root)).toHaveLength(1);
  });

  test("docs committed after a verdict keep it", async () => {
    const { root, git } = repo();
    const verifyProblems = () => verifyLines(root);
    mkdirSync(nodePath.join(root, "src"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "code");
    const head = await git("rev-parse", "HEAD");
    const reviewed = head.trim();
    record(root, "verify", reviewed);
    await git("add", ".");
    await git("commit", "-qm", "verdict");
    mkdirSync(nodePath.join(root, "docs"), { recursive: true });
    writeFileSync(nodePath.join(root, "docs", "notes.md"), "later notes\n");
    await git("add", ".");
    await git("commit", "-qm", "docs after verdict");
    expect(await verifyProblems()).toEqual([]);
  });

  test("a deletion-only release needs a verdict", async () => {
    const { root, git } = repo();
    const verifyProblems = () => verifyLines(root);
    mkdirSync(nodePath.join(root, "src"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "code");
    const head = await git("rev-parse", "HEAD");
    const reviewed = head.trim();
    record(root, "verify", reviewed);
    await git("add", ".");
    await git("commit", "-qm", "verdict");
    expect(await verifyProblems()).toEqual([]);
    await git("rm", "-q", nodePath.join("src", "app.ts"));
    await git("commit", "-qm", "drop app");
    expect(await verifyProblems()).toHaveLength(1);
  });

  test("moving code into docs/ still needs a verdict", async () => {
    const { root, git } = repo();
    mkdirSync(nodePath.join(root, "src"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "code");
    const head = await git("rev-parse", "HEAD");
    record(root, "verify", head.trim());
    await git("add", ".");
    await git("commit", "-qm", "verdict");
    await git("tag", "v0.0.1");
    mkdirSync(nodePath.join(root, "docs"), { recursive: true });
    await git(
      "mv",
      nodePath.join("src", "app.ts"),
      nodePath.join("docs", "app.ts")
    );
    await git("commit", "-qm", "move into docs");
    expect(await verifyLines(root)).toHaveLength(1);
  });

  test("a verdict for an unknown commit is ignored, not a crash", async () => {
    const { root, git } = repo();
    const verifyProblems = () => verifyLines(root);
    mkdirSync(nodePath.join(root, "src"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "app.ts"),
      "export const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "code");
    record(root, "verify", "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef");
    await git("add", ".");
    await git("commit", "-qm", "stale verdict");
    expect(await verifyProblems()).toHaveLength(1);
  });
});

describe("prProblems on a feature PR (a clean verdict per required kind, added on the branch)", () => {
  test("a diff touching auth screens needs every kind it names; added verdicts satisfy it", async () => {
    const { root, git } = repo();
    expect(await branchDiff(exec(root), "staging", "HEAD")).toEqual([
      "src/auth/Login.tsx",
    ]);
    // a one-line screen change: code and security review, no interface review
    expect(kinds(await prProblems(exec(root), feature))).toEqual([
      "review",
      "security",
    ]);
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    expect(await prProblems(exec(root), feature)).toHaveLength(2);
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
  test("a verdict of any commit of the branch counts, also after later code; a ref instead of a sha or an uncommitted verdict does not", async () => {
    const { root, git } = repo();
    const reviewed = await git("rev-parse", "HEAD");
    for (const kind of ["review", "ui"] as const) {
      record(root, kind, reviewed);
    }
    mkdirSync(nodePath.join(root, ".omp", "evidence"), { recursive: true });
    writeFileSync(nodePath.join(root, ".omp", "evidence", "security-HEAD"), "");
    await git("add", ".");
    await git("commit", "-qm", "evidence");
    writeFileSync(
      nodePath.join(root, "src", "auth", "Login.tsx"),
      "// why\nexport const a = 2;\n"
    );
    await git("commit", "-qam", "change");
    expect(kinds(await prProblems(exec(root), feature))).toEqual(["security"]);
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/next");
    writeFileSync(
      nodePath.join(root, "src", "auth", "Login.tsx"),
      "export const a = 3;\n"
    );
    await git("commit", "-qam", "next");
    const next = await prProblems(exec(root), {
      ...feature,
      branch: "feat/next",
    });
    expect(next.map((line) => line.split(":")[0])).toEqual([
      "review",
      "security",
    ]);
  });
  test(`a screen change over ${SMALL_UI_LINES} lines also needs the interface review; a few lines do not`, async () => {
    const { root, git } = repo();
    const screen = nodePath.join(root, "src", "app", "Page.tsx");
    mkdirSync(nodePath.dirname(screen), { recursive: true });
    writeFileSync(screen, constants(SMALL_UI_LINES - 5));
    await git("add", ".");
    await git("commit", "-qm", "small screen");
    const small = kinds(await prProblems(exec(root), feature));
    expect(small).not.toContain("ui");
    writeFileSync(screen, constants(SMALL_UI_LINES + 1));
    await git("commit", "-qam", "one line more");
    expect(kinds(await prProblems(exec(root), feature))).toContain("ui");
  });
  test("a screen file with a non-ASCII name or a binary screen asset still counts its size", async () => {
    for (const [name, body] of [
      ["src/app/café/page.tsx", constants(SMALL_UI_LINES + 1)],
      ["src/app/logo.css", "a{}\0binary\0"],
    ] as const) {
      const { root, git } = repo();
      const screen = nodePath.join(root, name);
      mkdirSync(nodePath.dirname(screen), { recursive: true });
      writeFileSync(screen, body);
      await git("add", ".");
      await git("commit", "-qm", "screen");
      expect(await branchDiff(exec(root), "staging", "HEAD"), name).toContain(
        name
      );
      expect(kinds(await prProblems(exec(root), feature)), name).toContain(
        "ui"
      );
    }
  });
  test("recording gate evidence or the gate ledger after a review keeps its verdict fresh", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    docs(root, { "VERIFICATION.md": "| # | Gate |\n" });
    mkdirSync(nodePath.join(root, "evidence"), { recursive: true });
    writeFileSync(nodePath.join(root, "evidence", "drive.png"), "x");
    await git("add", ".");
    await git("commit", "-qm", "evidence and ledger");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
  test("a later commit voids no verdict: one pass per kind, even when more code follows", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    writeFileSync(nodePath.join(root, "README.md"), "y\n");
    await git("add", ".");
    await git("commit", "-qm", "evidence and a doc");
    expect(await prProblems(exec(root), feature)).toEqual([]);
    mkdirSync(nodePath.join(root, "src", "cart"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "src", "cart", "total.ts"),
      "export const t = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "logic");
    expect(await prProblems(exec(root), feature)).toEqual([]);
    writeFileSync(
      nodePath.join(root, "src", "auth", "Login.tsx"),
      "// why\nexport const a = 2; // more\n"
    );
    await git("commit", "-qam", "screen");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
  test("a branch that only moves an auth screen out of src/auth still needs the security review", async () => {
    const { root, git } = repo();
    await git("switch", "-q", "staging");
    await git("merge", "-q", "feat/login");
    await git("switch", "-qc", "feat/move");
    mkdirSync(nodePath.join(root, "src", "ui"), { recursive: true });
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
    mkdirSync(nodePath.join(root, ".omp", "scripts"), { recursive: true });
    writeFileSync(
      nodePath.join(root, ".omp", "scripts", "gates.ts"),
      "// kit comment\nexport const a = 1;\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "kit");
    expect(
      await prProblems(exec(root), {
        ...feature,
        base: "feat/login",
        branch: "chore/kit",
      })
    ).toEqual([]);
  });
  test("a base that does not exist fails loudly instead of passing", async () => {
    const { root } = repo();
    const failure = await prProblems(exec(root), {
      ...feature,
      base: "nope",
    })
      .then(() => "")
      .catch(String);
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
  carried: (): boolean => false,
  decisions: new Set(["D7"]),
  since: "",
};

describe("phase gates (a pass row with counted evidence, or n/a backed by a DECISIONS row)", () => {
  test("rows count by an ISO date on or after the release, counted evidence, or a recorded decision", () => {
    expect(gatePassed(VERIFICATION, "accessibility", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Copy", sources)).toBe(true);
    expect(
      gatePassed(VERIFICATION, "Copy", { ...sources, since: "2026-11-15" })
    ).toBe(false);
    expect(gatePassed(VERIFICATION, "Performance", sources)).toBe(false);
    expect(gatePassed(VERIFICATION, "Visual judge", sources)).toBe(false);
    expect(gatePassed(VERIFICATION, "Persona usability", sources)).toBe(true);
    expect(gatePassed(VERIFICATION, "Docs audit", sources)).toBe(false);
    expect(gatePassed(VERIFICATION, "Honesty and trust", sources)).toBe(false);
  });
  test("Assumed claims are listed", () => {
    expect(assumedClaims(VERIFICATION)).toEqual([
      "Stripe refunds settle in 5 days",
    ]);
  });
  test("a release PR from staging into main is held by the phase gates since the newest tag", async () => {
    const { root, git } = repo();
    docs(root, {
      "VERIFICATION.md": VERIFICATION,
      "DECISIONS.md": "| D7 | 2026-12-01 | API only |\n",
    });
    mkdirSync(nodePath.join(root, "evidence"), { recursive: true });
    writeFileSync(nodePath.join(root, "evidence", "a.txt"), "evidence");
    await git("add", ".");
    await git("commit", "-qm", "phase 1 gates");
    const pr = {
      kind: "release",
      base: "origin/main",
      branch: "staging",
      head: "HEAD",
    } as const;
    const firstRelease = await prProblems(exec(root), pr);
    expect(firstRelease).toContain(
      "Assumed claim: Stripe refunds settle in 5 days"
    );
    expect(firstRelease).toHaveLength(7);
    await git("tag", "v1.0.0");
    const tagged = await git("log", "-1", "--format=%cs");
    const row = (file: string): string =>
      `| 8 | Accessibility | 2 | ${tagged} | pass | none | \`${file}\` |\n`;
    writeFileSync(
      nodePath.join(root, "docs", "VERIFICATION.md"),
      `${VERIFICATION}${row("evidence/a.txt")}`
    );
    await git("commit", "-qam", "phase 2 row citing old evidence");
    const stale = await prProblems(exec(root), pr);
    expect(
      stale.filter((line) => line.startsWith("Accessibility"))
    ).toHaveLength(1);
    writeFileSync(
      nodePath.join(root, "docs", "VERIFICATION.md"),
      `${VERIFICATION}${row("docs/VERIFICATION.md")}`
    );
    await git("commit", "-qam", "row citing the ledger itself");
    const ledger = await prProblems(exec(root), pr);
    expect(
      ledger.filter((line) => line.startsWith("Accessibility"))
    ).toHaveLength(1);
    writeFileSync(nodePath.join(root, "evidence", "b.txt"), "phase 2 evidence");
    writeFileSync(
      nodePath.join(root, "docs", "VERIFICATION.md"),
      `${VERIFICATION}${row("evidence/b.txt")}`
    );
    await git("add", ".");
    await git("commit", "-qm", "phase 2 accessibility");
    const next = await prProblems(exec(root), pr);
    expect(next.filter((line) => line.startsWith("Accessibility"))).toEqual([]);
    expect(next.filter((line) => line.startsWith("Copy"))).toHaveLength(1);
    expect(next).toHaveLength(8);
    writeFileSync(
      nodePath.join(root, "docs", "PRD.md"),
      "## 6b. Edge cases (expected behaviour)\n| # | Case | Expected | Test |\n|---|---|---|---|\n| E1 | Empty cart | Pay is disabled | `<test file>` |\n"
    );
    await git("add", ".");
    await git("commit", "-qm", "edge case without its test");
    expect(await prProblems(exec(root), pr)).toContain(
      "PRD rule or edge case E1 has no test file"
    );
  });
});

const carriedRows = (date: string): string =>
  [
    "| # | Gate | Phase | Date | Result | Defects | Evidence |",
    "|---|---|---|---|---|---|---|",
    ...[
      "Persona usability",
      "Accessibility",
      "Performance",
      "Copy",
      "Visual judge",
      "Honesty and trust",
      "Docs audit",
      "Phase exit",
    ].map(
      (gate, i) =>
        `| ${i + 1} | ${gate} | 2 | ${date} | carried | none | \`evidence/old.md\` |`
    ),
    "",
  ].join("\n");

const gateLines = (found: string[]): string[] =>
  found.filter((line) => line.includes("row recorded since the last release"));

// A tagged release whose gate rows all say `carried`, citing a report that is in the tree.
const carriedRelease = async () => {
  const { root, git } = repo();
  mkdirSync(nodePath.join(root, "evidence"), { recursive: true });
  mkdirSync(nodePath.join(root, "src"), { recursive: true });
  writeFileSync(nodePath.join(root, "evidence", "old.md"), "last report");
  writeFileSync(nodePath.join(root, "src", "app.tsx"), "export const a = 1;\n");
  await git("add", ".");
  await git("commit", "-qm", "v1");
  await git("tag", "v1.0.0");
  const tagged = await git("log", "-1", "--format=%cs");
  docs(root, { "VERIFICATION.md": carriedRows(tagged.trim()) });
  await git("add", ".");
  await git("commit", "-qm", "carried rows");
  return { root, git };
};

describe("carried gates (a release that ships nothing visitors see reuses the last report)", () => {
  const release = {
    kind: "release",
    base: "origin/main",
    branch: "staging",
    head: "HEAD",
  } as const;

  test("a tests-and-docs release carries every browser and content gate, never the docs audit or phase exit", async () => {
    const { root, git } = await carriedRelease();
    mkdirSync(nodePath.join(root, "e2e"), { recursive: true });
    writeFileSync(nodePath.join(root, "e2e", "flow.journey.ts"), "// drive\n");
    await git("add", ".");
    await git("commit", "-qm", "test only");
    const lines = gateLines(await prProblems(exec(root), release));
    expect(new Set(lines.map((line) => line.split(":")[0]))).toEqual(
      new Set(["Docs audit", "Phase exit"])
    );
    expect(lines).toHaveLength(2);
  });

  test("a release that changes shipped code or public assets carries nothing", async () => {
    for (const [file, body] of [
      ["src/app.tsx", "export const a = 2;\n"],
      ["public/logo.svg", "<svg/>"],
      ["package.json", '{"dependencies":{"x":"1.0.0"}}'],
      ["src/data/projects.json", '{"title":"New copy"}'],
      ["src/app/blog/hello/page.mdx", "# New post\n"],
      ["vercel.json", "{}"],
      ["src/app/tests/page.tsx", "export default function P() {}\n"],
      ["public/test/hero.png", "png"],
      ["docs/TRD.md", "LCP budget 2 s\n"],
    ] as const) {
      const { root, git } = await carriedRelease();
      mkdirSync(nodePath.dirname(nodePath.join(root, file)), {
        recursive: true,
      });
      writeFileSync(nodePath.join(root, file), body);
      await git("add", ".");
      await git("commit", "-qm", `change ${file}`);
      expect(
        gateLines(await prProblems(exec(root), release)),
        file
      ).toHaveLength(8);
    }
  });

  test("a carried row must cite a gate report that exists at the release head", async () => {
    const { root, git } = await carriedRelease();
    await git("rm", "-q", "evidence/old.md");
    await git("commit", "-qm", "drop the report");
    expect(gateLines(await prProblems(exec(root), release))).toHaveLength(8);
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
    expect(await prKind(exec(root), "origin/main", "feat/x")).toBe(
      "wrong-base"
    );
    expect(await prKind(exec(root), "origin/staging", "feat/x")).toBe(
      "feature"
    );
  });
});

describe("docs after a clean review keep the verdict", () => {
  test("docs-only and code commits after the verdict keep it", async () => {
    const { root, git } = repo();
    const head = await git("rev-parse", "HEAD");
    for (const kind of KINDS) {
      record(root, kind, head);
    }
    docs(root, {
      "PRD.md": "x\n",
      "DECISIONS.md": "| D1 | x |\n",
      "VERIFICATION.md": "v\n",
    });
    await git("add", ".");
    await git("commit", "-qm", "docs");
    expect(await prProblems(exec(root), feature)).toEqual([]);
    writeFileSync(
      nodePath.join(root, "src", "auth", "Login.tsx"),
      "export const a = 9;\n"
    );
    await git("commit", "-qam", "code");
    expect(await prProblems(exec(root), feature)).toEqual([]);
  });
});

describe("kit upgrade", () => {
  test("a PR of kit-managed files, the lock and package.json pins needs no review", async () => {
    const { root, git } = repo();
    await git("switch", "-qc", "chore/kit-upgrade");
    mkdirSync(nodePath.join(root, ".omp", "hooks", "pre"), { recursive: true });
    writeFileSync(
      nodePath.join(root, ".omp", "hooks", "pre", "guard.ts"),
      "// c\nexport const g = 1;\n"
    );
    writeFileSync(nodePath.join(root, ".omp", "kit-lock.json"), "{}\n");
    writeFileSync(
      nodePath.join(root, "package.json"),
      '{"devDependencies":{"jscpd":"4.0.5"}}\n'
    );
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
      return Promise.resolve({
        code: 0,
        stdout: "staging https://github.com/o/r/pull/3\n",
      });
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
    expect(await mergeGate(merge, ghStub(ruleset, "ci\tfail\n", 1))).toContain(
      "ci"
    );
    expect(await mergeGate(merge, ghStub(ruleset, ""))).toContain("ci");
  });
  test("when the ruleset cannot be read, every check must pass", async () => {
    const noRules = { code: 1, stdout: "" };
    expect(
      await mergeGate(merge, ghStub(noRules, "Web-Update approval\tpending\n"))
    ).toContain("exit 8");
    expect(await mergeGate(merge, ghStub(noRules, "", 0))).toBeUndefined();
  });
});
