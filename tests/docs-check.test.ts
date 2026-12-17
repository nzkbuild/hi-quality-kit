import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { KIT_ROOT } from "../scripts/lib";
import {
  checkDocsSize,
  checkDecisionRefs,
  checkDecisionsAppendOnly,
  checkIpd,
  checkLessons,
  checkPrd,
  checkPrdTests,
  checkProject,
  checkVersions,
  decisionIds,
  exactSpec,
  untestedSpecRows,
} from "../templates/.omp/scripts/docs-check";
import { gitRepo, tree } from "./helpers";

const SHA = "0123456789abcdef0123456789abcdef01234567";
// Where and which rule; the message wording is free to change.
const at = (
  found: Array<{ file: string; line: number; rule: string }>
): string[] => found.map(({ file, line, rule }) => `${file}:${line} ${rule}`);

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
    expect(at(checkVersions("package.json", text))).toEqual([
      "package.json:4 exact-version",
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
    const text = JSON.stringify({
      dependencies: { a: "1.0.0", b: "workspace:*" },
    });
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
    expect(checkDecisionsAppendOnly(decisions(D1), decisions(D1, D2))).toEqual(
      []
    );
  });

  test("refuses an edited row", () => {
    const edited = D1.replace("Use Bun", "Use Deno");
    expect(
      at(checkDecisionsAppendOnly(decisions(D1, D2), decisions(edited, D2)))
    ).toEqual(["docs/DECISIONS.md:5 decisions-append-only"]);
  });

  test("refuses reordered and removed rows", () => {
    expect(
      checkDecisionsAppendOnly(decisions(D1, D2), decisions(D2, D1))
    ).toHaveLength(1);
    expect(
      checkDecisionsAppendOnly(decisions(D1, D2), decisions(D1))
    ).toHaveLength(1);
  });

  test("compares the working tree with the last commit", () => {
    const root = gitRepo({ "docs/DECISIONS.md": decisions(D1) });
    expect(checkProject(root)).toEqual([]);
    writeFileSync(
      nodePath.join(root, "docs/DECISIONS.md"),
      decisions(D1.replace("Fast", "Faster"))
    );
    expect(checkProject(root).map((v) => v.rule)).toEqual([
      "decisions-append-only",
    ]);
  });
});

describe("checkDecisionRefs", () => {
  const ids = decisionIds(decisions(D1, D2));

  test("passes citations that have a row", () => {
    expect(
      checkDecisionRefs(ids, "docs/TRD.md", "Bun (D1), Postgres (D2).")
    ).toEqual([]);
  });

  test("reports a citation with no row", () => {
    expect(
      at(checkDecisionRefs(ids, "docs/TRD.md", "ok\nRedis (D3)."))
    ).toEqual(["docs/TRD.md:2 decision-ref"]);
  });
});

const prd = (row: string): string =>
  `## 8. Open decisions\n| # | Question | Default until answered | Answer by | Owner |\n|---|---|---|---|---|\n${row}\n`;

describe("checkPrd", () => {
  test("passes a question with a default and an answer-by", () => {
    expect(
      checkPrd(prd("| Q1 | Card or invoice? | Card | 2026-02-01 | owner |"))
    ).toEqual([]);
  });

  test.each([
    "| Q1 | Card or invoice? |  | 2026-02-01 | owner |",
    "| Q1 | Card or invoice? | Card | — | owner |",
    "| Q1 | Card or invoice? | <default> | <date> | owner |",
  ])("reports %s", (row) => {
    expect(at(checkPrd(prd(row)))).toEqual(["docs/PRD.md:4 prd-question"]);
  });
});

const ipd = (row: string): string =>
  `| # | Task | Needs | Done when | |\n|---|---|---|---|---|\n${row}\n\n| Phase | Task | Done |\n|---|---|---|\n| 0 | 2 | 0 |\n`;

describe("checkIpd", () => {
  test("passes a task with a Done when", () => {
    expect(
      checkIpd(ipd("| 1.1 | Login | 0.2 | login test green | [ ] |"))
    ).toEqual([]);
  });

  test("reports a task without a Done when", () => {
    expect(at(checkIpd(ipd("| 1.1 | Login | 0.2 |  | [ ] |")))).toEqual([
      "docs/IPD.md:3 ipd-done-when",
    ]);
  });
});

const exists = (path: string): boolean => path === "tests/roles.test.ts";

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
      "| E1 | Empty cart | Pay is disabled | `<test file>` |\n| E2 | Expired card | Retry asked |  |\n| E3 | Two tabs | One order | `tests/roles.test.ts` |\n| E4 | Offline | Queue the order | — |"
    );
    expect(untestedSpecRows(text)).toEqual([
      "E1 has no test file",
      "E2 has no test file",
      "E4 has no test file",
    ]);
    expect(
      untestedSpecRows("## 6b. Edge cases\nAn empty cart disables Pay.\n")
    ).toEqual([]);
  });
});

describe("checkProject", () => {
  test("passes a project with no docs", () => {
    expect(checkProject(tree())).toEqual([]);
  });

  test("passes the fresh templates", () => {
    const root = tree();
    cpSync(
      nodePath.join(KIT_ROOT, "templates", "docs"),
      nodePath.join(root, "docs"),
      {
        recursive: true,
      }
    );
    cpSync(
      nodePath.join(KIT_ROOT, "templates", "CLAUDE.md"),
      nodePath.join(root, "CLAUDE.md")
    );
    expect(checkProject(root)).toEqual([]);
  });

  test("reads workspace package.json files", () => {
    const root = tree();
    mkdirSync(nodePath.join(root, "apps", "web"), { recursive: true });
    writeFileSync(
      nodePath.join(root, "package.json"),
      JSON.stringify({ dependencies: { a: "1.0.0" } })
    );
    writeFileSync(
      nodePath.join(root, "apps/web/package.json"),
      JSON.stringify({ dependencies: { b: "^1.0.0" } })
    );
    expect(checkProject(root).map((v) => `${v.file}: ${v.message}`)).toEqual([
      'apps/web/package.json: b "^1.0.0" is not an exact version',
    ]);
  });
});

const entries = (n: number): string => `# Lessons\n${"- a lesson\n".repeat(n)}`;

describe("checkLessons (a capped list)", () => {
  test("20 entries pass; 21 fail and say to merge or promote", () => {
    expect(checkLessons(entries(20))).toEqual([]);
    const [found] = checkLessons(entries(21));
    expect(found?.rule).toBe("lessons-cap");
    expect(found?.message).toContain(
      "Merge entries, or promote one to a test or lint rule"
    );
  });
  test("checkProject reads docs/LESSONS.md and leaves DECISIONS and LESSONS out of the word budget", () => {
    const root = tree({
      "docs/PRD.md": "Size: small\n",
      "docs/LESSONS.md": entries(21),
      "docs/DECISIONS.md": `${"word ".repeat(9000)}\n`,
    });
    expect(at(checkProject(root))).toEqual(["docs/LESSONS.md:1 lessons-cap"]);
  });
});

const sizeRows = (files: Record<string, string>): string[] =>
  at(checkProject(tree({ "docs/PRD.md": "Size: small\n", ...files }))).filter(
    (row) => row.endsWith("docs-size")
  );

describe("checkDocsSize", () => {
  test("a small project over 4000 words fails", () => {
    expect(
      checkDocsSize("Size: small", {
        "docs/PRD.md": 3000,
        "docs/TRD.md": 1500,
      })[0]?.rule
    ).toBe("docs-size");
    expect(
      checkDocsSize("Size: small", { "docs/PRD.md": 3000, "docs/TRD.md": 1000 })
    ).toEqual([]);
  });
  test("large has a 24000-word budget; a missing size fails", () => {
    expect(checkDocsSize("Size: large", { "docs/PRD.md": 24_000 })).toEqual([]);
    expect(
      checkDocsSize("Size: large", { "docs/PRD.md": 24_001 })[0]?.rule
    ).toBe("docs-size");
    expect(checkDocsSize("# PRD", {})[0]?.rule).toBe("docs-size");
  });
  test("IPD and VERIFICATION table rows are ledgers; their prose counts", () => {
    const rows = `| # | Task |\n|---|---|\n${"| 1 | word word word |\n".repeat(3000)}`;
    expect(
      sizeRows({ "docs/IPD.md": rows, "docs/VERIFICATION.md": rows })
    ).toEqual([]);
    expect(sizeRows({ "docs/IPD.md": `${"word ".repeat(4100)}\n` })).toEqual([
      "docs/PRD.md:1 docs-size",
    ]);
  });
});
