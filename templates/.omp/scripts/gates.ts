import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { decisionIds, tables } from "./docs-check";
import { isObj } from "./gate-ratchet";

export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py)$/u;
export const UI_FILE = /\.(?:tsx|jsx|css|html|vue|svelte)$/u;
const PRODUCT_CODE = /(?:^|\/)src\//u;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:tests?|__tests__|e2e)\//u;
const DESIGN_DRAFT = /(?:^|\/)design\//u;
const SENSITIVE_WORDS = new Set([
  "auth",
  "authn",
  "authz",
  "oauth",
  "login",
  "logout",
  "signin",
  "signup",
  "session",
  "sessions",
  "password",
  "passwords",
  "token",
  "tokens",
  "jwt",
  "secret",
  "secrets",
  "apikey",
  "crypto",
  "csrf",
  "permission",
  "permissions",
  "role",
  "roles",
  "rbac",
  "acl",
  "admin",
  "pay",
  "payment",
  "payments",
  "payout",
  "payouts",
  "billing",
  "checkout",
  "invoice",
  "invoices",
  "refund",
  "refunds",
  "stripe",
  "webhook",
  "webhooks",
  "wallet",
]);
// A comment on a line, after a space, `{` or the line start, once string literals are blanked.
const STRING = /(["'`])(?:\\.|(?!\1).)*\1/gu;
const JS_COMMENT = /(?:^|[\s{])(\/\/.*|\/\*.*)$/u;
const PY_COMMENT = /(?:^|\s)(#.*)$/u;

export const lineComment = (line: string, python: boolean): string | undefined =>
  (python ? PY_COMMENT : JS_COMMENT).exec(line.replaceAll(STRING, '""'))?.[1];

const patchAddsComment = (patch: string): boolean => {
  let python = false;
  return patch.split("\n").some((line) => {
    if (line.startsWith("+++ ")) {
      python = line.endsWith(".py");
      return false;
    }
    return line.startsWith("+") && lineComment(line.slice(1).trim(), python) !== undefined;
  });
};

export const EVIDENCE_DIR = ".omp/evidence";
const VERIFICATION = "docs/VERIFICATION.md";
export const KINDS = ["review", "verify", "ui", "security", "comments"] as const;
export type Kind = (typeof KINDS)[number];
export const REVIEW_AGENT: Record<Kind, string> = {
  review: "thermo-nuclear-code-quality-review",
  verify: "verify-driver",
  ui: "interface-reviewer",
  security: "security-auditor",
  comments: "comment-sicko",
};

export const PHASE_GATES = [
  "Docs audit",
  "Persona usability",
  "Accessibility",
  "Performance",
  "Copy",
  "Visual judge",
  "Honesty and trust",
  "Phase exit",
];

export type Exec = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;
export type Diff = { files: string[]; addsComment: boolean };

const SHA = /^[0-9a-f]{7,40}$/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

const productCode = (file: string): boolean =>
  (CODE_FILE.test(file) || UI_FILE.test(file)) &&
  PRODUCT_CODE.test(file) &&
  !TEST_FILE.test(file) &&
  !DESIGN_DRAFT.test(file);

const sensitive = (file: string): boolean =>
  [file, file.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")]
    .flatMap((text) => text.toLowerCase().split(/[^a-z0-9]+/u))
    .some((word) => SENSITIVE_WORDS.has(word) || /^(?:authenticat|authoriz)/u.test(word));

export const requiredKinds = ({ files, addsComment }: Diff): Kind[] => {
  const code = files.filter((file) => productCode(file));
  const needs: Record<Kind, boolean> = {
    review: files.length > 0,
    verify: code.length > 0,
    ui: code.some((file) => UI_FILE.test(file)),
    security: files.some((file) => sensitive(file)),
    comments: addsComment,
  };
  return KINDS.filter((kind) => needs[kind]);
};

const git = async (exec: Exec, args: string[]): Promise<string> => {
  const result = await exec("git", args);
  if (result.code !== 0) {
    throw new Error(`git ${args.join(" ")} exited ${result.code}`);
  }
  return result.stdout;
};

export const branchDiff = async (exec: Exec, base: string, head: string): Promise<Diff> => {
  const range = `${base}...${head}`;
  const names = await git(exec, ["diff", "--name-only", range, "--", ".", `:!${EVIDENCE_DIR}`]);
  const files = names.split("\n").filter((file) => file !== "");
  const code = files.filter((file) => CODE_FILE.test(file));
  const patch = code.length === 0 ? "" : await git(exec, ["diff", "-U0", range, "--", ...code]);
  return { files, addsComment: patchAddsComment(patch) };
};

export const evidenceFile = (kind: Kind, reviewed: string): string =>
  `${EVIDENCE_DIR}/${kind}-${reviewed}.json`;

export const writeEvidence = (root: string, kind: Kind, reviewed: string): void => {
  const file = join(root, evidenceFile(kind, reviewed));
  if (!existsSync(file)) {
    mkdirSync(join(root, EVIDENCE_DIR), { recursive: true });
    const record = { agent: REVIEW_AGENT[kind], reviewed };
    writeFileSync(file, `${JSON.stringify(record, undefined, 2)}\n`);
  }
};

const freshVerdict = async (
  exec: Exec,
  kind: Kind,
  file: string,
  head: string,
): Promise<boolean> => {
  const shown = await exec("git", ["show", `${head}:${file}`]);
  let record: unknown;
  try {
    record = JSON.parse(shown.stdout);
  } catch {
    return false;
  }
  const reviewed = isObj(record) ? record["reviewed"] : undefined;
  if (
    !isObj(record) ||
    record["agent"] !== REVIEW_AGENT[kind] ||
    typeof reviewed !== "string" ||
    !SHA.test(reviewed) ||
    file !== evidenceFile(kind, reviewed)
  ) {
    return false;
  }
  const unchanged = await exec("git", [
    "diff",
    "--quiet",
    reviewed,
    head,
    "--",
    ".",
    `:!${EVIDENCE_DIR}`,
  ]);
  return unchanged.code === 0;
};

export const evidenceProblems = async (
  exec: Exec,
  base: string,
  head: string,
): Promise<string[]> => {
  const [diff, listed] = await Promise.all([
    branchDiff(exec, base, head),
    git(exec, ["diff", "--name-only", "--diff-filter=A", `${base}...${head}`, "--", EVIDENCE_DIR]),
  ]);
  const kinds = requiredKinds(diff);
  const added = listed.split("\n").filter((file) => file !== "");
  const problems = await Promise.all(
    kinds.map(async (kind) => {
      const files = added.filter((file) => file.startsWith(`${EVIDENCE_DIR}/${kind}-`));
      const fresh = await Promise.all(files.map((file) => freshVerdict(exec, kind, file, head)));
      return fresh.includes(true)
        ? undefined
        : `${kind}: no clean ${REVIEW_AGENT[kind]} verdict on the committed code; spawn ${REVIEW_AGENT[kind]}, then commit ${EVIDENCE_DIR}/`;
    }),
  );
  return problems.filter((problem) => problem !== undefined);
};

type GateRow = { line: number; gate: string; date: string; result: string; evidence: string };

const gateRows = (verification: string): GateRow[] =>
  tables(verification)
    .filter(({ header }) => header.includes("Gate") && header.includes("Result"))
    .flatMap(({ header, rows }) =>
      rows.map(({ cells, line }) => {
        const cell = (name: string): string =>
          (cells[header.indexOf(name)] ?? "").replaceAll("`", "").trim();
        return {
          line,
          gate: cell("Gate").toLowerCase(),
          date: cell("Date"),
          result: cell("Result").toLowerCase(),
          evidence: cell("Evidence"),
        };
      }),
    );

export type GateSources = { exists: (path: string) => boolean; decisions: Set<string> };

/**
 * True when `gate` has a `pass` row naming an evidence file, or an `n/a` row naming a DECISIONS row, among the
 * rows `counts` accepts by line number (every row when undefined).
 */
export const gatePassed = (
  verification: string,
  gate: string,
  sources: GateSources,
  counts?: (line: number) => boolean,
): boolean =>
  gateRows(verification).some(
    (row) =>
      row.gate === gate.toLowerCase() &&
      ISO_DATE.test(row.date) &&
      (counts?.(row.line) ?? true) &&
      ((row.result === "pass" && row.evidence !== "" && sources.exists(row.evidence)) ||
        (row.result === "n/a" && sources.decisions.has(row.evidence))),
  );

export const assumedClaims = (verification: string): string[] =>
  tables(verification)
    .filter(({ header }) => header.includes("Claim") && header.includes("Status"))
    .flatMap(({ header, rows }) =>
      rows.flatMap(({ cells }) =>
        (cells[header.indexOf("Status")] ?? "").replaceAll("*", "").trim() === "Assumed"
          ? [cells[header.indexOf("Claim")] ?? ""]
          : [],
      ),
    );

const read = (root: string, file: string): string => {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

const sourcesAt = (root: string): GateSources => ({
  exists: (path) =>
    !isAbsolute(path) &&
    !path.split("/").includes("..") &&
    existsSync(join(root, path)) &&
    statSync(join(root, path)).isFile(),
  decisions: decisionIds(read(root, "docs/DECISIONS.md")),
});

export const specProblem = (root: string): string | undefined => {
  const missing = ["docs/PRD.md", "docs/IPD.md"].filter((file) => {
    const text = read(root, file);
    return text === "" || text.includes("<product>");
  });
  return missing.length === 0
    ? undefined
    : `${missing.join(" and ")} missing or still the template: product-spec writes the docs before any product code (METHOD §1 step 1).`;
};

export const designProblem = (root: string): string | undefined =>
  gatePassed(read(root, VERIFICATION), "Design gate", sourcesAt(root))
    ? undefined
    : "docs/VERIFICATION.md has no `pass` Design gate row with existing evidence: design and run the design gate before screen code (METHOD §4, §5).";

export const editProblem = (
  root: string,
  files: string[],
): { reason: string; skill: "product-spec" | "ux-ui" } | undefined => {
  const code = files.filter((file) => productCode(file));
  const spec = code.length === 0 ? undefined : specProblem(root);
  if (spec !== undefined) {
    return { reason: spec, skill: "product-spec" };
  }
  const design = code.some((file) => UI_FILE.test(file)) ? designProblem(root) : undefined;
  return design === undefined ? undefined : { reason: design, skill: "ux-ui" };
};

/** Line numbers, at `head`, of VERIFICATION.md lines added since the newest release tag; undefined before one. */
const linesSinceRelease = async (
  exec: Exec,
  head: string,
): Promise<ReadonlySet<number> | undefined> => {
  const newest = await git(exec, [
    "for-each-ref",
    "--sort=-creatordate",
    "--count=1",
    "--format=%(refname:short)",
    "refs/tags/v*",
  ]);
  const tag = newest.trim();
  if (tag === "") {
    return undefined;
  }
  const patch = await git(exec, ["diff", "-U0", tag, head, "--", VERIFICATION]);
  const added = new Set<number>();
  for (const [, start = "0", count = "1"] of patch.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gmu)) {
    for (let offset = 0; offset < Number(count); offset += 1) {
      added.add(Number(start) + offset);
    }
  }
  return added;
};

/** Every phase gate recorded since the newest tag and no Assumed claim, in the docs committed at `head`. */
export const releaseProblems = async (
  exec: Exec,
  root: string,
  head: string,
): Promise<string[]> => {
  const [shown, fresh] = await Promise.all([
    exec("git", ["show", `${head}:${VERIFICATION}`]),
    linesSinceRelease(exec, head),
  ]);
  const verification = shown.code === 0 ? shown.stdout : "";
  const sources = sourcesAt(root);
  const counts = fresh === undefined ? undefined : (line: number): boolean => fresh.has(line);
  return [
    ...PHASE_GATES.flatMap((gate) =>
      gatePassed(verification, gate, sources, counts)
        ? []
        : [`${gate}: no \`pass\` (or DECISIONS-backed \`n/a\`) row added since the last release`],
    ),
    ...assumedClaims(verification).map((claim) => `Assumed claim: ${claim}`),
  ];
};

export type PrKind = "release" | "feature" | "wrong-base";

/** Into main: staging is a release and fix/ a hotfix; any other branch goes to staging first, when it exists. */
export const prKind = async (exec: Exec, base: string, branch: string): Promise<PrKind> => {
  if (!/(?:^|\/)main$/u.test(base)) {
    return "feature";
  }
  if (branch === "staging") {
    return "release";
  }
  if (branch.startsWith("fix/")) {
    return "feature";
  }
  const [remote, local] = await Promise.all([
    exec("git", ["rev-parse", "--verify", "--quiet", "refs/remotes/origin/staging"]),
    exec("git", ["rev-parse", "--verify", "--quiet", "refs/heads/staging"]),
  ]);
  return remote.code === 0 || local.code === 0 ? "wrong-base" : "feature";
};

export const prProblems = async (
  exec: Exec,
  root: string,
  pr: { base: string; branch: string; head: string },
): Promise<{ kind: PrKind; problems: string[] }> => {
  const kind = await prKind(exec, pr.base, pr.branch);
  if (kind === "wrong-base") {
    return {
      kind,
      problems: [
        `${pr.branch}: PRs into main come from staging (a release) or fix/ (a hotfix); open this one into staging`,
      ],
    };
  }
  const problems =
    kind === "release"
      ? await releaseProblems(exec, root, pr.head)
      : await evidenceProblems(exec, pr.base, pr.head);
  return { kind, problems };
};

const spawnExec: Exec = async (cmd, args) => {
  const proc = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "ignore" });
  const stdout = await new Response(proc.stdout).text();
  return { code: await proc.exited, stdout };
};

if (import.meta.main) {
  const [base, branch, head] = process.argv.slice(2);
  if (base === undefined || branch === undefined || head === undefined) {
    throw new Error("usage: bun .omp/scripts/gates.ts <base ref> <head branch> <head sha>");
  }
  const { problems } = await prProblems(spawnExec, process.cwd(), { base, branch, head });
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
}
