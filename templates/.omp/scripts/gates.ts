import { mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { decisionIds, tables, untestedSpecRows } from "./docs-check";
import { carryRule } from "./gate-carry";
import { SENSITIVE_WORDS } from "./sensitive-words";
import { showAt, smallScreenChange } from "./small-diff";

export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py)$/u;

export const UI_FILE = /\.(?:tsx|jsx|css|html|vue|svelte)$/u;

const PRODUCT_ROOT = /(?:^|\/)(?:src|app|pages|components|lib|server|api)\//u;

const TEST_FILE =
  /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:tests?|__tests__|e2e)\/|(?:^|\/)test_[^/]*\.py$|_test\.py$/u;

const DESIGN_DRAFT = /(?:^|\/)design\//u;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** The kit's lint and format configs: pinned in the kit lock, replaced only by init-project.ts, never run by the gates job. */
export const KIT_CONFIGS = [
  "oxlint.config.ts",
  "oxlint.kit.ts",
  "oxlint.presets.ts",
  "oxlint.project.ts",
  "oxfmt.config.ts",
];

export const EVIDENCE_DIR = ".omp/evidence";

export const GATE_EVIDENCE_DIR = "evidence/";

const RECORDED_EVIDENCE = [
  `:!${EVIDENCE_DIR}`,
  `:!${GATE_EVIDENCE_DIR}`,
  ":!docs/VERIFICATION.md",
];

const LOCKED_KIT_FILES = [
  ":!.omp/hooks",
  ":!.omp/scripts",
  ":!.omp/kit-lock.json",
];

export const REVIEWED_PATHS = [".", ...RECORDED_EVIDENCE, ...LOCKED_KIT_FILES];

const VERIFICATION = "docs/VERIFICATION.md";

const DECISIONS = "docs/DECISIONS.md";

const PRD = "docs/PRD.md";

export const KINDS = ["review", "ui", "security", "verify"] as const;

export type Kind = (typeof KINDS)[number];

export const REVIEW_AGENT: Record<Kind, string> = {
  review: "thermo-nuclear-code-quality-review",
  ui: "interface-reviewer",
  security: "security-auditor",
  verify: "verifier",
};

export const KIND_OF_AGENT: ReadonlyMap<string, Kind> = new Map(
  KINDS.map((kind) => [REVIEW_AGENT[kind], kind])
);

const EVIDENCE_NAME = new RegExp(
  String.raw`^${EVIDENCE_DIR}/(${KINDS.join("|")})-([0-9a-f]{40})$`,
  "u"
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

export type Exec = (
  cmd: string,
  args: string[]
) => Promise<{ code: number; stdout: string }>;

export type PrKind = "release" | "feature" | "wrong-base";

export type Pr = { kind: PrKind; base: string; branch: string; head: string };

const shipped = (file: string): boolean =>
  (CODE_FILE.test(file) || UI_FILE.test(file)) && !TEST_FILE.test(file);

const productCode = (file: string): boolean =>
  shipped(file) && PRODUCT_ROOT.test(file) && !DESIGN_DRAFT.test(file);

const sensitive = (file: string): boolean =>
  [
    file,
    file.replaceAll(/(?<lower>[a-z0-9])(?<upper>[A-Z])/gu, "$<lower> $<upper>"),
  ]
    .flatMap((text) => text.toLowerCase().split(/[^a-z0-9]+/u))
    .some(
      (word) =>
        SENSITIVE_WORDS.has(word) || /^(?:authenticat|authoriz)/u.test(word)
    );

// The kit's own hooks and gate scripts: a change there can disable the checks it is judged by.
const KIT_CONTROL = /(?:^|\/)\.omp\/(?:hooks|scripts)\//u;

const DOCS = /^(?:docs\/.*\.(?:md|mdx|txt)|[^/]+\.md)$/u;

/** A diff that touches a sensitive area or the kit's own guards: the security review applies. */
export const risky = (files: string[]): boolean =>
  files.some(
    (file) => shipped(file) && (sensitive(file) || KIT_CONTROL.test(file))
  );

/** Every path is a .md, .mdx or .txt file under docs/, or a *.md file at the repo root (DOCS); an empty list counts as docs-only. */
export const docsOnly = (files: string[]): boolean =>
  files.every((file) => DOCS.test(file));

/** The reviews a diff needs, and the verdicts a later change voids: each review whose area it touches. */
export const requiredKinds = (files: string[]): Kind[] => {
  // verify is not a branch review: the release gate asks for it (releaseProblems).
  const needs: Record<Kind, boolean> = {
    review: files.some((file) => CODE_FILE.test(file) || UI_FILE.test(file)),
    ui: files.some((file) => productCode(file) && UI_FILE.test(file)),
    security: risky(files),
    verify: false,
  };
  return KINDS.filter((kind) => needs[kind]);
};

export const git = async (exec: Exec, args: string[]): Promise<string> => {
  const result = await exec("git", args);
  if (result.code !== 0) {
    throw new Error(`git ${args.join(" ")} exited ${result.code}`);
  }
  return result.stdout;
};

export const lines = (text: string): string[] =>
  text.split("\n").filter((line) => line !== "");

// Both paths of a move: a file moved out of a sensitive folder still needs that folder's review.
const diffOf = async (exec: Exec, range: string): Promise<string[]> =>
  lines(
    await git(exec, [
      "diff",
      "--name-only",
      "--no-renames",
      range,
      "--",
      ...REVIEWED_PATHS,
    ])
  );

export const branchDiff = async (
  exec: Exec,
  base: string,
  head: string
): Promise<string[]> => diffOf(exec, `${base}...${head}`);

/** The empty file whose name records a clean verdict of the kind's agent on commit `reviewed`. */
export const evidenceFile = (kind: Kind, reviewed: string): string =>
  `${EVIDENCE_DIR}/${kind}-${reviewed}`;

export const writeEvidence = (
  root: string,
  kind: Kind,
  reviewed: string
): void => {
  mkdirSync(nodePath.join(root, EVIDENCE_DIR), { recursive: true });
  writeFileSync(nodePath.join(root, evidenceFile(kind, reviewed)), "");
};

/** Each kind the diff needs without a clean-verdict evidence file added on this branch (any commit of it). */
export const evidenceProblems = async (
  exec: Exec,
  base: string,
  head: string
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
  const reviewed = new Set(
    lines(listed).flatMap((file) => EVIDENCE_NAME.exec(file)?.[1] ?? [])
  );
  const small = await smallScreenChange(
    exec,
    `${base}...${head}`,
    diff,
    (file) => productCode(file) && UI_FILE.test(file)
  );
  return requiredKinds(diff)
    .filter((kind) => !(kind === "ui" && small))
    .filter((kind) => !reviewed.has(kind))
    .map(
      (kind) =>
        `${kind}: no clean ${REVIEW_AGENT[kind]} verdict on this branch; spawn ${REVIEW_AGENT[kind]}, then commit its file: git add ${EVIDENCE_DIR} && git commit -m "chore: record ${kind} verdict"`
    );
};

type GateRow = { gate: string; date: string; result: string; evidence: string };

const gateRows = (verification: string): GateRow[] =>
  tables(verification)
    .filter(
      ({ header }) => header.includes("Gate") && header.includes("Result")
    )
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
      })
    );

/** What a gate row may cite: evidence files that count, the reports a `carried` row may reuse, the DECISIONS ids, and the earliest date that counts. */
export type GateSources = {
  evidence: (path: string) => boolean;
  carried: (gate: string, path: string) => boolean;
  decisions: Set<string>;
  since: string;
};

export const gatePassed = (
  verification: string,
  gate: string,
  sources: GateSources
): boolean =>
  gateRows(verification).some(
    (row) =>
      row.gate === gate.toLowerCase() &&
      ISO_DATE.test(row.date) &&
      row.date >= sources.since &&
      ((row.result === "pass" && sources.evidence(row.evidence)) ||
        (row.result === "carried" && sources.carried(row.gate, row.evidence)) ||
        (row.result === "n/a" && sources.decisions.has(row.evidence)))
  );

export const assumedClaims = (verification: string): string[] =>
  tables(verification)
    .filter(
      ({ header }) => header.includes("Claim") && header.includes("Status")
    )
    .flatMap(({ header, rows }) =>
      rows.flatMap(({ cells }) =>
        (cells[header.indexOf("Status")] ?? "").replaceAll("*", "").trim() ===
        "Assumed"
          ? [cells[header.indexOf("Claim")] ?? ""]
          : []
      )
    );

const gateEvidence = (path: string): boolean =>
  path.startsWith(GATE_EVIDENCE_DIR) && !path.split("/").includes("..");

const recorded = (file: string): boolean =>
  file.startsWith(`${EVIDENCE_DIR}/`) || gateEvidence(file);

/** A verify evidence file whose commit is an ancestor of `head`, with no code change since (recorded evidence and docs aside). */
const verifiedCode = async (
  exec: Exec,
  head: string,
  files: Set<string>
): Promise<boolean> => {
  const shas = [...files].flatMap((file) => {
    const [, kind, sha] = EVIDENCE_NAME.exec(file) ?? [];
    return kind === "verify" && sha !== undefined ? [sha] : [];
  });
  const clean = await Promise.all(
    shas.map(async (sha) => {
      const ancestor = await exec("git", [
        "merge-base",
        "--is-ancestor",
        sha,
        head,
      ]);
      if (ancestor.code !== 0) {
        return false;
      }
      const since = await exec("git", [
        "diff",
        "--name-only",
        "--no-renames",
        sha,
        head,
      ]);
      return (
        since.code === 0 &&
        docsOnly(lines(since.stdout).filter((file) => !recorded(file)))
      );
    })
  );
  return clean.some(Boolean);
};

const verifyProblems = async (
  exec: Exec,
  head: string,
  files: Set<string>,
  changed: string[]
): Promise<string[]> =>
  docsOnly(changed) || (await verifiedCode(exec, head, files))
    ? []
    : [
        `verify: no clean verifier verdict on this release's code; spawn verifier on the release head, then commit ${EVIDENCE_DIR}/`,
      ];

/**
 * Every phase gate recorded since the newest tag (a row dated on or after it whose evidence changed since it),
 * and no Assumed claim, all read from the commit at `head`.
 */
export const releaseProblems = async (
  exec: Exec,
  head: string
): Promise<string[]> => {
  const newest = await git(exec, [
    "for-each-ref",
    "--sort=-creatordate",
    "--count=1",
    "--format=%(refname:short) %(creatordate:short)",
    "refs/tags/v*",
  ]);
  const [tag = "", since = ""] = newest.trim().split(" ");
  const [verification, decisions, prd, counted, touched, present] =
    await Promise.all([
      showAt(exec, head, VERIFICATION),
      showAt(exec, head, DECISIONS),
      showAt(exec, head, PRD),
      tag === ""
        ? git(exec, ["ls-tree", "-r", "--name-only", head])
        : git(exec, [
            "diff",
            "--name-only",
            "--no-renames",
            "--diff-filter=d",
            tag,
            head,
          ]),
      tag === ""
        ? git(exec, ["ls-tree", "-r", "--name-only", head])
        : git(exec, ["diff", "--name-only", "--no-renames", tag, head]),
      git(exec, ["ls-tree", "-r", "--name-only", head]),
    ]);
  const files = new Set(lines(counted));
  // Deleted files count as change: a deletion-only release ships different code.
  const changed = lines(touched).filter((file) => !recorded(file));
  const verify = await verifyProblems(exec, head, files, changed);
  const sources: GateSources = {
    evidence: (path) => gateEvidence(path) && files.has(path),
    carried: carryRule({
      tagged: tag !== "",
      changed,
      atHead: new Set(lines(present)),
      // stricter than TEST_FILE: a `tests/` folder inside src/ or public/ can be a real page
      test: (file) =>
        /\.(?:test|spec)\.[cm]?[jt]sx?$|^(?:tests?|__tests__|e2e)\//u.test(
          file
        ),
      gateEvidence,
    }),
    decisions: decisionIds(decisions),
    since,
  };
  return [
    ...verify,
    ...PHASE_GATES.flatMap((gate) =>
      gatePassed(verification, gate, sources)
        ? []
        : [
            `${gate}: no \`pass\` (\`carried\`, or DECISIONS-backed \`n/a\`) row recorded since the last release`,
          ]
    ),
    ...assumedClaims(verification).map((claim) => `Assumed claim: ${claim}`),
    ...untestedSpecRows(prd).map((row) => `PRD rule or edge case ${row}`),
  ];
};

/** `origin/<name>` when the remote branch exists (what a PR merges into), else a local `<name>`, else undefined. */
export const resolveRef = async (
  exec: Exec,
  name: string
): Promise<string | undefined> => {
  const [remote, local] = await Promise.all([
    exec("git", [
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/remotes/origin/${name}`,
    ]),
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
export const prKind = async (
  exec: Exec,
  base: string,
  branch: string
): Promise<PrKind> => {
  if (!/(?:^|\/)main$/u.test(base)) {
    return "feature";
  }
  if (branch === "staging") {
    return "release";
  }
  if (branch.startsWith("fix/")) {
    return "feature";
  }
  return (await resolveRef(exec, "staging")) === undefined
    ? "feature"
    : "wrong-base";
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
  return evidenceProblems(exec, pr.base, pr.head);
};

const spawnExec: Exec = async (cmd, args) => {
  const proc = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "ignore" });
  const stdout = await new Response(proc.stdout).text();
  return { code: await proc.exited, stdout };
};

if (import.meta.main) {
  const [base, branch, head] = process.argv.slice(2);
  if (base === undefined || branch === undefined || head === undefined) {
    throw new Error(
      "usage: bun .omp/scripts/gates.ts <base ref> <head branch> <head sha>"
    );
  }
  const kind = await prKind(spawnExec, base, branch);
  const problems = await prProblems(spawnExec, { kind, base, branch, head });
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
}
