// Kit-managed (see oxlint.config.ts). Checks the shape of oxlint.project.json and refuses a rule the kit already sets.
import type {
  DummyRule,
  DummyRuleMap,
  ExternalPluginEntry,
  OxlintConfig,
  OxlintOverride,
} from "oxlint";

export type Project = {
  frameworks: string[];
  ignorePatterns: string[];
  jsPlugins: ExternalPluginEntry[];
  rules: DummyRuleMap;
  overrides: OxlintOverride[];
};

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
const LEVELS = new Set(["off", "warn", "error", "allow", "deny"]);
const isLevel = (value: unknown): boolean =>
  typeof value === "number" || (typeof value === "string" && LEVELS.has(value));
const isRules = (value: unknown): value is DummyRuleMap =>
  isObject(value) &&
  Object.values(value).every((rule) =>
    Array.isArray(rule) ? isLevel(rule[0]) : isLevel(rule)
  );
const isOverride = (value: unknown): value is OxlintOverride =>
  isObject(value) &&
  "files" in value &&
  isStrings(value.files) &&
  Object.keys(value).every((key) => key === "files" || key === "rules") &&
  (!("rules" in value) || isRules(value.rules));

const FIELDS = new Set([
  "frameworks",
  "ignorePatterns",
  "jsPlugins",
  "rules",
  "overrides",
]);

const isProject = (value: unknown): value is Project =>
  isObject(value) &&
  Object.keys(value).every((key) => FIELDS.has(key)) &&
  "frameworks" in value &&
  isStrings(value.frameworks) &&
  "ignorePatterns" in value &&
  isStrings(value.ignorePatterns) &&
  "jsPlugins" in value &&
  Array.isArray(value.jsPlugins) &&
  "rules" in value &&
  isRules(value.rules) &&
  "overrides" in value &&
  Array.isArray(value.overrides) &&
  value.overrides.every((item) => isOverride(item));

/** The project's data, or an error when it is malformed. */
export const checkedProject = (value: unknown): Project => {
  if (!isProject(value)) {
    throw new TypeError(
      "oxlint.project.json: expected { frameworks, ignorePatterns, jsPlugins, rules, overrides }"
    );
  }
  return value;
};

// oxlint names a core rule with or without its `eslint/` scope.
const normalize = (rule: string): string =>
  rule.includes("/") ? rule : `eslint/${rule}`;

const ruleNames = (config: OxlintConfig): string[] =>
  [config.rules, ...(config.overrides ?? []).map((item) => item.rules)].flatMap(
    (rules) => Object.keys(rules ?? {}).map((name) => normalize(name))
  );

// A kit rule keeps its level; the project may only tune it with options at "error", which the gate ratchet sends to the owner.
const tunes = (value: DummyRule | undefined): boolean =>
  Array.isArray(value) &&
  value.length > 1 &&
  (value[0] === "error" || value[0] === "deny" || value[0] === 2);

/** Throws when the project sets a rule that one of the `kit` configs already sets, other than to tune its options. */
export const refuseClashes = (project: Project, kit: OxlintConfig[]): void => {
  const taken = new Set(kit.flatMap((config) => ruleNames(config)));
  const clash = [project.rules, ...project.overrides.map((item) => item.rules)]
    .flatMap((rules) => Object.entries(rules ?? {}))
    .find(([rule, value]) => taken.has(normalize(rule)) && !tunes(value));
  if (clash !== undefined) {
    throw new Error(
      `oxlint.project.json: ${clash[0]} is already set by the kit; a project may only tune its options at "error" (the owner approves that)`
    );
  }
};
