import { isObj, parse } from "./json";
import type { Json, Obj } from "./json";
import {
  jscpdLoosened,
  knipLoosened,
  ompGates,
  tsconfigLoosened,
} from "./loosen-tools";
import {
  changed,
  grown,
  list,
  objectAt,
  optionsOf,
  rulesLowered,
  severity,
} from "./loosen-util";

/** A rule's oxlint category (`oxlint --rules`); undefined for rules no category holds (JS plugins). */
export type RuleCategory = (rule: string) => string | undefined;

const lowered = (base: Obj, now: Obj, what: string): string[] =>
  Object.entries(base)
    .filter(([key, value]) => severity(now[key]) < severity(value))
    .map(
      ([key, value]) =>
        `${what} ${key}: ${JSON.stringify(value)} -> ${JSON.stringify(now[key] ?? "removed")}`
    );

// oxlint's level for a category a config leaves unset (oxlint 1.96 runs correctness at warn on `{}`).
const OXLINT_CATEGORIES: Obj = { correctness: "warn" };

const categoriesOf = (config: Obj): Obj => ({
  ...OXLINT_CATEGORIES,
  ...objectAt(config, "categories"),
});

const relaxedPairs = (config: Obj): Array<[string, string]> =>
  (Array.isArray(config["overrides"]) ? config["overrides"] : []).flatMap(
    (item) =>
      isObj(item)
        ? Object.entries(objectAt(item, "rules"))
            .filter(([, value]) => severity(value) < 2)
            .map(([rule]): [string, string] => [
              JSON.stringify(item["files"]),
              rule,
            ])
        : []
  );

// Every rule setting, top level and per override, as `[where, rule, value]` JSON.
const ruleSettings = (config: Obj): Array<[string, string, Json]> =>
  [
    { files: "*", rules: config["rules"] ?? {} },
    ...list(config["overrides"]),
  ].flatMap((item) =>
    isObj(item)
      ? Object.entries(objectAt(item, "rules")).map(
          ([rule, value]): [string, string, Json] => [
            JSON.stringify(item["files"]),
            rule,
            value,
          ]
        )
      : []
  );

// A key oxlint's own rule list (`--rules`, the base's binary) does not name is an alias (`no-cycle`,
// `typescript-eslint/x`) or a jsPlugin rule; oxlint may resolve it to any listed rule, which it then turns
// off or strips of options (even at plain "error"). So any new or changed one counts.
const unlistedSet = (base: Obj, now: Obj, category: RuleCategory): string[] => {
  const before = new Set(
    ruleSettings(base).map((setting) => JSON.stringify(setting))
  );
  return ruleSettings(now)
    .filter(
      (setting) =>
        category(setting[1]) === undefined &&
        !before.has(JSON.stringify(setting))
    )
    .map(
      ([, rule, value]) =>
        `rule ${rule}: ${JSON.stringify(value)} set under a name oxlint's rule list does not have`
    );
};

const oxlintLoosened = (
  base: Obj,
  now: Obj,
  category: RuleCategory
): string[] => {
  const options = Object.entries(objectAt(base, "options"))
    .filter(
      ([key, value]) => value === true && objectAt(now, "options")[key] !== true
    )
    .map(([key]) => `option ${key} turned off`);
  const before = new Set(
    relaxedPairs(base).map((pair) => JSON.stringify(pair))
  );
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

// oxlint.project.json only adds to the kit's rules (oxlint.config.ts refuses one the kit already sets), so the base
// has no level to compare a new entry with: any new entry that is not a plain "error" is a loosening, and so is
// dropping or changing one that was.
const projectLoosened = (
  base: Obj,
  now: Obj,
  category: RuleCategory
): string[] => {
  const was = ruleSettings(base);
  const is = ruleSettings(now);
  const before = new Set(was.map((setting) => JSON.stringify(setting)));
  const after = new Set(is.map((setting) => JSON.stringify(setting)));
  const added = is
    .filter((setting) => !before.has(JSON.stringify(setting)))
    .flatMap(([where, rule, value]) => {
      if (severity(value) < 2) {
        return [
          where === '"*"'
            ? `rule ${rule}: unset -> ${JSON.stringify(value)}`
            : `override relaxes ${rule}`,
        ];
      }
      return optionsOf(value).length > 0
        ? [
            `rule ${rule}: unset -> ${JSON.stringify(value)} (options cannot be compared with the kit's)`,
          ]
        : [];
    });
  return [
    ...added,
    ...was
      .filter(
        (setting) =>
          severity(setting[2]) > 0 && !after.has(JSON.stringify(setting))
      )
      .map(
        ([, rule, value]) =>
          `rule ${rule}: ${JSON.stringify(value)} removed or changed`
      ),
    ...unlistedSet(base, now, category),
    ...grown(base["ignorePatterns"], now["ignorePatterns"], "ignorePatterns"),
    // A preset can relax a rule for some files (Playwright's `no-empty-pattern`), so adding one counts too.
    ...(changed(base["frameworks"], now["frameworks"])
      ? ["frameworks changed (a preset can relax a rule for some files)"]
      : []),
    ...(changed(base["jsPlugins"], now["jsPlugins"])
      ? ["jsPlugins changed (direction cannot be checked)"]
      : []),
  ];
};

// Scripts CI runs besides `check` (plus each `bun run X` a check step names); their direction cannot be
// checked, so a change counts. Lifecycle scripts run on every install, so adding one counts too.
const CI_SCRIPTS = ["coverage", "journeys", "build"];

const LIFECYCLE = ["preinstall", "install", "postinstall", "prepare"];

const checkSteps = (pkg: Obj): string[] => {
  const { check } = objectAt(pkg, "scripts");
  return typeof check === "string"
    ? check.split("&&").map((step) => step.trim())
    : [];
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
  /^(?:oxlint(?:-tsgolint)?|oxfmt|ultracite|eslint-plugin-no-only-tests|typescript|knip|jscpd|dependency-cruiser|@(?:commitlint|oxlint|oxfmt|typescript|nkzw)\/.+)$/u;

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
  spec: Json | undefined
): boolean => was === undefined && spec !== undefined && pinned[name] === spec;

const lockLoosened = (
  base: string,
  now: string,
  plugins: string[],
  pinned: Obj
): string[] => {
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
      ? [
          `checker package ${name} changed in the lockfile: ${JSON.stringify(entry)}`,
        ]
      : [];
  });
};

const scriptsLoosened = (base: Obj, now: Obj): string[] => {
  const kept = new Set(checkSteps(now));
  const before = objectAt(base, "scripts");
  const after = objectAt(now, "scripts");
  const named = [...checkSteps(base), ...checkSteps(now)].flatMap((step) => {
    const script = /^bun run (?<script>\S+)/u.exec(step)?.groups?.["script"];
    return script === undefined ? [] : [script];
  });
  const watched = [...new Set([...CI_SCRIPTS, ...named])].filter(
    (key) => key in before
  );
  return [
    ...checkSteps(base)
      .filter((step) => !kept.has(step))
      .map((step) => `check step removed: ${step}`),
    ...[...watched, ...LIFECYCLE].flatMap((key) =>
      before[key] === after[key]
        ? []
        : [`script ${key} changed (direction cannot be checked)`]
    ),
  ];
};

const packageLoosened = (
  base: Obj,
  now: Obj,
  plugins: string[],
  pinned: Obj
): string[] => [
  ...scriptsLoosened(base, now),
  ...INSTALL_FIELDS.flatMap((key) =>
    changed(base[key], now[key])
      ? [`${key} changed (direction cannot be checked)`]
      : []
  ),
  ...DEPENDENCY_FIELDS.flatMap((field) => {
    const before = objectAt(base, field);
    const after = objectAt(now, field);
    return [
      ...new Set([...Object.keys(before), ...Object.keys(after)]),
    ].flatMap((name) =>
      checker(name, plugins) &&
      changed(before[name], after[name]) &&
      !(
        field === "devDependencies" &&
        kitAdded(pinned, name, before[name], after[name])
      )
        ? [`checker package ${name} changed in ${field}`]
        : []
    );
  }),
];

const patterns = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));

// Every gate file without a dedicated check above (.gitleaks.toml, .gitleaksignore, .oxfmtrc.json,
// commitlint, ruff, .omp config and lsp, every .github file including workflows, and executable config:
// .dependency-cruiser.mjs and local jsPlugin files): any change needs an owner row.
export const configLoosenings = (
  file: string,
  base: string,
  now: string,
  {
    category,
    plugins,
    pinned,
  }: { category: RuleCategory; plugins: string[]; pinned: Obj }
): string[] => {
  const name = file.split("/").at(-1) ?? file;
  if (name === ".oxlintrc.json") {
    return oxlintLoosened(parse(base), parse(now), category);
  }
  if (name === "oxlint.project.json") {
    return projectLoosened(parse(base), parse(now), category);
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
  if (name === ".gitignore") {
    // oxlint skips what .gitignore names, so an added pattern hides files from the lint gate.
    const [was, is] = [patterns(base), patterns(now)];
    const kept = was.filter((line) => is.includes(line));
    const order = is.filter((line) => was.includes(line));
    return [
      ...grown(was, is, ".gitignore line"),
      // A `!` line un-ignores a file, and a later line overrides an earlier one, so both removal and moves matter.
      ...was
        .filter((line) => line.startsWith("!") && !is.includes(line))
        .map((line) => `.gitignore negation removed ${JSON.stringify(line)}`),
      ...(JSON.stringify(kept) === JSON.stringify(order)
        ? []
        : [
            ".gitignore lines reordered (a later line overrides an earlier one)",
          ]),
    ];
  }
  if (name === "knip.json") {
    return knipLoosened(parse(base), parse(now));
  }
  if (name === ".jscpd.json") {
    return jscpdLoosened(parse(base), parse(now));
  }
  if (file === ".omp/config.yml") {
    return ompGates(base) === ompGates(now)
      ? []
      : [`${file} changed (direction cannot be checked)`];
  }
  return base === now ? [] : [`${file} changed (direction cannot be checked)`];
};
