import { isObj } from "./json";
import type { Json, Obj } from "./json";
import { grown, objectAt, rulesLowered } from "./loosen-util";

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

const extendsChanged = (base: Obj, now: Obj): boolean =>
  base["extends"] !== undefined &&
  JSON.stringify(base["extends"]) !== JSON.stringify(now["extends"]);

// A strict option: true is on, unset inherits the base config it extends, anything else turns it off here.
const strictLevel = (config: Obj, key: string): number => {
  const value = objectAt(config, "compilerOptions")[key];
  return value === true ? 2 : Number(value === undefined);
};

export const tsconfigLoosened = (base: Obj, now: Obj): string[] => [
  ...(extendsChanged(base, now)
    ? [`extends changed from ${JSON.stringify(base["extends"])}`]
    : []),
  ...STRICT_OPTIONS.flatMap((key) =>
    strictLevel(now, key) < strictLevel(base, key)
      ? [`compilerOptions.${key} turned off`]
      : []
  ),
  ...grown(base["exclude"], now["exclude"], "exclude"),
  ...grown(now["include"], base["include"], "include dropped; was"),
  ...grown(now["files"], base["files"], "files dropped; was"),
];

const leaves = (obj: Obj, prefix = ""): Array<[string, Json]> =>
  Object.entries(obj).flatMap(([key, value]): Array<[string, Json]> =>
    isObj(value)
      ? leaves(value, `${prefix}${key}.`)
      : [[`${prefix}${key}`, value]]
  );

const ignoresGrown = (base: Obj, now: Obj): string[] => {
  const before = new Map(leaves(base));
  return leaves(now)
    .filter(([key]) => /(?:^|\.)ignore\w*$/u.test(key))
    .flatMap(([key, value]) => grown(before.get(key), value, key));
};

// knip: a `project` glob dropped or an `entry` glob added hides unused files.
export const knipLoosened = (base: Obj, now: Obj): string[] => {
  const before = new Map(leaves(base));
  const after = new Map(leaves(now));
  return [
    ...ignoresGrown(base, now),
    // knip reports every issue type at "error" unless a rule says otherwise.
    ...rulesLowered(
      [objectAt(base, "rules"), objectAt(now, "rules")],
      () => "error"
    ),
    ...grown(base["exclude"], now["exclude"], "exclude"),
    ...[...before]
      .filter(([key]) => /(?:^|\.)project$/u.test(key))
      .flatMap(([key, value]) =>
        grown(after.get(key), value, `${key} dropped; was`)
      ),
    ...[...after]
      .filter(([key]) => /(?:^|\.)entry$/u.test(key))
      .flatMap(([key, value]) => grown(before.get(key), value, key)),
  ];
};

const jscpdLimit = (obj: Obj, key: string): number | undefined => {
  const value = obj[key];
  return typeof value === "number" ? value : JSCPD_DEFAULTS.get(key);
};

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
      raised(key) ? [`.jscpd.json ${key} raised or removed`] : []
    ),
    ...(base["exitCode"] === undefined || base["exitCode"] === now["exitCode"]
      ? []
      : [".jscpd.json exitCode changed"]),
  ];
};

// Which skills are listed (init-project's stack profile) gates nothing.
export const ompGates = (text: string): string => {
  const config = Bun.YAML.parse(text);
  if (!isObj(config) || !isObj(config["skills"])) {
    return JSON.stringify(config);
  }
  const skills = Object.entries(config["skills"]).filter(
    ([key]) => key !== "manualSkills"
  );
  return JSON.stringify({
    ...config,
    skills: skills.length === 0 ? undefined : Object.fromEntries(skills),
  });
};
