import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { KIT_ROOT, versions } from "../scripts/lib";

const Source = z.looseObject({
  ref: z.string(),
  sha: z.string(),
  repo: z.string().optional(),
  url: z.string().optional(),
  path: z.string().optional(),
});
const Catalog = z.object({
  metadata: z.object({ version: z.string() }),
  plugins: z.array(
    z.looseObject({ name: z.string(), version: z.string(), source: z.union([z.string(), Source]) }),
  ),
});
const catalog = Catalog.parse(
  JSON.parse(readFileSync(join(KIT_ROOT, ".omp-plugin", "marketplace.json"), "utf8")),
);

test("the kit version agrees in plugin.json and both marketplace.json places", () => {
  const { version } = z
    .object({ version: z.string() })
    .parse(JSON.parse(readFileSync(join(KIT_ROOT, ".omp-plugin", "plugin.json"), "utf8")));
  expect(catalog.metadata.version).toBe(version);
  expect(catalog.plugins.find((plugin) => plugin.name === "hi-quality-kit")?.version).toBe(version);
});

test("every marketplace plugin matches versions.json and is pinned to a full commit", () => {
  for (const [name, pin] of Object.entries(versions.plugins)) {
    const entry = catalog.plugins.find((plugin) => plugin.name === name);
    expect(entry?.version).toBe(pin.version);
    const source = Source.parse(entry?.source);
    expect(source.sha).toBe(pin.sha);
    expect(source.ref).toBe(pin.ref);
    expect(source.repo ?? source.url).toBe(pin.repo);
    expect(source.path).toBe(pin.path);
    expect(source.sha).toMatch(/^[0-9a-f]{40}$/u);
  }
});

test("dev tools and binaries carry exact versions", () => {
  for (const version of Object.values(versions.devDependencies)) {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/u);
  }
  for (const binary of Object.values(versions.binaries)) {
    for (const asset of Object.values(binary.assets)) {
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/u);
    }
  }
});

test.each([".github", "templates/.github"])(
  "%s: base-run gates ignore the PR's bunfig.toml and .env",
  (dir) => {
    const workflow = readFileSync(join(KIT_ROOT, dir, "workflows", "check.yml"), "utf8");
    // Every script started from the base tree, extracted under $RUNNER_TEMP.
    const baseRuns = workflow
      .split("\n")
      .filter((line) => /\bbun\b.*"\$(?:RUNNER_TEMP|base)\/[^"]*\.ts"/u.test(line));
    expect(baseRuns.length).toBeGreaterThan(0);
    for (const line of baseRuns) {
      expect(line.trim()).toStartWith('bun --no-env-file --config="$RUNNER_TEMP/empty.toml" ');
    }
  },
);

test("CI actions are pinned by commit", () => {
  const workflow = readFileSync(
    join(KIT_ROOT, "templates", ".github", "workflows", "check.yml"),
    "utf8",
  );
  for (const line of workflow.split("\n").filter((row) => row.includes("uses:"))) {
    expect(line).toMatch(/@[0-9a-f]{40} #/u);
  }
});
