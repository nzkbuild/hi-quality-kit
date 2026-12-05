import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";

// Every repo path the agent rules and README point at must exist.
test.each(["AGENTS.md", "README.md", "METHOD.md"])("paths named in %s resolve", (doc) => {
  const text = readFileSync(join(KIT_ROOT, doc), "utf8");
  const paths = [
    ...text.matchAll(
      /`((?:scripts|templates|skills|tests)\/[\w./-]+|[A-Z-]+\.md|versions\.json)`/gu,
    ),
  ]
    .map((match) => match[1])
    .filter((path): path is string => path !== undefined && !path.includes("<"));
  expect(paths.length).toBeGreaterThan(0);
  const missing = paths.filter((path) => {
    const inKit = existsSync(join(KIT_ROOT, path));
    // Project docs (PRD.md, LINT.md …) live in templates/docs.
    return (
      !inKit &&
      !existsSync(join(KIT_ROOT, "templates", "docs", path)) &&
      !existsSync(join(KIT_ROOT, "templates", path))
    );
  });
  expect(missing).toEqual([]);
});
