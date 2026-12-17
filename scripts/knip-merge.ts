// Keeps the project's own knip scope (entries, ignores, workspaces) when init replaces knip.json with the kit's.
import { readFileSync, writeFileSync } from "node:fs";

type Json = unknown;
const isObject = (value: Json): value is Record<string, Json> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const list = (value: Json[]): Json[] => value;

/** Arrays union (kit first), objects merge by key; for any other value the kit's wins. */
export const mergeKnip = (kit: Json, project: Json): Json => {
  if (Array.isArray(kit) && Array.isArray(project)) {
    const items = [...list(kit), ...list(project)];
    const seen = new Set<string>();
    return items.filter((item) => {
      const key = JSON.stringify(item);
      const fresh = !seen.has(key);
      seen.add(key);
      return fresh;
    });
  }
  if (isObject(kit) && isObject(project)) {
    return Object.fromEntries(
      [...new Set([...Object.keys(kit), ...Object.keys(project)])].map(
        (key) => [
          key,
          key in kit && key in project
            ? mergeKnip(kit[key], project[key])
            : (kit[key] ?? project[key]),
        ]
      )
    );
  }
  return kit;
};

/**
 * Writes the kit's knip.json to `dest` with the project's `previous` config text merged in. A project config that
 * cannot be read as JSON (comments) is left to the .bak and reported.
 */
export const adoptProjectKnip = (
  previous: string,
  kitFile: string,
  dest: string
): string[] => {
  try {
    const merged = mergeKnip(
      JSON.parse(readFileSync(kitFile, "utf-8")) as Json,
      JSON.parse(previous) as Json
    );
    writeFileSync(dest, `${JSON.stringify(merged, null, 2)}\n`);
    return ["merged the project's knip.json entries into the kit's"];
  } catch (error) {
    return [
      `WARN could not merge the project's knip.json (${String(error)}); copy its entries from the .bak by hand`,
    ];
  }
};
