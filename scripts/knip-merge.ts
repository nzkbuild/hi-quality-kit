// Keeps the project's own knip scope (entry, project, paths, workspaces) when init replaces knip.json with the
// kit's. Anything that loosens the gate (ignore*, exclude, include, rules) is never carried over: it stays in
// the .bak and needs an owner row.
import { readFileSync, writeFileSync } from "node:fs";

type Json = unknown;
type Obj = Record<string, Json>;
const isObject = (value: Json): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const SCOPE = new Set(["entry", "project", "paths"]);

const union = (kit: Json, project: Json): Json => {
  const items: Json[] = [
    ...(Array.isArray(kit) ? (kit as Json[]) : []),
    ...(Array.isArray(project) ? (project as Json[]) : []),
  ];
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = JSON.stringify(item);
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
};

const mergeScope = (
  kit: Obj,
  project: Obj,
  prefix: string
): { merged: Obj; left: string[] } => {
  const merged: Obj = { ...kit };
  const left: string[] = [];
  for (const [key, value] of Object.entries(project)) {
    if (key === "paths" && isObject(value)) {
      merged[key] = { ...(isObject(kit[key]) ? kit[key] : {}), ...value };
    } else if (SCOPE.has(key) && key !== "paths") {
      merged[key] = union(kit[key], value);
    } else if (key !== "workspaces" || prefix !== "") {
      left.push(`${prefix}${key}`);
    }
  }
  return { merged, left };
};

/** The kit's config plus the project's entry/project/paths/workspaces; `left` names every key not carried. */
export const mergeKnip = (
  kit: Obj,
  project: Obj
): { merged: Obj; left: string[] } => {
  const { merged, left } = mergeScope(kit, project, "");
  const kitSpaces = isObject(kit["workspaces"]) ? kit["workspaces"] : {};
  const mySpaces = isObject(project["workspaces"]) ? project["workspaces"] : {};
  const spaces: Obj = { ...kitSpaces };
  for (const [name, value] of Object.entries(mySpaces)) {
    const mine = isObject(value) ? value : {};
    const base = isObject(kitSpaces[name]) ? kitSpaces[name] : {};
    const result = mergeScope(base, mine, `workspaces["${name}"].`);
    spaces[name] = result.merged;
    left.push(...result.left);
  }
  if (Object.keys(spaces).length > 0) {
    merged["workspaces"] = spaces;
  }
  return { merged, left };
};

/**
 * Writes the kit's knip.json to `dest` with the project's `previous` config text merged in. A project config that
 * cannot be read as JSON (comments) is left to the .bak and reported, as is each key not carried over.
 */
export const adoptProjectKnip = (
  previous: string,
  kitFile: string,
  dest: string
): string[] => {
  try {
    const kit: Json = JSON.parse(readFileSync(kitFile, "utf-8"));
    const mine: Json = JSON.parse(previous);
    if (!isObject(kit) || !isObject(mine)) {
      throw new Error("not a JSON object");
    }
    const { merged, left } = mergeKnip(kit, mine);
    writeFileSync(dest, `${JSON.stringify(merged, null, 2)}\n`);
    return [
      "merged the project's knip entry/project/paths/workspaces into the kit's",
      ...left.map(
        (key) =>
          `WARN knip.json: "${key}" left in knip.json.bak; merge by hand; needs an owner row`
      ),
    ];
  } catch (error) {
    return [
      `WARN could not merge the project's knip.json (${String(error)}); copy its entries from the .bak by hand`,
    ];
  }
};
