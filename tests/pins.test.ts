import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import nodePath from "node:path";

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
    z.looseObject({
      name: z.string(),
      version: z.string(),
      source: z.union([z.string(), Source]),
    })
  ),
});
const catalog = Catalog.parse(
  JSON.parse(
    readFileSync(
      nodePath.join(KIT_ROOT, ".omp-plugin", "marketplace.json"),
      "utf-8"
    )
  )
);

test("the kit version agrees in plugin.json and both marketplace.json places", () => {
  const { version } = z
    .object({ version: z.string() })
    .parse(
      JSON.parse(
        readFileSync(
          nodePath.join(KIT_ROOT, ".omp-plugin", "plugin.json"),
          "utf-8"
        )
      )
    );
  expect(catalog.metadata.version).toBe(version);
  expect(
    catalog.plugins.find((plugin) => plugin.name === "hi-quality-kit")?.version
  ).toBe(version);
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
  "%s: the gates job runs no PR code",
  (dir) => {
    const read = (file: string): string =>
      readFileSync(nodePath.join(KIT_ROOT, dir, file), "utf-8");
    const gates = read("workflows/gates.yml");
    expect(gates).toContain("pull_request_target:");
    expect(gates).toContain("persist-credentials: false");
    expect(gates).not.toMatch(/bun run|\bnpm\b|bunx|\$GITHUB_HEAD_REF/u);
    const runs = gates
      .split("\n")
      .filter((line) =>
        /(?:^|\s)bun (?:install|run|x|--|"|\S+\.ts)/u.test(line)
      );
    expect(runs.length).toBeGreaterThan(0);
    for (const line of runs) {
      expect(line.trim()).toStartWith("env -i ");
      expect(line).toMatch(
        / bun (?:--no-env-file --config="\$RUNNER_TEMP\/empty\.toml" "\$RUNNER_TEMP\/|install --ignore-scripts)/u
      );
    }
    expect(read("workflows/check.yml")).not.toContain("from the base commit");
    const Check = z.object({
      context: z.string(),
      integration_id: z.literal(15_368),
    });
    const { rules } = z
      .object({
        rules: z.array(
          z.object({
            parameters: z
              .object({ required_status_checks: z.array(Check).optional() })
              .optional(),
          })
        ),
      })
      .parse(JSON.parse(read("ruleset.json")));
    const checks = rules.flatMap(
      (rule) => rule.parameters?.required_status_checks ?? []
    );
    expect(checks.map((check) => check.context)).toContain("gates");
  }
);

// GitHub blocks pull_request_target in public repos unless an Actions event policy allows it (the run ends in
// startup_failure with no jobs), so each such workflow ships a policy that allows it for that file only.
test.each([".github", "templates/.github"])(
  "%s: every pull_request_target workflow is allowed by the shipped Actions policy",
  (dir) => {
    const workflows = nodePath.join(KIT_ROOT, dir, "workflows");
    // `on` may be a string, a list or a map of events.
    const On = z.object({
      on: z.union([
        z.string(),
        z.array(z.string()),
        z.record(z.string(), z.unknown()),
      ]),
    });
    const events = (file: string): string[] => {
      const { on } = On.parse(
        Bun.YAML.parse(readFileSync(nodePath.join(workflows, file), "utf-8"))
      );
      if (typeof on === "string") {
        return [on];
      }
      return Array.isArray(on) ? on : Object.keys(on);
    };
    const targeted = readdirSync(workflows)
      .filter((file) => events(file).includes("pull_request_target"))
      .map((file) => `.github/workflows/${file}`);
    expect(targeted.length).toBeGreaterThan(0);
    const policy = z
      .object({
        name: z.literal("hqk-gates-pull-request-target"),
        enforcement: z.literal("active"),
        conditions: z.object({
          workflow_path: z.object({
            include: z.array(z.string()),
            exclude: z.tuple([]),
          }),
        }),
        rules: z.array(
          z.object({
            type: z.literal("restrict_action_events"),
            parameters: z.object({ allowed_events: z.array(z.string()) }),
          })
        ),
      })
      .parse(
        JSON.parse(
          readFileSync(
            nodePath.join(KIT_ROOT, dir, "actions-policy.json"),
            "utf-8"
          )
        )
      );
    expect(policy.conditions.workflow_path.include).toEqual(targeted);
    expect(
      policy.rules.flatMap((rule) => rule.parameters.allowed_events)
    ).toEqual(["pull_request_target"]);
  }
);

test("the template gates job scans secrets with the base's gitleaks config, isolated", () => {
  const gates = readFileSync(
    nodePath.join(KIT_ROOT, "templates/.github/workflows/gates.yml"),
    "utf-8"
  );
  expect(gates).toMatch(
    /gitleaks_8\.30\.1_linux_x64\.tar\.gz\n.*[0-9a-f]{64} {2}gl\.tgz" \| sha256sum -c -/u
  );
  const scan = gates
    .split("\n")
    .filter((line) => line.includes('gitleaks" git '));
  expect(scan).toHaveLength(1);
  expect(scan[0]?.trim()).toStartWith("env -i ");
  expect(scan[0]).toContain('--config="$RUNNER_TEMP/base/.gitleaks.toml"');
  expect(scan[0]).toContain(
    '--gitleaks-ignore-path="$RUNNER_TEMP/base/.gitleaksignore"'
  );
  expect(scan[0]).toContain("GIT_ATTR_SOURCE=");
  // A merge commit's own changes and NUL-byte files: the whole PR diff, as text, through stdin.
  const piped = gates.split("\n").filter((line) => line.includes(" stdin "));
  expect(piped).toHaveLength(1);
  expect(piped[0]?.trim()).toStartWith(
    'git -C "$repo" -c core.attributesFile=/dev/null diff -a '
  );
  expect(piped[0]).toContain('"origin/$BASE_REF...$HEAD_SHA" | env -i ');
  for (const line of [...scan, ...piped]) {
    expect(line).toContain('--config="$RUNNER_TEMP/base/.gitleaks.toml"');
    expect(line).toContain(
      '--gitleaks-ignore-path="$RUNNER_TEMP/base/.gitleaksignore"'
    );
  }
  // gitleaks loads the scanned repo's .gitleaksignore too, so the PR's copy is removed before any scan.
  const lines = gates.split("\n").map((line) => line.trim());
  const removed = lines.indexOf('rm -f "$repo/.gitleaksignore"');
  expect(removed).toBeGreaterThan(-1);
  expect(removed).toBeLessThan(
    lines.findIndex((line) => line.includes('gitleaks" git '))
  );
  expect(scan[0]).toContain('--log-opts="-a -m origin/$BASE_REF..$HEAD_SHA"');
  expect(lines.indexOf("set -o pipefail")).toBeGreaterThan(-1);
  expect(lines.indexOf("set -o pipefail")).toBeLessThan(removed);
  // No base config: gitleaks' default rules, never an empty file (which has no rules).
  expect(gates).toContain(
    String.raw`.gitleaks.toml" 2>/dev/null || printf '[extend]\nuseDefault = true\n' >`
  );
});

test.each(["check.yml", "gates.yml"])(
  "CI actions in %s are pinned by commit",
  (file) => {
    const workflow = readFileSync(
      nodePath.join(KIT_ROOT, "templates", ".github", "workflows", file),
      "utf-8"
    );
    for (const line of workflow
      .split("\n")
      .filter((row) => row.includes("uses:"))) {
      expect(line).toMatch(/@[0-9a-f]{40} #/u);
    }
  }
);

test("every stack plugin names a pinned plugin", () => {
  for (const names of Object.values(versions.stackPlugins)) {
    for (const name of names) {
      expect(versions.plugins).toHaveProperty(name);
    }
  }
});

test("the core rule sets up the pinned ultracite", () => {
  const rule = readFileSync(
    nodePath.join(KIT_ROOT, "rules", "hqk-core.md"),
    "utf-8"
  );
  expect(rule).toContain(
    `ultracite@${versions.devDependencies["ultracite"]} init`
  );
});
