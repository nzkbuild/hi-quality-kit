import { afterAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

import old from "./fixtures/oxlint-template-old-rules.json";

const root = nodePath.join(import.meta.dir, "..");
const templates = nodePath.join(root, "templates");
const KIT_FILES = [
  "oxlint.config.ts",
  "oxlint.kit.ts",
  "oxlint.presets.ts",
  "oxlint.project.ts",
];
const printed = z.object({
  rules: z.record(z.string(), z.unknown()),
  overrides: z
    .array(z.object({ rules: z.record(z.string(), z.unknown()).optional() }))
    .optional(),
});
// Every framework preset the template can load, read from its own import list.
const ALL = [
  ...readFileSync(
    nodePath.join(templates, "oxlint.presets.ts"),
    "utf-8"
  ).matchAll(/ultracite\/oxlint\/(?<name>[\w-]+)"/gu),
];

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The template config needs node_modules, so each project lives in a folder under the kit.
const project = (over: Record<string, unknown>) => {
  const dir = mkdtempSync(nodePath.join(root, ".tmp-oxlint-"));
  dirs.push(dir);
  for (const file of KIT_FILES) {
    cpSync(nodePath.join(templates, file), nodePath.join(dir, file));
  }
  const base: unknown = JSON.parse(
    readFileSync(nodePath.join(templates, "oxlint.project.json"), "utf-8")
  );
  writeFileSync(
    nodePath.join(dir, "oxlint.project.json"),
    JSON.stringify({ ...z.looseObject({}).parse(base), ...over })
  );
  return Bun.spawnSync(
    [
      nodePath.join(root, "node_modules/.bin/oxlint"),
      "-c",
      "oxlint.config.ts",
      "--print-config",
    ],
    { cwd: dir, stdout: "pipe", stderr: "pipe" }
  );
};

const output = (proc: ReturnType<typeof project>): string =>
  `${proc.stdout.toString()}${proc.stderr.toString()}`;

const effective = (over: Record<string, unknown>) => {
  const proc = project(over);
  expect(proc.stderr.toString()).toBe("");
  expect(proc.exitCode).toBe(0);
  return printed.parse(JSON.parse(proc.stdout.toString()));
};

const settings = (config: z.infer<typeof printed>): Set<string> =>
  new Set(
    (config.overrides ?? []).flatMap((item) =>
      Object.entries(item.rules ?? {}).map(([rule, value]) =>
        JSON.stringify([rule, value])
      )
    )
  );

describe("the template oxlint config keeps every rule the old template enabled", () => {
  test.each([
    ["no framework", []],
    ["React and Vite", ["react", "vitest"]],
    ["a static React site on bun test", ["react", "jest"]],
    ["React Native and Expo", ["react", "react-native", "jest"]],
    ["Next with Playwright", ["react", "next", "playwright", "jest"]],
    ["every preset at once", ALL.map((match) => match.groups?.["name"] ?? "")],
  ])(
    "%s: same value for each rule, no override dropped",
    (_name, frameworks) => {
      const now = effective({ frameworks });
      // The React preset runs this rule with `forms: true` on top of the old default: stricter, so kept.
      const stricter = new Map([
        ["react/jsx-no-target-blank", ["deny", { forms: true }]],
      ]);
      const loosened = Object.entries(old.rules).filter(
        ([name, value]) =>
          JSON.stringify(now.rules[name]) !== JSON.stringify(value) &&
          JSON.stringify(now.rules[name]) !== JSON.stringify(stricter.get(name))
      );
      expect(loosened).toEqual([]);
      const kept = settings(now);
      const dropped = old.overrides.flatMap((item) =>
        Object.entries(item.rules)
          .map(([rule, value]) => JSON.stringify([rule, value]))
          .filter((setting) => !kept.has(setting))
      );
      expect(dropped).toEqual([]);
    }
  );
});

describe("oxlint.project.json", () => {
  test("a rule the kit already sets is refused at a plain level", () => {
    for (const level of ["error", "off", "warn"]) {
      const proc = project({ rules: { "eslint/max-lines": level } });
      expect(proc.exitCode).not.toBe(0);
      expect(output(proc)).toContain(
        "eslint/max-lines is already set by the kit"
      );
    }
  });
  test("a core rule named without its eslint/ scope is refused too", () => {
    const proc = project({ rules: { "no-console": "error" } });
    expect(proc.exitCode).not.toBe(0);
    expect(output(proc)).toContain("no-console is already set by the kit");
  });
  test("an override naming a rule a preset sets is refused", () => {
    const proc = project({
      overrides: [
        { files: ["**/*.ts"], rules: { "react/button-has-type": "off" } },
      ],
      frameworks: ["react"],
    });
    expect(proc.exitCode).not.toBe(0);
  });
  test("a kit rule may be tuned with options at error, and the project's options win", () => {
    const config = effective({
      rules: { "eslint/max-params": ["error", { max: 2 }] },
    });
    expect(config.rules["max-params"]).toEqual(["deny", { max: 2 }]);
    const proc = project({
      rules: { "eslint/max-params": ["off", { max: 2 }] },
    });
    expect(proc.exitCode).not.toBe(0);
  });
  test("an unknown framework and an unknown key are refused", () => {
    expect(output(project({ frameworks: ["cobol"] }))).toContain(
      'unknown framework "cobol"'
    );
    expect(output(project({ categories: {} }))).toContain("expected {");
  });
});

const lint = (dir: string, config: string): Set<string> => {
  const proc = Bun.spawnSync(
    [
      nodePath.join(root, "node_modules/.bin/oxlint"),
      "-c",
      config,
      "-f",
      "json",
      ".",
    ],
    { cwd: dir, stdout: "pipe", stderr: "pipe" }
  );
  const report = z
    .object({
      diagnostics: z.array(
        z.object({
          filename: z.string(),
          code: z.string().optional(),
          message: z.string(),
        })
      ),
    })
    .parse(JSON.parse(proc.stdout.toString()));
  return new Set(
    report.diagnostics.map((d) => `${d.filename} ${d.code ?? d.message}`)
  );
};

// Behaviour, not config: each path below holds lines the old template flagged. Whatever the old config flagged,
// the new one still flags, so no ignore pattern or override can have loosened it.
describe("the template flags in every path what the old template flagged", () => {
  const LINES = [
    "debugger;",
    "export const f = function () {};",
    "export var v = 1;",
    "console.log(1);",
    "export const n = parseInt('1');",
    "export const t = () => { if (Date.now() > 1) { expect(1).toBe(1); } };",
    "export const d = () => __dirname;",
    "let ref: number | undefined; export const read = () => ref;",
    "export const e = function () {};",
  ].join("\n");
  const PATHS = [
    "src/a.ts",
    "src/a.spec.ts",
    "src/a.test.ts",
    "src/__tests__/b.ts",
    "src/__tests__/b.test.ts",
    "src/pay.gen.ts",
    "src/pay.generated.ts",
    "src/auto.auto.ts",
    "src/codegen/a.ts",
    "src/generated/a.ts",
    "src/__generated__/a.ts",
    "build/a.ts",
    "out/a.ts",
    "coverage/a.ts",
    "dist/a.ts",
    "public/build/a.ts",
    "src/app/build/a.ts",
    "packages/build/a.ts",
    "src/design/a.ts",
    "e2e/a.ts",
    "scripts/a.ts",
    "src/routes/a.tsx",
    "src/routes/My_Route.tsx",
    "src/b.astro",
    "src/c.spec.tsx",
    "src/c.jsx",
    "src/schema.d.ts",
    "src/graphql-types.ts",
  ];
  test("same diagnostics or more, with every framework preset on", () => {
    const dir = mkdtempSync(nodePath.join(root, ".tmp-oxlint-"));
    dirs.push(dir);
    for (const file of KIT_FILES) {
      cpSync(nodePath.join(templates, file), nodePath.join(dir, file));
    }
    writeFileSync(
      nodePath.join(dir, "oxlint.project.json"),
      JSON.stringify({
        frameworks: ALL.map((match) => match.groups?.["name"] ?? ""),
        ignorePatterns: [],
        jsPlugins: [],
        rules: {},
        overrides: [],
      })
    );
    cpSync(
      nodePath.join(root, "tests/fixtures/old-configs/oxlintrc.json"),
      nodePath.join(dir, "old.oxlintrc.json")
    );
    for (const path of PATHS) {
      mkdirSync(nodePath.dirname(nodePath.join(dir, path)), {
        recursive: true,
      });
      writeFileSync(nodePath.join(dir, path), LINES);
    }
    const before = lint(dir, "old.oxlintrc.json");
    const after = lint(dir, "oxlint.config.ts");
    expect(before.size).toBeGreaterThan(PATHS.length);
    expect([...before].filter((finding) => !after.has(finding))).toEqual([]);
  });
});

const Preset = z.object({
  default: z.object({
    overrides: z
      .array(
        z.object({
          files: z.array(z.string()),
          rules: z.record(z.string(), z.unknown()).optional(),
        })
      )
      .optional(),
  }),
});
const level = (value: unknown): number => {
  const head = Array.isArray(value) ? value[0] : value;
  if (head === "off" || head === "allow" || head === 0) {
    return 0;
  }
  return head === "warn" || head === 1 ? 1 : 2;
};
const asError = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item: unknown, i: number): unknown =>
      i === 0 ? asError(item) : item
    );
  }
  return value === "deny" ? "error" : value;
};
const scoped = (rule: string): string => {
  const name = rule.replaceAll("_", "-");
  return name.includes("/") ? name : `eslint/${name}`;
};

describe("Ultracite's own overrides never relax a rule the old template ran", () => {
  test("each relaxation in core or a framework preset is restored by a kit override", async () => {
    const { kitOverrides } = z
      .object({
        kitOverrides: z.array(
          z.object({
            files: z.array(z.string()),
            rules: z.record(z.string(), z.unknown()).optional(),
          })
        ),
      })
      .parse(await import("../templates/oxlint.kit.ts"));
    const restored = new Set(
      kitOverrides.flatMap((item) =>
        Object.entries(item.rules ?? {}).map(([rule, value]) =>
          JSON.stringify([item.files, scoped(rule), asError(value)])
        )
      )
    );
    const oldRules = new Map(
      Object.entries(old.rules).map(([rule, value]) => [scoped(rule), value])
    );
    const names = ["core", ...ALL.map((match) => match.groups?.["name"] ?? "")];
    const missing: string[] = [];
    for (const name of names) {
      const preset = Preset.parse(await import(`ultracite/oxlint/${name}`));
      for (const item of preset.default.overrides ?? []) {
        for (const [rule, value] of Object.entries(item.rules ?? {})) {
          const was = oldRules.get(scoped(rule));
          const relaxed =
            was !== undefined &&
            level(was) > 0 &&
            (level(value) < 2 ||
              JSON.stringify(asError(value)) !== JSON.stringify(asError(was)));
          const stricter =
            JSON.stringify(asError(value)) === '["error",{"forms":true}]';
          if (
            relaxed &&
            !stricter &&
            !restored.has(
              JSON.stringify([item.files, scoped(rule), asError(was)])
            )
          ) {
            missing.push(`${name}: ${rule} in ${item.files.join(", ")}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
