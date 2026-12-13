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

test.each([".github", "templates/.github"])("%s: the gates job runs no PR code", (dir) => {
  const read = (file: string): string => readFileSync(join(KIT_ROOT, dir, file), "utf8");
  const gates = read("workflows/gates.yml");
  expect(gates).toContain("pull_request_target:");
  expect(gates).toContain("persist-credentials: false");
  expect(gates).not.toMatch(/bun run|\bnpm\b|bunx|\$GITHUB_HEAD_REF/u);
  const runs = gates
    .split("\n")
    .filter((line) => /(?:^|\s)bun (?:install|run|x|--|"|\S+\.ts)/u.test(line));
  expect(runs.length).toBeGreaterThan(0);
  for (const line of runs) {
    expect(line.trim()).toStartWith("env -i ");
    expect(line).toMatch(
      / bun (?:--no-env-file --config="\$RUNNER_TEMP\/empty\.toml" "\$RUNNER_TEMP\/|install --ignore-scripts)/u,
    );
  }
  expect(read("workflows/check.yml")).not.toContain("from the base commit");
  const Check = z.object({ context: z.string(), integration_id: z.literal(15368) });
  const { rules } = z
    .object({
      rules: z.array(
        z.object({
          parameters: z.object({ required_status_checks: z.array(Check).optional() }).optional(),
        }),
      ),
    })
    .parse(JSON.parse(read("ruleset.json")));
  const checks = rules.flatMap((rule) => rule.parameters?.required_status_checks ?? []);
  expect(checks.map((check) => check.context)).toContain("gates");
});

test("the template gates job scans secrets with the base's gitleaks config, isolated", () => {
  const gates = readFileSync(join(KIT_ROOT, "templates/.github/workflows/gates.yml"), "utf8");
  expect(gates).toMatch(
    /gitleaks_8\.30\.1_linux_x64\.tar\.gz\n.*[0-9a-f]{64} {2}gl\.tgz" \| sha256sum -c -/u,
  );
  const scan = gates.split("\n").filter((line) => line.includes(" git --"));
  expect(scan).toHaveLength(1);
  expect(scan[0]?.trim()).toStartWith("env -i ");
  expect(scan[0]).toContain('--config="$RUNNER_TEMP/base/.gitleaks.toml"');
  expect(scan[0]).toContain('--gitleaks-ignore-path="$RUNNER_TEMP/base/.gitleaksignore"');
  expect(scan[0]).toContain("GIT_ATTR_SOURCE=");
});

test.each(["check.yml", "gates.yml"])("CI actions in %s are pinned by commit", (file) => {
  const workflow = readFileSync(join(KIT_ROOT, "templates", ".github", "workflows", file), "utf8");
  for (const line of workflow.split("\n").filter((row) => row.includes("uses:"))) {
    expect(line).toMatch(/@[0-9a-f]{40} #/u);
  }
});
