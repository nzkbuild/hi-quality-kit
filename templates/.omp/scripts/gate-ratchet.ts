// Gate ratchet: gate config may only get stricter. Compares each gate file with the base commit and fails when
// a lint rule is removed or demoted, an ignore or allowlist grows, a `check` step or CI/hook command is
// removed, a strict compiler option is turned off, a .omp/baseline.json entry grows, or a kit-managed file no
// longer matches .omp/kit-lock.json.
// A loosening passes only with a new docs/DECISIONS.md row naming the file whose Who column is `owner`.
// Base: GATE_BASE, else origin/$GITHUB_BASE_REF, else merge-base with origin/staging, else HEAD (HEAD^ when
// the tree is clean and HEAD is the base, so a push to staging checks its last commit). A set GATE_BASE or
// GITHUB_BASE_REF that does not resolve is an error: a missing base must not pass a loosening.
// Usage: bun .omp/scripts/gate-ratchet.ts
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isObj, parse } from "./json";
import type { Json, Obj } from "./json";
import { configLoosenings } from "./loosenings";
import type { RuleCategory } from "./loosenings";

/** The committed coverage floor (`.omp/coverage.json` `lines`, percent); no file means 0. */
export const floorOf = (text?: string): number => {
  const lines = text === undefined ? undefined : parse(text)["lines"];
  return typeof lines === "number" ? lines : 0;
};

/** A coverage floor lower than the base's floor. */
export const floorLowered = (base: string | undefined, now: string | undefined): string[] =>
  floorOf(now) < floorOf(base)
    ? [`coverage floor lowered from ${floorOf(base)}% to ${floorOf(now)}%`]
    : [];

/** Files whose sha256 differs from the lock (`{ "files": { "<path>": "<sha256>" } }`). */
export const lockMismatches = (lock: Obj, read: (path: string) => string | undefined): string[] => {
  const files = isObj(lock["files"]) ? lock["files"] : {};
  return Object.entries(files)
    .filter(([path, sum]) => {
      const text = read(path);
      return text === undefined || createHash("sha256").update(text).digest("hex") !== sum;
    })
    .map(([path]) => `kit-managed ${path} differs from .omp/kit-lock.json`);
};

/** Baseline entries (`{ file: { rule: count } }`) added or raised since the base; a deleted baseline is clean. */
export const baselineGrown = (base: Obj | undefined, now: Obj): string[] =>
  Object.entries(now).flatMap(([file, rules]) =>
    Object.entries(isObj(rules) ? rules : {})
      .filter(([rule, n]) => {
        const before = base === undefined ? undefined : base[file];
        const old = isObj(before) ? before[rule] : undefined;
        return typeof n === "number" && n > (typeof old === "number" ? old : 0);
      })
      .map(([rule, n]) => `baseline ${file} ${rule} raised to ${JSON.stringify(n)}`),
  );

/** `[from, to, rule]` keys of a dependency-cruiser known-violations list, with moved files renamed. */
export const knownEdges = (
  text: string | undefined,
  renames: Array<[string, string]> = [],
): string[] => {
  const to = new Map(renames);
  const path = (file: Json | undefined): Json | undefined =>
    typeof file === "string" ? (to.get(file) ?? file) : file;
  const list: unknown = JSON.parse(text ?? "[]");
  return (Array.isArray(list) ? list : []).map((edge: unknown) => {
    const { from, to: target, rule } = isObj(edge) ? edge : {};
    const name = isObj(rule) ? rule["name"] : undefined;
    return JSON.stringify([path(from), path(target), name]);
  });
};

/** Known dependency-cruiser edges absent at the base (moved files followed). */
export const knownEdgesAdded = (
  base: string | undefined,
  now: string,
  renames: Array<[string, string]> = [],
): string[] => {
  const old = new Set(knownEdges(base, renames));
  return knownEdges(now)
    .filter((edge) => !old.has(edge))
    .map((edge) => `known dependency violation added: ${edge}`);
};

const newRowsNaming = (base: string, now: string, file: string): string[] => {
  const old = new Set(base.split("\n"));
  return now
    .split("\n")
    .filter(
      (line) =>
        !old.has(line) &&
        /^\|\s*D?\d+\s*\|/u.test(line) &&
        line.includes(file.split("/").at(-1) ?? file),
    );
};

// Joined, so this kit file itself never carries the comment.
const ALLOW = ["gitleaks", "allow"].join(":");

/** Lines added since `base` that carry a gitleaks allow comment (it skips the secrets scan), read with the
 * base's attributes as text so a PR's `-diff` cannot hide them; `pinned` (kit-lock files) are skipped. */
export const allowsAdded = (
  runGit: (args: string[]) => string | undefined,
  base: string,
  pinned: string[],
): string[] => {
  const exclude = pinned.map((file) => `:(exclude)${file}`);
  const diff = runGit([`--attr-source=${base}`, "diff", "-a", "-U0", base, "--", ".", ...exclude]);
  let file = "";
  return (diff ?? "").split("\n").flatMap((line) => {
    if (line.startsWith("+++ ")) {
      file = line.slice("+++ b/".length);
      return [];
    }
    return line.startsWith("+") && line.includes(ALLOW)
      ? [`${file}: ${ALLOW} added: ${line.slice(1)}`]
      : [];
  });
};

/** True when a DECISIONS row new since base names the file and its last cell is `owner`. */
export const ownerApproved = (base: string, now: string, file: string): boolean =>
  newRowsNaming(base, now, file).some((line) => /\|\s*owner\s*\|\s*$/iu.test(line));

/** New DECISIONS rows (absent at base) that name the file, any Who. Covers kit upgrades the agent records. */
export const agentApproved = (base: string, now: string, file: string): boolean =>
  newRowsNaming(base, now, file).length > 0;

export type Gate = {
  file: string;
  base: string | undefined;
  now: string | undefined;
  renames?: Array<[string, string]>;
  category: RuleCategory;
};

/** Counts keyed by file, with each renamed file under its new path. */
export const renamed = (counts: Obj, renames: Array<[string, string]>): Obj => {
  const to = new Map(renames);
  return Object.fromEntries(
    Object.entries(counts).map(([file, rules]) => [to.get(file) ?? file, rules]),
  );
};

// A created package.json or tsconfig is judged against an empty one; any other created gate file counts.
const fileLoosenings = ({ file, base, now, category }: Gate): string[] => {
  if (now === undefined) {
    return base === undefined ? [] : [`${file} deleted`];
  }
  if (base !== undefined) {
    return configLoosenings(file, base, now, category);
  }
  return /(?:^|\/)(?:package|tsconfig[^/]*)\.json$/u.test(file)
    ? configLoosenings(file, "{}", now, category)
    : [`${file} created (direction cannot be checked)`];
};

export const loosenings = (gate: Gate): string[] => {
  if (gate.file === ".omp/coverage.json") {
    return floorLowered(gate.base, gate.now);
  }
  if (gate.file === ".omp/baseline.json" || gate.file === ".omp/jscpd-baseline.json") {
    return baselineGrown(
      gate.base === undefined ? undefined : renamed(parse(gate.base), gate.renames ?? []),
      parse(gate.now ?? "{}"),
    );
  }
  return gate.file === ".omp/depcruise-known.json"
    ? knownEdgesAdded(gate.base, gate.now ?? "[]", gate.renames ?? [])
    : fileLoosenings(gate);
};

const read = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, "utf8") : undefined;

const git = (args: string[]): string | undefined => {
  const proc = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
};

/** True when the working tree matches HEAD and has no untracked files; the index may be stale. */
export const treeClean = (runGit: (args: string[]) => string | undefined): boolean =>
  runGit(["diff", "--name-only", "HEAD", "--"]) === "" &&
  runGit(["ls-files", "--others", "--exclude-standard"]) === "";

/** `[old, new]` paths git sees as moved between `ref` and the working tree (staged moves included). */
export const gitRenames = (ref: string): Array<[string, string]> =>
  (git(["diff", "-M", "--name-status", "--diff-filter=R", ref]) ?? "")
    .split("\n")
    .flatMap((line): Array<[string, string]> => {
      const [, from, to] = line.split("\t");
      return from !== undefined && to !== undefined ? [[from, to]] : [];
    });

const cannotResolve = (ref: string): never => {
  console.error(
    `gate-ratchet: cannot resolve base ${ref}; fetch it (actions/checkout fetch-depth: 0) and run again.`,
  );
  process.exit(1);
};

const baseRef = (): string | undefined => {
  const explicit = process.env["GATE_BASE"];
  if (explicit !== undefined && explicit !== "") {
    if (git(["rev-parse", "--verify", `${explicit}^{commit}`]) === undefined) {
      cannotResolve(explicit);
    }
    return explicit;
  }
  const ci = process.env["GITHUB_BASE_REF"];
  if (ci !== undefined && ci !== "") {
    const merge = git(["merge-base", "HEAD", `origin/${ci}`])?.trim();
    if (merge === undefined) {
      cannotResolve(`origin/${ci}`);
    }
    return merge;
  }
  const head = git(["rev-parse", "HEAD"])?.trim();
  const merge = git(["merge-base", "HEAD", "origin/staging"])?.trim() ?? head;
  const clean = treeClean(git);
  return merge === head && clean ? (git(["rev-parse", "HEAD^"])?.trim() ?? head) : merge;
};

const NESTED_GATE =
  /^(?:apps|packages)\/[^/]+\/(?:package|tsconfig)\.json$|(?:^|\/)(?:\.gitattributes|\.oxlintrc\.json|\.env(?:\.(?:local|development|production|test)(?:\.local)?)?)$/u;

/** Gate files; `files` lists the tree at the base and now, so a deleted or created one still counts. */
export const gateFiles = (files: string[]): string[] => [
  ...new Set([
    ".oxlintrc.json",
    "package.json",
    "tsconfig.json",
    "tsconfig.base.json",
    "knip.json",
    ".jscpd.json",
    "lefthook.yml",
    ".dependency-cruiser.mjs",
    ".gitleaks.toml",
    ".gitleaksignore",
    "bunfig.toml",
    ...["vitest", "vite"].flatMap((tool) =>
      ["ts", "mts", "cts", "js", "mjs", "cjs"].map((ext) => `${tool}.config.${ext}`),
    ),
    ".oxfmtrc.json",
    "commitlint.config.ts",
    "ruff.toml",
    ".omp/config.yml",
    ".omp/lsp.json",
    ".omp/tsconfig.json",
    ".omp/baseline.json",
    ".omp/depcruise-known.json",
    ".omp/jscpd-baseline.json",
    ".omp/coverage.json",
    ...files.filter((file) => file.startsWith(".github/") || NESTED_GATE.test(file)),
  ]),
];

// CI's gates job passes OXLINT_BIN, installed from the base's package.json, so the PR's own oxlint never runs.
const ruleCategory = (): RuleCategory => {
  // An empty bunfig and no .env: the PR's bunfig.toml must not preload code here.
  const empty = join(mkdtempSync(join(tmpdir(), "hqk-ratchet-")), "bunfig.toml");
  writeFileSync(empty, "");
  const bin = process.env["OXLINT_BIN"] ?? "node_modules/.bin/oxlint";
  const oxlint = [bin, "--rules", "--format=json"];
  const proc = Bun.spawnSync([process.execPath, "--no-env-file", `--config=${empty}`, ...oxlint], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    throw new Error(`gate-ratchet: \`oxlint --rules\` failed: ${proc.stderr.toString()}`);
  }
  const rules: unknown = JSON.parse(proc.stdout.toString());
  const categories = new Map<string, string>(
    (Array.isArray(rules) ? rules : []).flatMap((rule) => {
      const { scope, value, category } = isObj(rule) ? rule : {};
      return typeof scope === "string" && typeof value === "string" && typeof category === "string"
        ? [[`${scope.replaceAll("_", "-")}/${value}`, category] as const]
        : [];
    }),
  );
  return (rule) => categories.get(rule);
};

const lockFindings = (lockBase: string, decisionsBase: string, decisionsNow: string): string[] => {
  const lockText = read(".omp/kit-lock.json");
  if (lockText === undefined) {
    return [".omp/kit-lock.json deleted: kit-managed files are no longer pinned"];
  }
  const mismatches = lockMismatches(parse(lockText), read);
  const unrecorded =
    lockBase !== lockText &&
    !ownerApproved(decisionsBase, decisionsNow, "kit-lock.json") &&
    !(mismatches.length === 0 && agentApproved(decisionsBase, decisionsNow, "kit-lock.json"));
  return unrecorded
    ? [
        ...mismatches,
        ".omp/kit-lock.json changed: kit upgrades need a DECISIONS row naming kit-lock.json with the kit version (Who = agent is fine when the locked files match; only gate weakening needs Who = owner)",
      ]
    : mismatches;
};

const main = (): void => {
  const base = baseRef();
  if (base === undefined) {
    console.log("gate-ratchet: no git base; skipped");
    return;
  }
  // Before the kit was installed at the base there is nothing to ratchet from: init-project replaces a
  // scaffold's gate files on purpose.
  const lockBase = git(["show", `${base}:.omp/kit-lock.json`]);
  if (lockBase === undefined) {
    console.log("gate-ratchet: kit not installed at the base commit; skipped");
    return;
  }
  const decisionsBase = git(["show", `${base}:docs/DECISIONS.md`]) ?? "";
  const decisionsNow = read("docs/DECISIONS.md") ?? "";
  const renames = gitRenames(base);
  const category = ruleCategory();
  const files = `${git(["ls-tree", "-r", "--name-only", base]) ?? ""}\n${git(["ls-files"]) ?? ""}`;
  const findings = gateFiles(files.split("\n")).flatMap((file) =>
    loosenings({ file, base: git(["show", `${base}:${file}`]), now: read(file), renames, category })
      .filter(() => !ownerApproved(decisionsBase, decisionsNow, file))
      .map((finding) => `${file}: ${finding}`),
  );
  if (!ownerApproved(decisionsBase, decisionsNow, ALLOW)) {
    const pinned = parse(lockBase)["files"];
    findings.push(...allowsAdded(git, base, Object.keys(isObj(pinned) ? pinned : {})));
  }
  findings.push(...lockFindings(lockBase, decisionsBase, decisionsNow));
  for (const finding of findings) {
    console.error(`gate-ratchet: ${finding}`);
  }
  if (findings.length > 0) {
    console.error(
      "gate-ratchet: gate config may only get stricter. Undo the loosening, or ask the owner and record a DECISIONS row naming the file with Who = owner.",
    );
    process.exitCode = 1;
  }
};

if (import.meta.main) {
  main();
}
