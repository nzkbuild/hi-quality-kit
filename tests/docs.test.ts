import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import nodePath from "node:path";

import { KIT_ROOT } from "../scripts/lib";

// Every repo path the agent rules and README point at must exist.
test.each(["AGENTS.md", "rules/hqk-core.md", "README.md", "METHOD.md"])(
  "paths named in %s resolve",
  (doc) => {
    const text = readFileSync(nodePath.join(KIT_ROOT, doc), "utf-8");
    const paths = [
      ...text.matchAll(
        /`(?<path>(?:scripts|templates|skills|tests)\/[\w./-]+|[A-Z-]+\.md|versions\.json)`/gu
      ),
    ]
      .map((match) => match.groups?.["path"])
      .filter(
        (path): path is string => path !== undefined && !path.includes("<")
      );
    expect(paths.length).toBeGreaterThan(0);
    const missing = paths.filter((path) => {
      const inKit = existsSync(nodePath.join(KIT_ROOT, path));
      // Project docs (PRD.md, TRD.md …) live in templates/docs.
      return (
        !inKit &&
        !existsSync(nodePath.join(KIT_ROOT, "templates", "docs", path)) &&
        !existsSync(nodePath.join(KIT_ROOT, "templates", path))
      );
    });
    expect(missing).toEqual([]);
  }
);

test.each([
  ["skills", ""],
  ["agents", ".md"],
  ["extensions", ".ts"],
  ["scripts", ""],
])("README row `%s/` names every entry", (dir, strip) => {
  const row = readFileSync(nodePath.join(KIT_ROOT, "README.md"), "utf-8")
    .split("\n")
    .find((line) => line.startsWith(`| \`${dir}/\``));
  expect(row).toBeDefined();
  const missing = readdirSync(nodePath.join(KIT_ROOT, dir))
    .map((name) => name.replace(strip, ""))
    .filter((name) => !(row ?? "").includes(`\`${name}\``));
  expect(missing).toEqual([]);
});
