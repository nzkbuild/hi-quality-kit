import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseRuleAgents, ruleAppliesToAgent } from "@oh-my-pi/pi-coding-agent/capability/rule";
import { z } from "zod";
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

test.each([
  ["skills", ""],
  ["agents", ".md"],
  ["extensions", ".ts"],
  ["scripts", ""],
])("README row `%s/` names every entry", (dir, strip) => {
  const row = readFileSync(join(KIT_ROOT, "README.md"), "utf8")
    .split("\n")
    .find((line) => line.startsWith(`| \`${dir}/\``));
  expect(row).toBeDefined();
  const missing = readdirSync(join(KIT_ROOT, dir))
    .map((name) => name.replace(strip, ""))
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

test("every judged rule has a confirmed yes and no case, and every case names a shipped rule", () => {
  const rules = join(KIT_ROOT, "templates", ".agents", "rules");
  const judged = readdirSync(rules)
    .filter((file) => /^question: /mu.test(readFileSync(join(rules, file), "utf8")))
    .map((file) => file.replace(/\.md$/u, ""));
  const { cases } = z
    .object({ cases: z.array(z.object({ rule: z.string(), yes: z.boolean() })) })
    .parse(JSON.parse(readFileSync(join(KIT_ROOT, "tests", "rule-cases.json"), "utf8")));
  const missing = judged.filter(
    (rule) =>
      !cases.some((c) => c.rule === rule && c.yes) || !cases.some((c) => c.rule === rule && !c.yes),
  );
  expect(missing).toEqual([]);
  expect(cases.filter((c) => !judged.includes(c.rule)).map((c) => c.rule)).toEqual([]);
});

test("the skipped-steps judge skips read-only reviewers and investigators, not agents that write", () => {
  const text = readFileSync(
    join(KIT_ROOT, "templates", ".agents", "rules", "hqk-no-skipped-steps.md"),
    "utf8",
  );
  const { agents } = z
    .object({ agents: z.unknown() })
    .parse(Bun.YAML.parse(text.split("---")[1] ?? ""));
  const patterns = parseRuleAgents(agents) ?? [];
  const applies = (name: string): boolean => ruleAppliesToAgent({ agents: patterns }, name);
  expect(patterns).toHaveLength(1);
  expect(
    [
      "scout",
      "reviewer",
      "approach-reviewer",
      "interface-reviewer",
      "security-auditor",
      "thermo-nuclear-code-quality-review",
      "comment-sicko",
      "cavecrew-investigator",
      "codebase-memory-scout",
    ].filter((name) => applies(name)),
  ).toEqual([]);
  expect(
    ["main", "sub", "task", "verify-driver", "cavecrew-builder"].every((name) => applies(name)),
  ).toBe(true);
});

test("every project agent, subagents included, gets LSP diagnostics after each edit", () => {
  const config = Bun.YAML.parse(
    readFileSync(join(KIT_ROOT, "templates", ".omp", "config.yml"), "utf8"),
  );
  expect(config).toMatchObject({ lsp: { diagnosticsOnEdit: true }, task: { enableLsp: true } });
});

test("templates/.gitignore ignores verification scratch", () => {
  const lines = readFileSync(join(KIT_ROOT, "templates", ".gitignore"), "utf8").split("\n");
  expect(lines).toContain(".omp/scratch/");
});
