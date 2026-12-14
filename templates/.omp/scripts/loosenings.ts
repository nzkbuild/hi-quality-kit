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

const list = (value: Json | undefined): Json[] => {
  if (Array.isArray(value)) {
    return value;
  }
  return value === undefined ? [] : [value];
};

const grown = (base: Json | undefined, now: Json | undefined, what: string): string[] => {
  const before = new Set(list(base).map((item) => JSON.stringify(item)));
  return list(now)
    .map((item) => JSON.stringify(item))
    .filter((item) => !before.has(item))
    .map((item) => `${what} added ${item}`);
};

const objectAt = (obj: Obj, key: string): Obj => {
  const value = obj[key];
  return isObj(value) ? value : {};
};

// oxlint's level for a category a config leaves unset (oxlint 1.96 runs correctness at warn on `{}`).
const OXLINT_CATEGORIES: Obj = { correctness: "warn" };
const categoriesOf = (config: Obj): Obj => ({
  ...OXLINT_CATEGORIES,
  ...objectAt(config, "categories"),
});

const relaxedPairs = (config: Obj): Array<[string, string]> =>
  (Array.isArray(config["overrides"]) ? config["overrides"] : []).flatMap((item) =>
    isObj(item)
      ? Object.entries(objectAt(item, "rules"))
          .filter(([, value]) => severity(value) < 2)
          .map(([rule]): [string, string] => [JSON.stringify(item["files"]), rule])
      : [],
  );

// Every rule setting, top level and per override, as `[where, rule, value]` JSON.
const ruleSettings = (config: Obj): Array<[string, string, Json]> =>
  [{ files: "*", rules: config["rules"] ?? {} }, ...list(config["overrides"])].flatMap((item) =>
    isObj(item)
      ? Object.entries(objectAt(item, "rules")).map(([rule, value]): [string, string, Json] => [
          JSON.stringify(item["files"]),
          rule,
          value,
        ])
      : [],
  );

// A key oxlint's own rule list (`--rules`, the base's binary) does not name is an alias (`no-cycle`,
// `typescript-eslint/x`) or a jsPlugin rule; oxlint may resolve it to any listed rule, which it then turns
// off or strips of options (even at plain "error"). So any new or changed one counts.
const unlistedSet = (base: Obj, now: Obj, category: RuleCategory): string[] => {
  const before = new Set(ruleSettings(base).map((setting) => JSON.stringify(setting)));
  return ruleSettings(now)
    .filter((setting) => category(setting[1]) === undefined && !before.has(JSON.stringify(setting)))
    .map(
      ([, rule, value]) =>
        `rule ${rule}: ${JSON.stringify(value)} set under a name oxlint's rule list does not have`,
    );
};

const changed = (base: Json | undefined, now: Json | undefined): boolean =>
  JSON.stringify(base) !== JSON.stringify(now);

const optionsOf = (value: Json | undefined): Json[] => (Array.isArray(value) ? value.slice(1) : []);

/**
 * Every rule either side names, at the level it runs (`unset` gives the tool's level for an unset rule). A rule
 * on at the base with options (`["error", { max: 3 }]`) also loosens when its options change or go.
 */
const rulesLowered = (
  [base, now]: [Obj, Obj],
  unset: (side: 0 | 1, rule: string) => Json,
): string[] =>
  Object.keys({ ...base, ...now }).flatMap((rule) => {
    const [was, is] = [base[rule], now[rule]];
    const options =
      severity(was) > 0 && optionsOf(was).length > 0 && changed(optionsOf(was), optionsOf(is));
    return options || severity(is ?? unset(1, rule)) < severity(was ?? unset(0, rule))
      ? [`rule ${rule}: ${JSON.stringify(was ?? "unset")} -> ${JSON.stringify(is ?? "unset")}`]
      : [];
  });

const oxlintLoosened = (base: Obj, now: Obj, category: RuleCategory): string[] => {
  const options = Object.entries(objectAt(base, "options"))
    .filter(([key, value]) => value === true && objectAt(now, "options")[key] !== true)
    .map(([key]) => `option ${key} turned off`);
  const before = new Set(relaxedPairs(base).map((pair) => JSON.stringify(pair)));
  const sides: [Obj, Obj] = [base, now];
  const level = (side: 0 | 1, rule: string): Json =>
    categoriesOf(sides[side])[category(rule) ?? ""] ?? "off";
  const onAtBase = (rule: string): boolean =>
    severity(objectAt(base, "rules")[rule] ?? level(0, rule)) > 0;
  const overrides = relaxedPairs(now)
    .filter((pair) => !before.has(JSON.stringify(pair)) && onAtBase(pair[1]))
    .map(([, rule]) => `override relaxes ${rule}`);
  return [
    ...lowered(categoriesOf(base), categoriesOf(now), "category"),
    ...rulesLowered([objectAt(base, "rules"), objectAt(now, "rules")], level),
    ...unlistedSet(base, now, category),
    ...options,
    ...grown(base["ignorePatterns"], now["ignorePatterns"], "ignorePatterns"),
    ...grown(now["plugins"], base["plugins"], "plugin dropped; was"),
    // A jsPlugin's code runs inside the linter, so any change either way counts.
    ...(changed(base["jsPlugins"], now["jsPlugins"])
      ? ["jsPlugins changed (direction cannot be checked)"]
      : []),
    ...overrides,
  ];
};

// Scripts CI runs besides `check` (plus each `bun run X` a check step names); their direction cannot be
// checked, so a change counts. Lifecycle scripts run on every install, so adding one counts too.
const CI_SCRIPTS = ["coverage", "journeys", "build"];
const LIFECYCLE = ["preinstall", "install", "postinstall", "prepare"];

const checkSteps = (pkg: Obj): string[] => {
  const check = objectAt(pkg, "scripts")["check"];
  return typeof check === "string" ? check.split("&&").map((step) => step.trim()) : [];
};

// Fields that decide which code an install runs or which package a name resolves to.
const INSTALL_FIELDS = [
  "trustedDependencies",
  "patchedDependencies",
  "overrides",
  "resolutions",
  "workspaces",
];
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];
// The packages the gates run: a changed spec or lock entry can swap a checker for one that always passes.
const CHECKER =
  /^(?:oxlint(?:-tsgolint)?|oxfmt|typescript|knip|jscpd|dependency-cruiser|vitest|@(?:vitest|commitlint|oxlint|oxfmt|typescript)\/.+)$/u;

const lockPackages = (text: string): Obj => {
  const lock: unknown = Bun.JSONC.parse(text);
  return isObj(lock) ? objectAt(lock, "packages") : {};
};

// `plugins`: the packages the base oxlint config loads as jsPlugins; they run inside the linter.
const checker = (name: string, plugins: string[]): boolean =>
  CHECKER.test(name) || plugins.includes(name);

// A package the kit lock pins (`devDependencies` in .omp/kit-lock.json) and the PR newly adds at that version.
const kitAdded = (
  pinned: Obj,
  name: string,
  was: Json | undefined,
  spec: Json | undefined,
): boolean => was === undefined && spec !== undefined && pinned[name] === spec;

const lockLoosened = (base: string, now: string, plugins: string[], pinned: Obj): string[] => {
  const before = lockPackages(base);
  const after = lockPackages(now);
  return Object.keys(after).flatMap((name) => {
    const entry = after[name];
    const spec =
      Array.isArray(entry) && typeof entry[0] === "string"
        ? entry[0].slice(name.length + 1)
        : undefined;
    return checker(name, plugins) &&
      changed(before[name], entry) &&
      !kitAdded(pinned, name, before[name], spec)
      ? [`checker package ${name} changed in the lockfile: ${JSON.stringify(entry)}`]
      : [];
  });
};

const scriptsLoosened = (base: Obj, now: Obj): string[] => {
  const kept = new Set(checkSteps(now));
  const before = objectAt(base, "scripts");
  const after = objectAt(now, "scripts");
  const named = [...checkSteps(base), ...checkSteps(now)].flatMap(
    (step) => /^bun run (\S+)/u.exec(step)?.slice(1) ?? [],
  );
  const watched = [...new Set([...CI_SCRIPTS, ...named])].filter((key) => key in before);
  return [
    ...checkSteps(base)
      .filter((step) => !kept.has(step))
      .map((step) => `check step removed: ${step}`),
    ...[...watched, ...LIFECYCLE].flatMap((key) =>
      before[key] === after[key] ? [] : [`script ${key} changed (direction cannot be checked)`],
    ),
  ];
};

const extendsChanged = (base: Obj, now: Obj): boolean =>
  base["extends"] !== undefined &&
  JSON.stringify(base["extends"]) !== JSON.stringify(now["extends"]);

const packageLoosened = (base: Obj, now: Obj, plugins: string[], pinned: Obj): string[] => [
  ...scriptsLoosened(base, now),
  ...INSTALL_FIELDS.flatMap((key) =>
    changed(base[key], now[key]) ? [`${key} changed (direction cannot be checked)`] : [],
  ),
  ...DEPENDENCY_FIELDS.flatMap((field) => {
    const before = objectAt(base, field);
    const after = objectAt(now, field);
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((name) =>
      checker(name, plugins) &&
      changed(before[name], after[name]) &&
      !(field === "devDependencies" && kitAdded(pinned, name, before[name], after[name]))
        ? [`checker package ${name} changed in ${field}`]
        : [],
    );
  }),
];

// A strict option: true is on, unset inherits the base config it extends, anything else turns it off here.
const strictLevel = (config: Obj, key: string): number => {
  const value = objectAt(config, "compilerOptions")[key];
  return value === true ? 2 : Number(value === undefined);
};

const tsconfigLoosened = (base: Obj, now: Obj): string[] => [
  ...(extendsChanged(base, now) ? [`extends changed from ${JSON.stringify(base["extends"])}`] : []),
  ...STRICT_OPTIONS.flatMap((key) =>
    strictLevel(now, key) < strictLevel(base, key) ? [`compilerOptions.${key} turned off`] : [],
  ),
  ...grown(base["exclude"], now["exclude"], "exclude"),
  ...grown(now["include"], base["include"], "include dropped; was"),
  ...grown(now["files"], base["files"], "files dropped; was"),
];

const leaves = (obj: Obj, prefix = ""): Array<[string, Json]> =>
  Object.entries(obj).flatMap(([key, value]): Array<[string, Json]> =>
    isObj(value) ? leaves(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
  );

const ignoresGrown = (base: Obj, now: Obj): string[] => {
  const before = new Map(leaves(base));
  return leaves(now)
    .filter(([key]) => /(^|\.)ignore\w*$/u.test(key))
    .flatMap(([key, value]) => grown(before.get(key), value, key));
};

// knip: a `project` glob dropped or an `entry` glob added hides unused files.
const knipLoosened = (base: Obj, now: Obj): string[] => {
  const before = new Map(leaves(base));
  const after = new Map(leaves(now));
  return [
    ...ignoresGrown(base, now),
    // knip reports every issue type at "error" unless a rule says otherwise.
    ...rulesLowered([objectAt(base, "rules"), objectAt(now, "rules")], () => "error"),
    ...grown(base["exclude"], now["exclude"], "exclude"),
    ...[...before]
      .filter(([key]) => /(^|\.)project$/u.test(key))
      .flatMap(([key, value]) => grown(after.get(key), value, `${key} dropped; was`)),
    ...[...after]
      .filter(([key]) => /(^|\.)entry$/u.test(key))
      .flatMap(([key, value]) => grown(before.get(key), value, key)),
  ];
};

const jscpdLimit = (obj: Obj, key: string): number | undefined => {
  const value = obj[key];
  return typeof value === "number" ? value : JSCPD_DEFAULTS.get(key);
};

const jscpdLoosened = (base: Obj, now: Obj): string[] => {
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

const linesRemoved = (base: string, now: string, pattern: RegExp, what: string): string[] => {
  const kept = new Set(now.split("\n").map((line) => line.trim()));
  return base
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => pattern.test(line) && !kept.has(line))
    .map((line) => `${what}: ${line}`);
};

// lefthook: a removed command, or a new skip/only/exclude/glob that narrows when a job runs.
const lefthookLoosened = (base: string, now: string): string[] => [
  ...linesRemoved(base, now, /^-?\s*run:/u, "hook command removed"),
  ...linesRemoved(now, base, /^-?\s*(skip|only|exclude|glob):/u, "hook narrowed"),
];

// Which skills are listed (init-project's stack profile) gates nothing.
const ompGates = (text: string): string => {
  const config = Bun.YAML.parse(text);
  if (!isObj(config) || !isObj(config["skills"])) {
    return JSON.stringify(config);
  }
  const skills = Object.entries(config["skills"]).filter(([key]) => key !== "manualSkills");
  return JSON.stringify({
    ...config,
    skills: skills.length === 0 ? undefined : Object.fromEntries(skills),
  });
};

// Every gate file without a dedicated check above (.gitleaks.toml, .gitleaksignore, vitest config, .oxfmtrc.json,
// commitlint, ruff, .omp config and lsp, every .github file including workflows, and executable config:
// .dependency-cruiser.mjs and local jsPlugin files): any change needs an owner row.
export const configLoosenings = (
  file: string,
  base: string,
  now: string,
  { category, plugins, pinned }: { category: RuleCategory; plugins: string[]; pinned: Obj },
): string[] => {
  const name = file.split("/").at(-1) ?? file;
  if (name === ".oxlintrc.json") {
    return oxlintLoosened(parse(base), parse(now), category);
  }
  if (name === "package.json") {
    return packageLoosened(parse(base), parse(now), plugins, pinned);
  }
  if (name === "bun.lock") {
    return lockLoosened(base, now, plugins, pinned);
  }
  if (/^tsconfig.*\.json$/u.test(name)) {
    return tsconfigLoosened(parse(base), parse(now));
  }
  if (name === "knip.json") {
    return knipLoosened(parse(base), parse(now));
  }
  if (name === ".jscpd.json") {
    return jscpdLoosened(parse(base), parse(now));
  }
  if (name === "lefthook.yml") {
    return lefthookLoosened(base, now);
  }
  if (file === ".omp/config.yml") {
    return ompGates(base) === ompGates(now)
      ? []
      : [`${file} changed (direction cannot be checked)`];
  }
  return base === now ? [] : [`${file} changed (direction cannot be checked)`];
};
