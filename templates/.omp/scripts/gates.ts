import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decisionIds, tables, untestedSpecRows } from "./docs-check";
import { withoutGenerated } from "./generated";

export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py)$/u;
export const UI_FILE = /\.(?:tsx|jsx|css|html|vue|svelte)$/u;
const PRODUCT_ROOT = /(?:^|\/)(?:src|app|pages|components|lib|server|api)\//u;
const TEST_FILE =
  /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:tests?|__tests__|e2e)\/|(?:^|\/)test_[^/]*\.py$|_test\.py$/u;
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
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

export const PR_MAX_LINES = 400;
const NOT_LOCK_OR_KIT = [":!*.lock", ":!.omp"];
const SIZE_EXEMPT = [...NOT_LOCK_OR_KIT, ":(exclude,glob)**/migrations/meta/*_snapshot.json"];
// Files that are binary by type; any other file git counts as binary fails the size gate.
const BINARY_FILE =
  /(?:\.(?:png|jpe?g|gif|webp|avif|heic|bmp|tiff?|ico|icns|psd|woff2?|ttf|otf|eot|zip|gz|tgz|bz2|xz|7z|rar|tar|jar|pdf|docx|xlsx|wasm|glb|riv|lottie|sqlite|mp[34]|webm|mov|wav|ogg)|(?:^|\/)bun\.lockb)$/iu;
export const EVIDENCE_DIR = ".omp/evidence";
export const GATE_EVIDENCE_DIR = "evidence/";
const RECORDED_EVIDENCE = [`:!${EVIDENCE_DIR}`, `:!${GATE_EVIDENCE_DIR}`, ":!docs/VERIFICATION.md"];
const LOCKED_KIT_FILES = [
  ":!.omp/hooks",
  ":!.omp/scripts",
  ":!.omp/kit-lock.json",
  ":!.agents/rules",
];
export const REVIEWED_PATHS = [".", ...RECORDED_EVIDENCE, ...LOCKED_KIT_FILES];
const VERIFICATION = "docs/VERIFICATION.md";
const DECISIONS = "docs/DECISIONS.md";
const PRD = "docs/PRD.md";
export const KINDS = ["review", "ui", "security"] as const;
export type Kind = (typeof KINDS)[number];
export const REVIEW_AGENT: Record<Kind, string> = {
  review: "thermo-nuclear-code-quality-review",
  ui: "interface-reviewer",
  security: "security-auditor",
};
export const KIND_OF_AGENT: ReadonlyMap<string, Kind> = new Map(
  KINDS.map((kind) => [REVIEW_AGENT[kind], kind]),
);
const EVIDENCE_NAME = new RegExp(
  String.raw`^${EVIDENCE_DIR}/(${KINDS.join("|")})-([0-9a-f]{7,40})$`,
  "u",
);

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
export type PrKind = "release" | "feature" | "wrong-base";
export type Pr = { kind: PrKind; base: string; branch: string; head: string };

const shipped = (file: string): boolean =>
  (CODE_FILE.test(file) || UI_FILE.test(file)) && !TEST_FILE.test(file);

const productCode = (file: string): boolean =>
  shipped(file) && PRODUCT_ROOT.test(file) && !DESIGN_DRAFT.test(file);

export const testFile = (file: string): boolean => CODE_FILE.test(file) && TEST_FILE.test(file);

export const productLogic = (file: string): boolean =>
  productCode(file) && !UI_FILE.test(file) && !file.endsWith(".d.ts");

const sensitive = (file: string): boolean =>
  [file, file.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")]
    .flatMap((text) => text.toLowerCase().split(/[^a-z0-9]+/u))
    .some((word) => SENSITIVE_WORDS.has(word) || /^(?:authenticat|authoriz)/u.test(word));

/** The reviews a diff needs, and the verdicts a later change voids: each review whose area it touches. */
export const requiredKinds = (files: string[]): Kind[] => {
  const needs: Record<Kind, boolean> = {
    review: files.some((file) => CODE_FILE.test(file) || UI_FILE.test(file)),
    ui: files.some((file) => productCode(file) && UI_FILE.test(file)),
    security: files.some((file) => shipped(file) && sensitive(file)),
  };
  return KINDS.filter((kind) => needs[kind]);
};

/** Added lines in `git diff --numstat` output; binary files count 0. */
export const addedLines = (numstat: string): number =>
  numstat
    .split("\n")
    .map((line) => line.split("\t"))
    .reduce((sum, [added = ""]) => sum + (Number(added) || 0), 0);

export const git = async (exec: Exec, args: string[]): Promise<string> => {
  const result = await exec("git", args);
  if (result.code !== 0) {
    throw new Error(`git ${args.join(" ")} exited ${result.code}`);
  }
  return result.stdout;
};

export const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");

// Both paths of a move: a file moved out of a sensitive folder still needs that folder's review.
const diffOf = async (exec: Exec, range: string): Promise<string[]> =>
  lines(await git(exec, ["diff", "--name-only", "--no-renames", range, "--", ...REVIEWED_PATHS]));

export const branchDiff = async (exec: Exec, base: string, head: string): Promise<string[]> =>
  diffOf(exec, `${base}...${head}`);

const verdictHolds = async (exec: Exec, kind: Kind, reviewed: string, head: string) => {
  const known = await exec("git", ["cat-file", "-e", `${reviewed}^{commit}`]);
  return (
    known.code === 0 && !requiredKinds(await diffOf(exec, `${reviewed}..${head}`)).includes(kind)
  );
};

/** Blocks a PR above PR_MAX_LINES added lines unless a DECISIONS row added on the branch names the branch. */
export const sizeGate = async (
  exec: Exec,
  pr: { base: string; branch: string; head: string },
): Promise<string | undefined> => {
  const { base, branch, head } = pr;
  // The base's .gitattributes, so the PR's own (`* -diff`) cannot turn its lines binary.
  const numstatOf = async (paths: string[]): Promise<string> =>
    git(exec, [
      `--attr-source=${base}`,
      "diff",
      "--numstat",
      `${base}...${head}`,
      "--",
      ".",
      ...paths,
    ]);
  // Generated files and snapshots skip the line count only: their content is still checked below.
  const [checked, counted, decisions] = await Promise.all([
    numstatOf(NOT_LOCK_OR_KIT),
    numstatOf(SIZE_EXEMPT).then(async (text) => withoutGenerated(exec, base, text)),
    git(exec, ["diff", `${base}...${head}`, "--", "docs/DECISIONS.md"]),
  ]);
  // A detached HEAD has no branch to name, so no row can approve it.
  const approved =
    branch !== "" &&
    branch !== "HEAD" &&
    decisions.split("\n").some((line) => line.startsWith("+|") && line.includes(`\`${branch}\``));
  // numstat prints `-` for a file git takes as binary; a NUL byte does that to any text file. A branch row
  // can approve an unlisted binary type, never a code or UI file: git and gitleaks skip binary text.
  const binary = checked.split("\n").flatMap((line) => {
    const [count, , file = ""] = line.split("\t");
    return count === "-" && !BINARY_FILE.test(file) ? [file] : [];
  });
  const binaryCode = binary.filter((file) => CODE_FILE.test(file) || UI_FILE.test(file));
  if (binaryCode.length > 0) {
    return `size: git counts ${binaryCode.join(", ")} as binary (a NUL byte?); code must be text. Remove the binary content.`;
  }
  if (binary.length > 0 && !approved) {
    return `size: git counts ${binary.join(", ")} as binary (a NUL byte?), so its added lines cannot be counted. Remove the binary content, or add a docs/DECISIONS.md row naming branch \`${branch}\` and why the file is binary.`;
  }
  const added = addedLines(counted);
  return added <= PR_MAX_LINES || approved
    ? undefined
    : `size: this PR adds ${added} lines against \`${base}\` (limit ${PR_MAX_LINES}, lock files and .omp/ not counted). Split it into smaller PRs, or add a docs/DECISIONS.md row naming branch \`${branch}\` and why it cannot be split.`;
};

/** An evidence kind: the current review kinds plus the two retired ones old projects' gates still ask for. */
export type EvidenceKind = Kind | "verify" | "comments";

/** The empty file whose name records a clean verdict of the kind's agent on commit `reviewed`. */
export const evidenceFile = (kind: EvidenceKind, reviewed: string): string =>
  `${EVIDENCE_DIR}/${kind}-${reviewed}`;

export const writeEvidence = (root: string, kind: EvidenceKind, reviewed: string): void => {
  mkdirSync(join(root, EVIDENCE_DIR), { recursive: true });
  writeFileSync(join(root, evidenceFile(kind, reviewed)), "");
};

/** Each kind the diff needs without an evidence file added on this branch whose area is unchanged since. */
export const evidenceProblems = async (
  exec: Exec,
  base: string,
  head: string,
): Promise<string[]> => {
  const [diff, listed] = await Promise.all([
    branchDiff(exec, base, head),
    // Evidence files are empty, so rename detection would pair a new one with a deleted one.
    git(exec, [
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=A",
      `${base}...${head}`,
      "--",
      EVIDENCE_DIR,
    ]),
  ]);
  const verdicts = lines(listed).flatMap((file) => {
    const [, kind = "", reviewed = ""] = EVIDENCE_NAME.exec(file) ?? [];
    return kind === "" ? [] : [{ kind, reviewed }];
  });
  const problems = await Promise.all(
    requiredKinds(diff).map(async (kind) => {
      const holds = await Promise.all(
        verdicts
          .filter((verdict) => verdict.kind === kind)
          .map(async ({ reviewed }) => verdictHolds(exec, kind, reviewed, head)),
      );
      return holds.includes(true)
        ? undefined
        : `${kind}: no clean ${REVIEW_AGENT[kind]} verdict on the committed code; spawn ${REVIEW_AGENT[kind]}, then commit ${EVIDENCE_DIR}/`;
    }),
  );
  return problems.filter((problem) => problem !== undefined);
};

type GateRow = { gate: string; date: string; result: string; evidence: string };

const gateRows = (verification: string): GateRow[] =>
  tables(verification)
    .filter(({ header }) => header.includes("Gate") && header.includes("Result"))
    .flatMap(({ header, rows }) =>
      rows.map(({ cells }) => {
        const cell = (name: string): string =>
          (cells[header.indexOf(name)] ?? "").replaceAll("`", "").trim();
        return {
          gate: cell("Gate").toLowerCase(),
          date: cell("Date"),
          result: cell("Result").toLowerCase(),
          evidence: cell("Evidence"),
        };
      }),
    );

/** What a gate row may cite: evidence files that count, the DECISIONS ids, and the earliest date that counts. */
export type GateSources = {
  evidence: (path: string) => boolean;
  decisions: Set<string>;
  since: string;
};

export const gatePassed = (verification: string, gate: string, sources: GateSources): boolean =>
  gateRows(verification).some(
    (row) =>
      row.gate === gate.toLowerCase() &&
      ISO_DATE.test(row.date) &&
      row.date >= sources.since &&
      ((row.result === "pass" && sources.evidence(row.evidence)) ||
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

export const read = (root: string, file: string): string => {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

const gateEvidence = (path: string): boolean =>
  path.startsWith(GATE_EVIDENCE_DIR) && !path.split("/").includes("..");

export const specProblem = (root: string): string | undefined => {
  const missing = ["docs/PRD.md", "docs/IPD.md"].filter((file) => {
    const text = read(root, file);
    return text === "" || text.includes("<product>");
  });
  return missing.length === 0
    ? undefined
    : `${missing.join(" and ")} missing or still the template: product-spec writes the docs before any product code (METHOD §1 step 1).`;
};

export const designProblem = (root: string): string | undefined => {
  const sources: GateSources = {
    evidence: (path) =>
      gateEvidence(path) && existsSync(join(root, path)) && statSync(join(root, path)).isFile(),
    decisions: new Set(),
    since: "",
  };
  return gatePassed(read(root, VERIFICATION), "Design gate", sources)
    ? undefined
    : "docs/VERIFICATION.md has no `pass` Design gate row with existing evidence: design and run the design gate before screen code (METHOD §4, §5).";
};

/** Why the docs or design gate holds an edit of these files, and which gate. */
export const editProblem = (
  root: string,
  files: string[],
): { reason: string; gate: "spec" | "design" } | undefined => {
  const code = files.filter((file) => productCode(file));
  const spec = code.length === 0 ? undefined : specProblem(root);
  if (spec !== undefined) {
    return { reason: spec, gate: "spec" };
  }
  const design = code.some((file) => UI_FILE.test(file) && !file.startsWith("packages/"))
    ? designProblem(root)
    : undefined;
  return design === undefined ? undefined : { reason: design, gate: "design" };
};

const showAt = async (exec: Exec, head: string, file: string): Promise<string> => {
  const shown = await exec("git", ["show", `${head}:${file}`]);
  return shown.code === 0 ? shown.stdout : "";
};

/**
 * Every phase gate recorded since the newest tag (a row dated on or after it whose evidence changed since it),
 * and no Assumed claim, all read from the commit at `head`.
 */
export const releaseProblems = async (exec: Exec, head: string): Promise<string[]> => {
  const newest = await git(exec, [
    "for-each-ref",
    "--sort=-creatordate",
    "--count=1",
    "--format=%(refname:short) %(creatordate:short)",
    "refs/tags/v*",
  ]);
  const [tag = "", since = ""] = newest.trim().split(" ");
  const [verification, decisions, prd, counted] = await Promise.all([
    showAt(exec, head, VERIFICATION),
    showAt(exec, head, DECISIONS),
    showAt(exec, head, PRD),
    tag === ""
      ? git(exec, ["ls-tree", "-r", "--name-only", head])
      : git(exec, ["diff", "--name-only", "--diff-filter=d", tag, head]),
  ]);
  const files = new Set(lines(counted));
  const sources: GateSources = {
    evidence: (path) => gateEvidence(path) && files.has(path),
    decisions: decisionIds(decisions),
    since,
  };
  return [
    ...PHASE_GATES.flatMap((gate) =>
      gatePassed(verification, gate, sources)
        ? []
        : [
            `${gate}: no \`pass\` (or DECISIONS-backed \`n/a\`) row recorded since the last release`,
          ],
    ),
    ...assumedClaims(verification).map((claim) => `Assumed claim: ${claim}`),
    ...untestedSpecRows(prd).map((row) => `PRD rule or edge case ${row}`),
  ];
};

/** `origin/<name>` when the remote branch exists (what a PR merges into), else a local `<name>`, else undefined. */
export const resolveRef = async (exec: Exec, name: string): Promise<string | undefined> => {
  const [remote, local] = await Promise.all([
    exec("git", ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${name}`]),
    exec("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`]),
  ]);
  if (remote.code === 0) {
    return `origin/${name}`;
  }
  return local.code === 0 ? name : undefined;
};

/** The ref task branches are measured against: staging, else main; undefined when neither exists. */
export const baseRef = async (exec: Exec): Promise<string | undefined> =>
  (await resolveRef(exec, "staging")) ?? (await resolveRef(exec, "main"));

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
  return (await resolveRef(exec, "staging")) === undefined ? "feature" : "wrong-base";
};

export const prProblems = async (exec: Exec, pr: Pr): Promise<string[]> => {
  if (pr.kind === "wrong-base") {
    return [
      `${pr.branch}: PRs into main come from staging (a release) or fix/ (a hotfix); open this one into staging`,
    ];
  }
  if (pr.kind === "release") {
    return releaseProblems(exec, pr.head);
  }
  const [oversize, missing] = await Promise.all([
    sizeGate(exec, pr),
    evidenceProblems(exec, pr.base, pr.head),
  ]);
  return oversize === undefined ? missing : [oversize, ...missing];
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
  const kind = await prKind(spawnExec, base, branch);
  const problems = await prProblems(spawnExec, { kind, base, branch, head });
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
}
