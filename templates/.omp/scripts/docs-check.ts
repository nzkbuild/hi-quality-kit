// Doc and pin rules a machine can check: exact versions, append-only DECISIONS, D-ids that resolve,
// PRD open questions with a default and an answer-by, IPD tasks with a Done when, CAPABILITIES tests that exist.
// Run from the project root: bun .omp/scripts/docs-check.ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isObj } from "./json";
import type { Obj } from "./json";

export type Violation = { file: string; line: number; rule: string; message: string };
type Row = { cells: string[]; line: number };
type Table = { header: string[]; rows: Row[] };

const DECISIONS = "docs/DECISIONS.md";
const EXACT = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/iu;
const LOCAL = /^(?:workspace|file|link|catalog):/u;
const NPM_ALIAS = /^npm:(?:@[^/@]+\/)?[^@]+@(.+)$/u;
const GIT_SHA =
  /^(?:git\+[a-z]+:|git:|github:|gitlab:|bitbucket:|https?:|ssh:)?[^#\s]+#[\da-f]{7,40}$/iu;
const D_ROW = /^\|\s*(D\d+)\s*\|/u;
const BLANK = /^(?:[-–—]?|`?<[^>]*>`?)$/u;

const lines = (text: string): string[] => text.split(/\r?\n/u);
const blank = (cell: string | undefined): boolean => cell === undefined || BLANK.test(cell);
const record = (value: unknown): Obj => (isObj(value) ? value : {});

/** Exact semver, a local or catalog reference, an npm alias to an exact version, or a git URL pinned to a commit. */
export const exactSpec = (spec: string): boolean => {
  const alias = NPM_ALIAS.exec(spec);
  if (alias !== null) {
    return EXACT.test(alias[1] ?? "");
  }
  return EXACT.test(spec) || LOCAL.test(spec) || GIT_SHA.test(spec);
};

export const checkVersions = (file: string, text: string): Violation[] => {
  const pkg = record(JSON.parse(text));
  const workspaces = record(pkg["workspaces"]);
  const groups = [
    pkg["dependencies"],
    pkg["devDependencies"],
    pkg["optionalDependencies"],
    pkg["catalog"],
    workspaces["catalog"],
    ...Object.values(record(pkg["catalogs"])),
    ...Object.values(record(workspaces["catalogs"])),
  ];
  const textLines = lines(text);
  return groups.flatMap((group) =>
    Object.entries(record(group))
      .filter(([, spec]) => typeof spec !== "string" || !exactSpec(spec))
      .map(([name, spec]) => ({
        file,
        line: Math.max(1, textLines.findIndex((line) => line.includes(`"${name}"`)) + 1),
        rule: "exact-version",
        message: `${name} ${JSON.stringify(spec)} is not an exact version`,
      })),
  );
};

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/u, "")
    .replace(/\|$/u, "")
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim());

/** Markdown tables: header cells and data rows with 1-based line numbers. */
export const tables = (text: string): Table[] => {
  const found: Table[] = [];
  let current: Table | undefined;
  for (const [index, line] of lines(text).entries()) {
    if (!line.trimStart().startsWith("|")) {
      current = undefined;
    } else if (current === undefined) {
      current = { header: splitRow(line), rows: [] };
      found.push(current);
    } else if (current.rows.length > 0 || !/^[\s|:-]+$/u.test(line)) {
      current.rows.push({ cells: splitRow(line), line: index + 1 });
    }
  }
  return found;
};

const column = (table: Table, name: RegExp): number =>
  table.header.findIndex((cell) => name.test(cell));

/** Rows present at the base must stay byte-identical and in order; new rows go after them. */
export const checkDecisionsAppendOnly = (base: string, now: string): Violation[] => {
  const baseRows = lines(base).filter((line) => D_ROW.test(line));
  const nowRows = lines(now)
    .map((text, index) => ({ text, line: index + 1 }))
    .filter((row) => D_ROW.test(row.text));
  const changed = baseRows.findIndex((row, index) => nowRows[index]?.text !== row);
  if (changed === -1) {
    return [];
  }
  const id = D_ROW.exec(baseRows[changed] ?? "")?.[1] ?? "a row";
  return [
    {
      file: DECISIONS,
      line: nowRows[changed]?.line ?? 1,
      rule: "decisions-append-only",
      message: `${id} was edited, moved or removed; never edit a row, add one that supersedes it`,
    },
  ];
};

export const decisionIds = (text: string): Set<string> =>
  new Set(
    lines(text)
      .map((line) => D_ROW.exec(line)?.[1])
      .filter((id): id is string => id !== undefined),
  );

export const checkDecisionRefs = (ids: Set<string>, file: string, text: string): Violation[] =>
  lines(text).flatMap((line, index) =>
    [...line.matchAll(/\bD\d+\b/gu)].flatMap((match) =>
      ids.has(match[0])
        ? []
        : [
            {
              file,
              line: index + 1,
              rule: "decision-ref",
              message: `${match[0]} has no row in ${DECISIONS}`,
            },
          ],
    ),
  );

export const checkPrd = (text: string): Violation[] =>
  tables(text).flatMap((table) => {
    const fallback = column(table, /^default/iu);
    const answerBy = column(table, /^answer by/iu);
    return table.rows
      .filter((row) => /^Q\d+$/u.test(row.cells[0] ?? ""))
      .filter((row) => blank(row.cells[fallback]) || blank(row.cells[answerBy]))
      .map((row) => ({
        file: "docs/PRD.md",
        line: row.line,
        rule: "prd-question",
        message: `${row.cells[0] ?? ""} needs a default and an answer-by`,
      }));
  });

/** Task tables start with a `#` column and have a `Task` column; the Progress table does not start with `#`. */
export const checkIpd = (text: string): Violation[] =>
  tables(text)
    .filter((table) => table.header[0] === "#" && column(table, /^task$/iu) !== -1)
    .flatMap((table) => {
      const doneWhen = column(table, /^done when$/iu);
      return table.rows
        .filter((row) => !blank(row.cells[0]) && blank(row.cells[doneWhen]))
        .map((row) => ({
          file: "docs/IPD.md",
          line: row.line,
          rule: "ipd-done-when",
          message: `task ${row.cells[0] ?? ""} has no Done when`,
        }));
    });

const PLACEHOLDER = /^`?<[^>]*>`?$/u;

const capabilityRow = (row: Row, cell: string, exists: (path: string) => boolean): string[] => {
  const name = row.cells[0] ?? "";
  // A cell holding only `<...>` is a template placeholder, not a claim about a test.
  if (PLACEHOLDER.test(cell)) {
    return [];
  }
  const refs = [...cell.matchAll(/`([^`]+)`/gu)].map((match) => match[1] ?? "");
  const paths = (refs.length === 0 ? [cell] : refs)
    .map((ref) => /[\w@./-]+\.[a-z]\w*/iu.exec(ref)?.[0])
    .filter((path): path is string => path !== undefined);
  if (paths.length === 0) {
    return [`${name} names no test file`];
  }
  return paths
    .filter((path) => !exists(path))
    .map((path) => `${name}: test file ${path} does not exist`);
};

const testColumnViolations =
  (file: string, rule: string) =>
  (text: string, exists: (path: string) => boolean): Violation[] =>
    tables(text).flatMap((table) => {
      const test = column(table, /^tests?$/iu);
      return test === -1
        ? []
        : table.rows.flatMap((row) =>
            capabilityRow(row, row.cells[test] ?? "", exists).map((message) => ({
              file,
              line: row.line,
              rule,
              message,
            })),
          );
    });

export const checkCapabilities = testColumnViolations("docs/CAPABILITIES.md", "capability-test");

export const checkPrdTests = testColumnViolations("docs/PRD.md", "prd-test");

/** PRD rules and edge cases whose Test cell is still empty or a `<…>` placeholder; a release waits for each. */
export const untestedSpecRows = (prd: string): string[] =>
  tables(prd).flatMap((table) => {
    const test = column(table, /^tests?$/iu);
    return test === -1
      ? []
      : table.rows
          .filter((row) => {
            const cell = (row.cells[test] ?? "").trim();
            return cell === "" || PLACEHOLDER.test(cell);
          })
          .map((row) => `${row.cells[0] ?? ""} has no test file`);
  });

const git = (root: string, args: string[]): string | undefined => {
  try {
    const proc = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
    return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
  } catch {
    return undefined; // git is not installed
  }
};

/** DECISIONS.md at DOCS_BASE, else at the merge-base with origin/staging, else at HEAD. */
const decisionsAtBase = (root: string): string | undefined => {
  const env = process.env["DOCS_BASE"];
  const base =
    env !== undefined && env !== ""
      ? env
      : (git(root, ["merge-base", "HEAD", "origin/staging"])?.trim() ?? "HEAD");
  return git(root, ["show", `${base}:./${DECISIONS}`]);
};

const listDir = (root: string, dir: string): string[] =>
  existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : [];

// Docs are sized to the project's risk (METHOD §3): `Size: small|medium|large` in PRD.md sets a word budget for
// docs/*.md (LINT.md, copied from the kit, is not counted). A placeholder size is a fresh template: skipped.
const BUDGET = new Map([
  ["small", 4000],
  ["medium", 12_000],
]);

export const checkDocsSize = (prd: string, words: Record<string, number>): Violation[] => {
  const size = /^Size:\s*(\w+)/mu.exec(prd)?.[1]?.toLowerCase();
  if (size === undefined) {
    return [
      {
        file: "docs/PRD.md",
        line: 1,
        rule: "docs-size",
        message: "declare `Size: small`, `medium` or `large` (METHOD §3)",
      },
    ];
  }
  const budget = BUDGET.get(size);
  const total = Object.entries(words)
    .filter(([file]) => file !== "docs/LINT.md")
    .reduce((sum, [, count]) => sum + count, 0);
  if (budget === undefined || total <= budget) {
    return [];
  }
  return [
    {
      file: "docs",
      line: 0,
      rule: "docs-size",
      message: `${total} words for a ${size} project; the budget is ${budget}. Cut docs this size does not need (METHOD §3).`,
    },
  ];
};

export const checkProject = (root: string): Violation[] => {
  const read = (path: string): string | undefined =>
    existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined;
  const on = (path: string, check: (text: string) => Violation[]): Violation[] => {
    const text = read(path);
    return text === undefined ? [] : check(text);
  };
  const packages = [
    "package.json",
    ...["apps", "packages"].flatMap((dir) =>
      listDir(root, dir).map((name) => `${dir}/${name}/package.json`),
    ),
  ];
  const docs = listDir(root, "docs")
    .filter((name) => name.endsWith(".md"))
    .map((name) => `docs/${name}`);
  const ids = decisionIds(read(DECISIONS) ?? "");
  return [
    ...packages.flatMap((path) => on(path, (text) => checkVersions(path, text))),
    ...on(DECISIONS, (now) => {
      const base = decisionsAtBase(root);
      return base === undefined ? [] : checkDecisionsAppendOnly(base, now);
    }),
    ...[...docs, "CLAUDE.md"].flatMap((path) =>
      on(path, (text) => checkDecisionRefs(ids, path, text)),
    ),
    ...on("docs/PRD.md", checkPrd),
    ...on("docs/PRD.md", (prd) =>
      /^Size:\s*</mu.test(prd)
        ? []
        : checkDocsSize(
            prd,
            Object.fromEntries(
              docs.map((path) => [path, (read(path) ?? "").split(/\s+/u).filter(Boolean).length]),
            ),
          ),
    ),
    ...on("docs/IPD.md", checkIpd),
    ...on("docs/CAPABILITIES.md", (text) =>
      checkCapabilities(text, (path) => existsSync(join(root, path))),
    ),
    ...on("docs/PRD.md", (text) => checkPrdTests(text, (path) => existsSync(join(root, path)))),
  ];
};

if (import.meta.main) {
  const violations = checkProject(process.cwd());
  for (const { file, line, rule, message } of violations) {
    console.error(`${file}:${line}: ${rule}: ${message}`);
  }
  process.exitCode = violations.length === 0 ? 0 : 1;
}
