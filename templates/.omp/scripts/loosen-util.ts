import { isObj } from "./json";
import type { Json, Obj } from "./json";

const SEVERITY = new Map([
  ["off", 0],
  ["allow", 0],
  ["warn", 1],
  ["error", 2],
  ["deny", 2],
]);

/** Numeric level of an oxlint/eslint severity (`"error"`, `2`, `["error", {...}]`). */
export const severity = (value: Json | undefined): number => {
  const head = Array.isArray(value) ? value[0] : value;
  if (typeof head === "number") {
    return head;
  }
  return typeof head === "string" ? (SEVERITY.get(head) ?? 0) : 0;
};

export const list = (value: Json | undefined): Json[] => {
  if (Array.isArray(value)) {
    return value;
  }
  return value === undefined ? [] : [value];
};

export const grown = (
  base: Json | undefined,
  now: Json | undefined,
  what: string
): string[] => {
  const before = new Set(list(base).map((item) => JSON.stringify(item)));
  return list(now)
    .map((item) => JSON.stringify(item))
    .filter((item) => !before.has(item))
    .map((item) => `${what} added ${item}`);
};

export const objectAt = (obj: Obj, key: string): Obj => {
  const value = obj[key];
  return isObj(value) ? value : {};
};

export const changed = (
  base: Json | undefined,
  now: Json | undefined
): boolean => JSON.stringify(base) !== JSON.stringify(now);

export const optionsOf = (value: Json | undefined): Json[] =>
  Array.isArray(value) ? value.slice(1) : [];

/**
 * Every rule either side names, at the level it runs (`unset` gives the tool's level for an unset rule). A rule
 * on at the base with options (`["error", { max: 3 }]`) also loosens when its options change or go.
 */
export const rulesLowered = (
  [base, now]: [Obj, Obj],
  unset: (side: 0 | 1, rule: string) => Json
): string[] =>
  Object.keys({ ...base, ...now }).flatMap((rule) => {
    const [was, is] = [base[rule], now[rule]];
    const options =
      severity(was) > 0 &&
      optionsOf(was).length > 0 &&
      changed(optionsOf(was), optionsOf(is));
    return options ||
      severity(is ?? unset(1, rule)) < severity(was ?? unset(0, rule))
      ? [
          `rule ${rule}: ${JSON.stringify(was ?? "unset")} -> ${JSON.stringify(is ?? "unset")}`,
        ]
      : [];
  });
