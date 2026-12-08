// Pipeline gates the skills hook and CI share (METHOD §1, §2, §5): docs before code, design before screens,
// a clean review agent verdict for each kind of change in a PR, and the phase gates before a release.
// CI: bun .omp/scripts/gates.ts evidence <base> <head>   |   bun .omp/scripts/gates.ts release <head>
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tables } from "./docs-check";

export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py)$/u;
export const UI_FILE = /\.(?:tsx|jsx|css|html|vue|svelte)$/u;
// Screens drawn as static HTML before the design gate (METHOD §4 step 8) are the design, not product code.
const DESIGN_DRAFT = /^design\//u;
// Paths that hold money, sign-in, permissions or secrets get a security review (METHOD §6).
const SENSITIVE =
  /(?:^|[/_.-])(?:auth|login|logout|signup|session|password|token|secret|crypto|permission|role|admin|payment|billing|checkout|invoice|refund|stripe|webhook)/iu;
const ADDED_COMMENT = /^\+(?!\+\+)\s*(?:\/\/|\/\*|# )/mu;

export const EVIDENCE_DIR = ".omp/evidence";
/** The review agent whose clean verdict each kind of change needs, recorded by the skills hook. */
export const EVIDENCE = {
  review: "thermo-nuclear-code-quality-review",
  verify: "verify-driver",
  ui: "interface-reviewer",
  security: "security-auditor",
  comments: "comment-sicko",
} as const;
export type Kind = keyof typeof EVIDENCE;
const KINDS: Kind[] = ["review", "verify", "ui", "security", "comments"];
const Evidence = z.object({ agent: z.string(), reviewed: z.string().regex(/^[0-9a-f]{7,40}$/u) });

/** Gates every release PR (staging into main) needs passed since the last tag (METHOD §5). */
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

/** Runs a command in the project; the hook passes OMP's `pi.exec`, the CLI `Bun.spawn`. */
export type Exec = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;

/** What a branch diff touches: changed files (evidence excluded) and whether it adds a comment line. */
export type Diff = { files: string[]; addsComment: boolean };

/** The kinds of review a diff needs: every PR gets the code review; the rest follow what it touches. */
export const requiredKinds = ({ files, addsComment }: Diff): Kind[] => {
  const code = files.filter((file) => CODE_FILE.test(file) && !DESIGN_DRAFT.test(file));
  const needs: Record<Kind, boolean> = {
    review: files.length > 0,
    verify: code.length > 0,
    ui: code.some((file) => UI_FILE.test(file)),
    security: files.some((file) => SENSITIVE.test(file)),
    comments: addsComment,
  };
  return KINDS.filter((kind) => needs[kind]);
};

export const branchDiff = async (exec: Exec, base: string, head: string): Promise<Diff> => {
  const range = `${base}...${head}`;
  const names = await exec("git", ["diff", "--name-only", range, "--", ".", `:!${EVIDENCE_DIR}`]);
  const files = names.stdout.split("\n").filter((file) => file !== "");
  const code = files.filter((file) => CODE_FILE.test(file));
  const patch =
    code.length === 0 ? undefined : await exec("git", ["diff", "-U0", range, "--", ...code]);
  return { files, addsComment: ADDED_COMMENT.test(patch?.stdout ?? "") };
};

/** Required kinds without a recorded clean verdict on the code at `head`; each line names the agent to spawn. */
export const evidenceProblems = async (
  exec: Exec,
  root: string,
  base: string,
  head: string,
): Promise<string[]> => {
  const kinds = requiredKinds(await branchDiff(exec, base, head));
  const problems = await Promise.all(
    kinds.map(async (kind) => {
      const agent = EVIDENCE[kind];
      const file = join(root, EVIDENCE_DIR, `${kind}.json`);
      if (!existsSync(file)) {
        return `${kind}: no clean ${agent} verdict recorded; spawn ${agent} on the committed HEAD`;
      }
      const { reviewed } = Evidence.parse(JSON.parse(readFileSync(file, "utf8")));
      const unchanged = await exec("git", [
        "diff",
        "--quiet",
        reviewed,
        head,
        "--",
        ".",
        `:!${EVIDENCE_DIR}`,
      ]);
      return unchanged.code === 0
        ? undefined
        : `${kind}: the ${agent} verdict covers ${reviewed}, and the code changed since; spawn ${agent} again`;
    }),
  );
  return problems.filter((problem) => problem !== undefined);
};

type GateRow = { gate: string; date: string; result: string; evidence: string };

/** Rows of the VERIFICATION.md stand-in gates table. */
const gateRows = (verification: string): GateRow[] =>
  tables(verification)
    .filter(({ header }) => header.includes("Gate") && header.includes("Result"))
    .flatMap(({ header, rows }) =>
      rows.map(({ cells }) => {
        const cell = (name: string): string =>
          (cells[header.indexOf(name)] ?? "").replaceAll("`", "").trim();
        return {
          gate: cell("Gate"),
          date: cell("Date"),
          result: cell("Result"),
          evidence: cell("Evidence"),
        };
      }),
    );

/** True when a `pass` row for `gate`, dated `since` or later, names evidence that exists. */
export const gatePassed = (
  verification: string,
  gate: string,
  since: string,
  exists: (path: string) => boolean,
): boolean =>
  gateRows(verification).some(
    (row) =>
      row.gate.toLowerCase() === gate.toLowerCase() &&
      row.result.toLowerCase() === "pass" &&
      row.date >= since &&
      row.evidence !== "" &&
      exists(row.evidence),
  );

/** Claims in VERIFICATION.md still marked Assumed. */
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

/** Docs before code (AGENTS.md §3.1): a filled PRD and IPD. */
export const specProblem = (root: string): string | undefined => {
  const missing = ["docs/PRD.md", "docs/IPD.md"].filter((file) => {
    const text = read(root, file);
    return text === "" || text.includes("<product>");
  });
  return missing.length === 0
    ? undefined
    : `${missing.join(" and ")} missing or still the template: product-spec writes the docs before any code (METHOD §1 step 1).`;
};

/** Design before screens (AGENTS.md §3.1): a passed Design gate row in VERIFICATION.md. */
export const designProblem = (root: string): string | undefined =>
  gatePassed(read(root, "docs/VERIFICATION.md"), "Design gate", "", (path) =>
    existsSync(join(root, path)),
  )
    ? undefined
    : "docs/VERIFICATION.md has no `pass` Design gate row with existing evidence: design and run the design gate before screen code (METHOD §4, §5).";

/** Why the docs or design gate holds an edit of these paths, and the skill that clears it. */
export const editProblem = (
  root: string,
  files: string[],
): { reason: string; skill: "product-spec" | "ux-ui" } | undefined => {
  const code = files.filter((file) => CODE_FILE.test(file) && !DESIGN_DRAFT.test(file));
  const spec = code.length === 0 ? undefined : specProblem(root);
  if (spec !== undefined) {
    return { reason: spec, skill: "product-spec" };
  }
  const design = code.some((file) => UI_FILE.test(file)) ? designProblem(root) : undefined;
  return design === undefined ? undefined : { reason: design, skill: "ux-ui" };
};

/** The date of the last release tag reachable from `head`, or "" before the first release. */
export const lastReleaseDate = async (exec: Exec, head: string): Promise<string> => {
  const tag = await exec("git", ["describe", "--tags", "--abbrev=0", head]);
  if (tag.code !== 0) {
    return "";
  }
  const date = await exec("git", ["log", "-1", "--format=%cs", tag.stdout.trim()]);
  return date.stdout.trim();
};

/** A release PR needs every phase gate passed since the last tag and no Assumed claim (METHOD §5). */
export const releaseProblems = (root: string, since: string): string[] => {
  const verification = read(root, "docs/VERIFICATION.md");
  const exists = (path: string): boolean => existsSync(join(root, path));
  return [
    ...PHASE_GATES.flatMap((gate) =>
      gatePassed(verification, gate, since, exists)
        ? []
        : [`${gate}: no \`pass\` row dated ${since || "any day"} or later with existing evidence`],
    ),
    ...assumedClaims(verification).map((claim) => `Assumed claim: ${claim}`),
  ];
};

const spawnExec: Exec = async (cmd, args) => {
  const proc = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "ignore" });
  const stdout = await new Response(proc.stdout).text();
  return { code: await proc.exited, stdout };
};

if (import.meta.main) {
  const exec = spawnExec;
  const [mode, first = "", second = "HEAD"] = process.argv.slice(2);
  if (!(mode === "release" || (mode === "evidence" && first !== ""))) {
    throw new Error("usage: gates.ts evidence <base> [head] | gates.ts release [head]");
  }
  const root = process.cwd();
  const problems =
    mode === "release"
      ? releaseProblems(root, await lastReleaseDate(exec, first || "HEAD"))
      : await evidenceProblems(exec, root, first, second);
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
}
