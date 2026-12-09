import { isObj, parse } from "./json";
import type { Json, Obj } from "./json";

const SEVERITY = new Map([
  ["off", 0],
  ["allow", 0],
  ["warn", 1],
  ["error", 2],
  ["deny", 2],
]);
const STRICT_OPTIONS = [
  "strict",
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "noImplicitOverride",
  "noImplicitReturns",
  "noPropertyAccessFromIndexSignature",
  "noFallthroughCasesInSwitch",
  "noUnusedLocals",
  "noUnusedParameters",
  "verbatimModuleSyntax",
  "isolatedModules",
  "erasableSyntaxOnly",
  "noUncheckedSideEffectImports",
];
/** jscpd's own defaults, so an absent limit compares as the value jscpd runs with. */
const JSCPD_DEFAULTS = new Map([
  ["minTokens", 50],
  ["minLines", 5],
]);

/** A rule's oxlint category (`oxlint --rules`); undefined for rules no category holds (JS plugins). */
export type RuleCategory = (rule: string) => string | undefined;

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

const objectAt = (obj: Obj, key: string): Obj => {
  const value = obj[key];
  return isObj(value) ? value : {};
};

/** `[files, rule]` for every rule an override turns below error. */
const relaxedPairs = (config: Obj): Array<[string, string]> =>
  (Array.isArray(config["overrides"]) ? config["overrides"] : []).flatMap((item) =>
    isObj(item)
      ? Object.entries(objectAt(item, "rules"))
          .filter(([, value]) => severity(value) < 2)
          .map(([rule]): [string, string] => [JSON.stringify(item["files"]), rule])
      : [],
  );

export const oxlintLoosened = (base: Obj, now: Obj, category: RuleCategory): string[] => {
  const options = Object.entries(objectAt(base, "options"))
    .filter(([key, value]) => value === true && objectAt(now, "options")[key] !== true)
    .map(([key]) => `option ${key} turned off`);
  const before = new Set(relaxedPairs(base).map((pair) => JSON.stringify(pair)));
  const onAtBase = (rule: string): boolean => {
    const explicit = objectAt(base, "rules")[rule];
    return explicit === undefined
      ? severity(objectAt(base, "categories")[category(rule) ?? ""]) > 0
      : severity(explicit) > 0;
  };
  const overrides = relaxedPairs(now)
    .filter((pair) => !before.has(JSON.stringify(pair)) && onAtBase(pair[1]))
    .map(([, rule]) => `override relaxes ${rule}`);
  return [
    ...lowered(objectAt(base, "categories"), objectAt(now, "categories"), "category"),
    ...lowered(objectAt(base, "rules"), objectAt(now, "rules"), "rule"),
    ...options,
    ...grown(base["ignorePatterns"], now["ignorePatterns"], "ignorePatterns"),
    ...overrides,
  ];
};

const checkSteps = (pkg: Obj): string[] => {
  const check = objectAt(pkg, "scripts")["check"];
  return typeof check === "string" ? check.split("&&").map((step) => step.trim()) : [];
};

export const checkStepsRemoved = (base: Obj, now: Obj): string[] => {
  const kept = new Set(checkSteps(now));
  return checkSteps(base)
    .filter((step) => !kept.has(step))
    .map((step) => `check step removed: ${step}`);
};

export const strictOptionsOff = (base: Obj, now: Obj): string[] =>
  STRICT_OPTIONS.flatMap((key) =>
    objectAt(base, "compilerOptions")[key] === true &&
    objectAt(now, "compilerOptions")[key] !== true
      ? [`compilerOptions.${key} turned off`]
      : [],
  );

/** Entries added to any `ignore*` list, at any depth (knip, jscpd). */
export const ignoresGrown = (base: Obj, now: Obj): string[] => {
  const keys = (obj: Obj, prefix: string): Array<[string, Json]> =>
    Object.entries(obj).flatMap(([key, value]): Array<[string, Json]> =>
      isObj(value) ? keys(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
    );
  const before = new Map(keys(base, ""));
  return keys(now, "")
    .filter(([key]) => /(^|\.)ignore\w*$/u.test(key))
    .flatMap(([key, value]) => grown(before.get(key), value, key));
};

/** A jscpd limit as jscpd runs it: the configured number, else jscpd's default. */
const jscpdLimit = (obj: Obj, key: string): number | undefined => {
  const value = obj[key];
  return typeof value === "number" ? value : JSCPD_DEFAULTS.get(key);
};

/** Ignores added, formats dropped, a clone size limit raised, the threshold raised or removed, or the exit code changed. */
export const jscpdLoosened = (base: Obj, now: Obj): string[] => {
  const raised = (key: string): boolean => {
    const before = jscpdLimit(base, key);
    const after = jscpdLimit(now, key);
    return before !== undefined && (after === undefined || after > before);
  };
  return [
    ...ignoresGrown(base, now),
    ...grown(now["format"], base["format"], "format dropped; was"),
    ...["minTokens", "minLines", "threshold"].flatMap((key) =>
      raised(key) ? [`.jscpd.json ${key} raised or removed`] : [],
    ),
    ...(base["exitCode"] === undefined || base["exitCode"] === now["exitCode"]
      ? []
      : [".jscpd.json exitCode changed"]),
  ];
};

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

/** Loosenings of one gate config file (named by its path) between two versions of its text. */
export const configLoosenings = (
  file: string,
  base: string,
  now: string,
  category: RuleCategory,
): string[] => {
  const name = file.split("/").at(-1) ?? file;
  if (name === ".oxlintrc.json") {
    return oxlintLoosened(parse(base), parse(now), category);
  }
  if (name === "package.json") {
    return checkStepsRemoved(parse(base), parse(now));
  }
  if (/^tsconfig.*\.json$/u.test(name)) {
    return strictOptionsOff(parse(base), parse(now));
  }
  if (name === "knip.json") {
    return ignoresGrown(parse(base), parse(now));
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
  return file.startsWith(".github/workflows/") ? workflowLoosened(base, now) : [];
};
