// Gate ratchet: gate config may only get stricter. Compares each gate file with the base commit and fails when
// a lint rule is removed or demoted, an ignore or allowlist grows, a `check` step or CI/hook command is
// removed, a strict compiler option is turned off, a .omp/baseline.json entry grows, or a kit-managed file no
// longer matches .omp/kit-lock.json.
// A loosening passes only with a new docs/DECISIONS.md row naming the file whose Who column is `owner`.
// Base: GATE_BASE, else origin/$GITHUB_BASE_REF, else merge-base with origin/staging, else HEAD (HEAD^ when
// the tree is clean and HEAD is the base, so a push to staging checks its last commit).
// Usage: bun .omp/scripts/gate-ratchet.ts
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Obj = Record<string, Json>;

const SEVERITY = new Map(Object.entries({ off: 0, allow: 0, warn: 1, error: 2, deny: 2 }));
const STRICT_OPTIONS = [
  ["strict", "noUncheckedIndexedAccess", "exactOptionalPropertyTypes", "noImplicitOverride"],
  ["noImplicitReturns", "noPropertyAccessFromIndexSignature", "noFallthroughCasesInSwitch"],
  ["noUnusedLocals", "noUnusedParameters", "verbatimModuleSyntax", "isolatedModules"],
  ["erasableSyntaxOnly", "noUncheckedSideEffectImports"],
].flat();

export const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parse = (text: string): Obj => {
  const value: unknown = JSON.parse(text);
  return isObj(value) ? value : {};
};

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

/** Numeric level of an oxlint/eslint severity (`"error"`, `2`, `["error", {...}]`). */
export const severity = (value: Json | undefined): number => {
  const head = Array.isArray(value) ? value[0] : value;
  if (typeof head === "number") {
    return head;
  }
  return typeof head === "string" ? (SEVERITY.get(head) ?? 0) : 0;
};

const lowered = (base: Obj, now: Obj, what: string): string[] =>
  Object.entries(base)
    .filter(([key, value]) => severity(now[key]) < severity(value))
    .map(
      ([key, value]) =>
        `${what} ${key}: ${JSON.stringify(value)} -> ${JSON.stringify(now[key] ?? "removed")}`,
    );

const grown = (base: Json | undefined, now: Json | undefined, what: string): string[] => {
  const before = new Set((Array.isArray(base) ? base : []).map((item) => JSON.stringify(item)));
  return (Array.isArray(now) ? now : [])
    .map((item) => JSON.stringify(item))
    .filter((item) => !before.has(item))
    .map((item) => `${what} added ${item}`);
};

/** `files rule` keys of every rule an override turns below error. */
const relaxedPairs = (config: Obj): string[] =>
  (Array.isArray(config["overrides"]) ? config["overrides"] : []).flatMap((item) =>
    isObj(item) && isObj(item["rules"])
      ? Object.entries(item["rules"])
          .filter(([, value]) => severity(value) < 2)
          .map(([rule]) => `${JSON.stringify(item["files"])} ${rule}`)
      : [],
  );

/** A rule's oxlint category (`oxlint --rules`); undefined for rules no category holds (JS plugins). */
export type RuleCategory = (rule: string) => string | undefined;

export const oxlintLoosened = (base: Obj, now: Obj, category?: RuleCategory): string[] => {
  const field = (obj: Obj, key: string): Obj => {
    const value = obj[key];
    return isObj(value) ? value : {};
  };
  const options = Object.entries(field(base, "options"))
    .filter(([key, value]) => value === true && field(now, "options")[key] !== true)
    .map(([key]) => `option ${key} turned off`);
  const before = new Set(relaxedPairs(base));
  const onAtBase = (rule: string): boolean => {
    const explicit = field(base, "rules")[rule];
    if (explicit !== undefined) {
      return severity(explicit) > 0;
    }
    return category === undefined || severity(field(base, "categories")[category(rule) ?? ""]) > 0;
  };
  const overrides = relaxedPairs(now)
    .filter((pair) => !before.has(pair))
    .map((pair) => pair.slice(pair.lastIndexOf(" ") + 1))
    .filter((rule) => onAtBase(rule))
    .map((rule) => `override relaxes ${rule}`);
  return [
    ...lowered(field(base, "categories"), field(now, "categories"), "category"),
    ...lowered(field(base, "rules"), field(now, "rules"), "rule"),
    ...options,
    ...grown(base["ignorePatterns"], now["ignorePatterns"], "ignorePatterns"),
    ...overrides,
  ];
};

export const checkStepsRemoved = (base: Obj, now: Obj): string[] => {
  const steps = (pkg: Obj): string[] => {
    const scripts = pkg["scripts"];
    const check = isObj(scripts) ? scripts["check"] : undefined;
    return typeof check === "string" ? check.split("&&").map((step) => step.trim()) : [];
  };
  const kept = new Set(steps(now));
  return steps(base)
    .filter((step) => !kept.has(step))
    .map((step) => `check step removed: ${step}`);
};

export const strictOptionsOff = (base: Obj, now: Obj): string[] => {
  const options = (obj: Obj): Obj => {
    const value = obj["compilerOptions"];
    return isObj(value) ? value : {};
  };
  return STRICT_OPTIONS.flatMap((key) =>
    options(base)[key] === true && options(now)[key] !== true
      ? [`compilerOptions.${key} turned off`]
      : [],
  );
};

export const knipLoosened = (base: Obj, now: Obj): string[] => {
  const keys = (obj: Obj, prefix: string): Array<[string, Json]> =>
    Object.entries(obj).flatMap(([key, value]): Array<[string, Json]> =>
      isObj(value) ? keys(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
    );
  const before = new Map(keys(base, ""));
  return keys(now, "")
    .filter(([key]) => /(^|\.)ignore\w*$/u.test(key))
    .flatMap(([key, value]) => grown(before.get(key), value, key));
};

/** Ignore entries or formats dropped, a clone size limit raised or removed, or the exit code changed, in `.jscpd.json`. */
export const jscpdLoosened = (base: Obj, now: Obj): string[] => [
  ...knipLoosened(base, now),
  ...grown(now["format"], base["format"], "format dropped; was"),
  ...["minTokens", "minLines", "threshold"].flatMap((key) => {
    const before = base[key];
    const after = now[key];
    const raised = typeof after === "number" && (typeof before !== "number" || after > before);
    return raised || (typeof before === "number" && typeof after !== "number")
      ? [`.jscpd.json ${key} raised or removed`]
      : [];
  }),
  ...(base["exitCode"] === undefined || base["exitCode"] === now["exitCode"]
    ? []
    : [".jscpd.json exitCode changed"]),
];

/** Lines of `base` matching `pattern` that are gone from `now` (commands in hooks and CI). */
export const linesRemoved = (
  base: string,
  now: string,
  pattern: RegExp,
  what: string,
): string[] => {
  const kept = new Set(now.split("\n").map((line) => line.trim()));
  return base
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => pattern.test(line) && !kept.has(line))
    .map((line) => `${what} removed: ${line}`);
};

export const workflowLoosened = (base: string, now: string): string[] => [
  ...linesRemoved(base, now, /^-?\s*(run|uses):/u, "CI step"),
  ...(/continue-on-error:\s*true|^\s*if:\s*(false|\$\{\{\s*false)/mu.test(now) &&
  !/continue-on-error:\s*true|^\s*if:\s*(false|\$\{\{\s*false)/mu.test(base)
    ? ["CI step made optional (continue-on-error or if: false)"]
    : []),
];

const errorCount = (text: string): number => text.match(/severity:\s*["']error["']/gu)?.length ?? 0;

export const depcruiseLoosened = (base: string, now: string): string[] => [
  ...linesRemoved(base, now, /^name:\s*["']/u, "dependency rule"),
  ...(errorCount(now) < errorCount(base) ? ["dependency rule severity lowered"] : []),
];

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

/** New DECISIONS rows (absent at base) that name the file. */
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

/** New DECISIONS rows (absent at base) whose last cell is `owner` and that name the file. */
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
  category?: RuleCategory | undefined;
};

/** Counts keyed by file, with each renamed file under its new path. */
export const renamed = (counts: Obj, renames: Array<[string, string]>): Obj => {
  const to = new Map(renames);
  return Object.fromEntries(
    Object.entries(counts).map(([file, rules]) => [to.get(file) ?? file, rules]),
  );
};

const configLoosenings = (gate: Gate): string[] => {
  const { file, base, now } = gate;
  if (base === undefined) {
    return [];
  }
  if (now === undefined) {
    return [`${file} deleted`];
  }
  const name = file.split("/").at(-1) ?? file;
  if (name === ".oxlintrc.json") {
    return oxlintLoosened(parse(base), parse(now), gate.category);
  }
  if (name === "package.json") {
    return checkStepsRemoved(parse(base), parse(now));
  }
  if (/^tsconfig.*\.json$/u.test(name)) {
    return strictOptionsOff(parse(base), parse(now));
  }
  if (name === "knip.json") {
    return knipLoosened(parse(base), parse(now));
  }
  if (name === ".jscpd.json") {
    return jscpdLoosened(parse(base), parse(now));
  }
  if (name === "lefthook.yml") {
    return linesRemoved(base, now, /^-?\s*run:/u, "hook command");
  }
  if (name === ".dependency-cruiser.mjs") {
    return depcruiseLoosened(base, now);
  }
  if (name === ".gitleaks.toml") {
    return base === now ? [] : [".gitleaks.toml changed (direction cannot be checked)"];
  }
  if (file.startsWith(".github/workflows/")) {
    return workflowLoosened(base, now);
  }
  return [];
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
    : configLoosenings(gate);
};

const read = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, "utf8") : undefined;

const git = (args: string[]): string | undefined => {
  const proc = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
};

/** `[old, new]` paths git sees as moved between `ref` and the working tree (staged moves included). */
export const gitRenames = (ref: string): Array<[string, string]> =>
  (git(["diff", "-M", "--name-status", "--diff-filter=R", ref]) ?? "")
    .split("\n")
    .flatMap((line): Array<[string, string]> => {
      const [, from, to] = line.split("\t");
      return from !== undefined && to !== undefined ? [[from, to]] : [];
    });

const baseRef = (): string | undefined => {
  const explicit = process.env["GATE_BASE"];
  if (explicit !== undefined && explicit !== "") {
    return explicit;
  }
  const ci = process.env["GITHUB_BASE_REF"];
  if (ci !== undefined && ci !== "") {
    return git(["merge-base", "HEAD", `origin/${ci}`])?.trim();
  }
  const head = git(["rev-parse", "HEAD"])?.trim();
  const merge = git(["merge-base", "HEAD", "origin/staging"])?.trim() ?? head;
  const clean = git(["status", "--porcelain"])?.trim() === "";
  return merge === head && clean ? (git(["rev-parse", "HEAD^"])?.trim() ?? head) : merge;
};

const gateFiles = (): string[] => {
  const nested = ["apps", "packages"]
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => readdirSync(dir).map((name) => join(dir, name)));
  const workflows = existsSync(".github/workflows")
    ? readdirSync(".github/workflows").map((name) => `.github/workflows/${name}`)
    : [];
  return [
    ".oxlintrc.json",
    "package.json",
    "tsconfig.json",
    "tsconfig.base.json",
    "knip.json",
    ".jscpd.json",
    "lefthook.yml",
    ".dependency-cruiser.mjs",
    ".gitleaks.toml",
    ".omp/baseline.json",
    ".omp/depcruise-known.json",
    ".omp/jscpd-baseline.json",
    ".omp/coverage.json",
    ...nested.flatMap((dir) => [`${dir}/package.json`, `${dir}/tsconfig.json`]),
    ...workflows,
  ];
};

/** Categories from the installed oxlint's own rule list; undefined when oxlint cannot list them. */
const ruleCategory = (): RuleCategory | undefined => {
  const proc = Bun.spawnSync(["oxlint", "--rules", "--format=json"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    return undefined;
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
  const findings = gateFiles().flatMap((file) =>
    loosenings({ file, base: git(["show", `${base}:${file}`]), now: read(file), renames, category })
      .filter(() => !ownerApproved(decisionsBase, decisionsNow, file))
      .map((finding) => `${file}: ${finding}`),
  );
  const lockText = read(".omp/kit-lock.json");
  if (lockText === undefined) {
    findings.push(".omp/kit-lock.json deleted: kit-managed files are no longer pinned");
  } else {
    const mismatches = lockMismatches(parse(lockText), read);
    findings.push(...mismatches);
    if (
      lockBase !== lockText &&
      !ownerApproved(decisionsBase, decisionsNow, "kit-lock.json") &&
      !(mismatches.length === 0 && agentApproved(decisionsBase, decisionsNow, "kit-lock.json"))
    ) {
      findings.push(
        ".omp/kit-lock.json changed: kit upgrades need a DECISIONS row naming kit-lock.json with the kit version (Who = agent is fine when the locked files match; only gate weakening needs Who = owner)",
      );
    }
  }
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
