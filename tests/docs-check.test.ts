import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkCapabilities,
  checkDocsSize,
  checkDecisionRefs,
  checkDecisionsAppendOnly,
  checkIpd,
  checkPrd,
  checkPrdTests,
  checkProject,
  checkVersions,
  decisionIds,
  exactSpec,
  untestedSpecRows,
} from "../templates/.omp/scripts/docs-check";
import { KIT_ROOT } from "../scripts/lib";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const dirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "docs-check-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("exactSpec", () => {
  test.each([
    "1.2.3",
    "0.0.1-beta.2",
    "1.2.3+build.7",
    "workspace:*",
    "file:../lib",
    "link:../lib",
    "catalog:",
    "npm:react@19.1.0",
    "npm:@scope/pkg@1.0.0",
    `git+https://github.com/a/b.git#${SHA}`,
    "github:a/b#abcdef1",
  ])("allows %s", (spec) => {
    expect(exactSpec(spec)).toBe(true);
  });

  test.each([
    "^1.0.0",
    "~1.2.3",
    "*",
    "1.x",
    "1",
    ">=1.0.0",
    "1.0.0 - 2.0.0",
    "latest",
    "next",
    "npm:react@^19.0.0",
    "github:a/b#main",
    "git+https://github.com/a/b.git",
  ])("refuses %s", (spec) => {
    expect(exactSpec(spec)).toBe(false);
  });
});

describe("checkVersions", () => {
  test("reports a range with its line and skips peerDependencies", () => {
    const text = `{\n  "dependencies": { "a": "1.0.0" },\n  "devDependencies": {\n    "b": "^2.0.0"\n  },\n  "peerDependencies": { "c": "^3.0.0" }\n}\n`;
    expect(checkVersions("package.json", text)).toEqual([
      {
        file: "package.json",
        line: 4,
        rule: "exact-version",
        message: 'b "^2.0.0" is not an exact version',
      },
    ]);
  });

  test("checks catalogs and optionalDependencies", () => {
    const text = JSON.stringify({
      workspaces: { packages: ["apps/*"], catalog: { react: "^19.0.0" } },
      optionalDependencies: { fsevents: "~2.3.0" },
    });
    expect(checkVersions("package.json", text).map((v) => v.message)).toEqual([
      'fsevents "~2.3.0" is not an exact version',
      'react "^19.0.0" is not an exact version',
    ]);
  });

  test("passes exact pins", () => {
    const text = JSON.stringify({ dependencies: { a: "1.0.0", b: "workspace:*" } });
    expect(checkVersions("package.json", text)).toEqual([]);
  });
});

const decisions = (...rows: string[]): string =>
  [
    "# Decisions",
    "",
    "| # | Date | Decision | Options weighed | Why | Who |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
const D1 = "| D1 | 2026-01-01 | Use Bun | Node | Fast | owner |";
const D2 = "| D2 | 2026-01-02 | Use Postgres | SQLite | Scale | owner |";

describe("checkDecisionsAppendOnly", () => {
  test("allows appended rows", () => {
    expect(checkDecisionsAppendOnly(decisions(D1), decisions(D1, D2))).toEqual([]);
  });

  test("refuses an edited row", () => {
    const edited = D1.replace("Use Bun", "Use Deno");
    expect(checkDecisionsAppendOnly(decisions(D1, D2), decisions(edited, D2))).toEqual([
      {
        file: "docs/DECISIONS.md",
        line: 5,
        rule: "decisions-append-only",
        message: "D1 was edited, moved or removed; never edit a row, add one that supersedes it",
      },
    ]);
  });

  test("refuses reordered and removed rows", () => {
    expect(checkDecisionsAppendOnly(decisions(D1, D2), decisions(D2, D1))).toHaveLength(1);
    expect(checkDecisionsAppendOnly(decisions(D1, D2), decisions(D1))).toHaveLength(1);
  });

  test("compares the working tree with the last commit", () => {
    const root = tempDir();
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "docs/DECISIONS.md"), decisions(D1));
    const git = (...args: string[]): void => {
      Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: root });
    };
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "docs");
    expect(checkProject(root)).toEqual([]);
    writeFileSync(join(root, "docs/DECISIONS.md"), decisions(D1.replace("Fast", "Faster")));
    expect(checkProject(root).map((v) => v.rule)).toEqual(["decisions-append-only"]);
  });
});

describe("checkDecisionRefs", () => {
  const ids = decisionIds(decisions(D1, D2));

  test("passes citations that have a row", () => {
    expect(checkDecisionRefs(ids, "docs/TRD.md", "Bun (D1), Postgres (D2).")).toEqual([]);
  });

  test("reports a citation with no row", () => {
    expect(checkDecisionRefs(ids, "docs/TRD.md", "ok\nRedis (D3).")).toEqual([
      {
        file: "docs/TRD.md",
        line: 2,
        rule: "decision-ref",
        message: "D3 has no row in docs/DECISIONS.md",
      },
    ]);
  });
});

const prd = (row: string): string =>
  `## 8. Open decisions\n| # | Question | Default until answered | Answer by | Owner |\n|---|---|---|---|---|\n${row}\n`;

describe("checkPrd", () => {
  test("passes a question with a default and an answer-by", () => {
    expect(checkPrd(prd("| Q1 | Card or invoice? | Card | 2026-02-01 | owner |"))).toEqual([]);
  });

  test.each([
    "| Q1 | Card or invoice? |  | 2026-02-01 | owner |",
    "| Q1 | Card or invoice? | Card | — | owner |",
    "| Q1 | Card or invoice? | <default> | <date> | owner |",
  ])("reports %s", (row) => {
    expect(checkPrd(prd(row))).toEqual([
      {
        file: "docs/PRD.md",
        line: 4,
        rule: "prd-question",
        message: "Q1 needs a default and an answer-by",
      },
    ]);
  });
});

const ipd = (row: string): string =>
  `| # | Task | Needs | Done when | |\n|---|---|---|---|---|\n${row}\n\n| Phase | Task | Done |\n|---|---|---|\n| 0 | 2 | 0 |\n`;

describe("checkIpd", () => {
  test("passes a task with a Done when", () => {
    expect(checkIpd(ipd("| 1.1 | Login | 0.2 | login test green | [ ] |"))).toEqual([]);
  });

  test("reports a task without a Done when", () => {
    expect(checkIpd(ipd("| 1.1 | Login | 0.2 |  | [ ] |"))).toEqual([
      {
        file: "docs/IPD.md",
        line: 3,
        rule: "ipd-done-when",
        message: "task 1.1 has no Done when",
      },
    ]);
  });
});

const caps = (row: string): string =>
  `## 3. Permissions\n| Permission | Means | Roles | Test |\n|---|---|---|---|\n${row}\n`;
const exists = (path: string): boolean => path === "tests/roles.test.ts";

describe("checkCapabilities", () => {
  test("passes a row whose test file exists", () => {
    expect(
      checkCapabilities(
        caps("| billing.view | See bills | admin | `tests/roles.test.ts` |"),
        exists,
      ),
    ).toEqual([]);
  });

  test("skips a template placeholder row", () => {
    expect(
      checkCapabilities(caps("| <permission> | <means> | <roles> | `<test file>` |"), exists),
    ).toEqual([]);
  });

  test.each([
    [
      "| billing.view | See bills | admin | `tests/missing.test.ts` |",
      "billing.view: test file tests/missing.test.ts does not exist",
    ],
    ["| billing.view | See bills | admin |  |", "billing.view names no test file"],
  ])("reports %s", (row, message) => {
    expect(checkCapabilities(caps(row), exists)).toEqual([
      { file: "docs/CAPABILITIES.md", line: 4, rule: "capability-test", message },
    ]);
  });
});

const cases = (row: string): string =>
  `## 6b. Edge cases (expected behaviour)\n| # | Case | Expected | Test |\n|---|---|---|---|\n${row}\n`;

describe("checkPrdTests (rules and edge cases name the test that proves them)", () => {
  test.each([
    "| E1 | Empty cart | Pay is disabled | `tests/roles.test.ts` |",
    "| E1 | Empty cart | Pay is disabled | `<test file>` |",
  ])("passes %s", (row) => {
    expect(checkPrdTests(cases(row), exists)).toEqual([]);
  });
  test.each([
    [
      "| E1 | Empty cart | Pay is disabled | `tests/cart.test.ts` |",
      "E1: test file tests/cart.test.ts does not exist",
    ],
    ["| E1 | Empty cart | Pay is disabled |  |", "E1 names no test file"],
  ])("reports %s", (row, message) => {
    expect(checkPrdTests(cases(row), exists)).toEqual([
      { file: "docs/PRD.md", line: 4, rule: "prd-test", message },
    ]);
  });
  test("a release still waits for every placeholder or empty Test cell", () => {
    const text = cases(
      "| E1 | Empty cart | Pay is disabled | `<test file>` |\n| E2 | Expired card | Retry asked |  |\n| E3 | Two tabs | One order | `tests/roles.test.ts` |\n| E4 | Offline | Queue the order | — |",
    );
    expect(untestedSpecRows(text)).toEqual([
      "E1 has no test file",
      "E2 has no test file",
      "E4 has no test file",
    ]);
    expect(untestedSpecRows("## 6b. Edge cases\nAn empty cart disables Pay.\n")).toEqual([]);
  });
});

describe("checkProject", () => {
  test("passes a project with no docs", () => {
    expect(checkProject(tempDir())).toEqual([]);
  });

  test("passes the fresh templates", () => {
    const root = tempDir();
    cpSync(join(KIT_ROOT, "templates", "docs"), join(root, "docs"), { recursive: true });
    cpSync(join(KIT_ROOT, "templates", "CLAUDE.md"), join(root, "CLAUDE.md"));
    expect(checkProject(root)).toEqual([]);
  });

  test("reads workspace package.json files", () => {
    const root = tempDir();
    mkdirSync(join(root, "apps", "web"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { a: "1.0.0" } }));
    writeFileSync(
      join(root, "apps/web/package.json"),
      JSON.stringify({ dependencies: { b: "^1.0.0" } }),
    );
    expect(checkProject(root).map((v) => `${v.file}: ${v.message}`)).toEqual([
      'apps/web/package.json: b "^1.0.0" is not an exact version',
    ]);
  });
});

describe("checkDocsSize", () => {
  test("a small project over 4000 words fails; LINT.md is not counted", () => {
    expect(
      checkDocsSize("Size: small", { "docs/PRD.md": 3000, "docs/TRD.md": 1500 })[0]?.rule,
    ).toBe("docs-size");
    expect(checkDocsSize("Size: small", { "docs/PRD.md": 3000, "docs/LINT.md": 2000 })).toEqual([]);
  });
  test("large has no budget; a missing size fails", () => {
    expect(checkDocsSize("Size: large", { "docs/PRD.md": 50_000 })).toEqual([]);
    expect(checkDocsSize("# PRD", {})[0]?.rule).toBe("docs-size");
  });
});
