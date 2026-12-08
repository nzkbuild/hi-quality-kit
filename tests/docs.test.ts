import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { hedgeViolation } from "../templates/.omp/hooks/pre/guard";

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

// The README's "What is in here" rows list every skill, agent, extension and script, so a new file cannot hide.
test.each([
  ["skills", ""],
  ["agents", ".md"],
  ["extensions", ".ts"],
  ["scripts", ""],
])("README row `%s/` names every entry", (dir, strip) => {
  const row = readFileSync(join(KIT_ROOT, "README.md"), "utf8")
    .split("\n")
    .find((line) => line.startsWith(`| \`${dir}/\``));
  const missing = readdirSync(join(KIT_ROOT, dir))
    .map((name) => (strip === "" ? name : name.replace(strip, "")))
    .filter((name) => !(row ?? "").includes(`\`${name}\``));
  expect(missing).toEqual([]);
});

test("no Markdown the agent reads hedges", () => {
  const files = [...new Bun.Glob("**/*.md").scanSync({ cwd: KIT_ROOT, dot: true })].filter(
    (file) => !file.startsWith("node_modules/"),
  );
  const hedged = files.flatMap((file) => {
    const line = hedgeViolation(readFileSync(join(KIT_ROOT, file), "utf8"));
    return line === undefined ? [] : [`${file}: ${line}`];
  });
  expect(hedged).toEqual([]);
});
