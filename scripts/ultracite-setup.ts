// Project lint setup that init-project.ts does for Ultracite: which framework presets a project gets, how an
// upgrade's effective rules compare with the old ones, and the tsconfig option the TS configs need.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

import { run } from "./lib";
import { Deps } from "./project-setup";

// `ultracite init --frameworks` maps a dependency to presets the same way (ultracite 8.3.2).
const DEPENDENCY_PRESETS: Record<string, string[]> = {
  "@angular/core": ["angular"],
  "@builder.io/qwik": ["qwik"],
  "@nestjs/core": ["nestjs"],
  "@playwright/test": ["playwright"],
  "@qwik.dev/core": ["qwik"],
  "@remix-run/node": ["remix"],
  "@remix-run/react": ["react", "remix"],
  "@tanstack/react-query": ["react", "tanstack"],
  "@tanstack/react-router": ["react", "tanstack"],
  "@tanstack/react-start": ["react", "tanstack"],
  astro: ["astro"],
  cypress: ["cypress"],
  "drizzle-orm": ["drizzle"],
  jest: ["jest"],
  next: ["react", "next"],
  nuxt: ["vue"],
  react: ["react"],
  "react-native": ["react", "react-native"],
  "react-router": ["react", "remix"],
  "solid-js": ["solid"],
  storybook: ["storybook"],
  svelte: ["svelte"],
  vitest: ["vitest"],
  vue: ["vue"],
};

const WithPeers = Deps.extend({
  peerDependencies: z.record(z.string(), z.string()).optional(),
});
/**
 * The Ultracite framework presets for a package.json, picked from its dependencies. Kit projects test with
 * `bun test`, whose files read like Jest's, so a project with neither jest nor vitest gets the `jest` preset.
 */
export const frameworksOf = (pkg: unknown): string[] => {
  const deps = WithPeers.parse(pkg);
  const names = [
    ...Object.keys(deps.dependencies ?? {}),
    ...Object.keys(deps.devDependencies ?? {}),
    ...Object.keys(deps.peerDependencies ?? {}),
  ];
  const found = new Set(
    names.flatMap((name) => DEPENDENCY_PRESETS[name] ?? [])
  );
  if (!found.has("jest") && !found.has("vitest")) {
    found.add("jest");
  }
  return [...found].toSorted();
};

const Printed = z.object({
  rules: z.record(z.string(), z.unknown()),
  overrides: z
    .array(
      z.object({
        files: z.array(z.string()),
        rules: z.record(z.string(), z.unknown()).default({}),
      })
    )
    .default([]),
});
export type Config = z.infer<typeof Printed>;

/** The effective rules and overrides oxlint resolves in `cwd` (its own config discovery), or undefined without a working oxlint. */
export const printedConfig = (cwd: string): Config | undefined => {
  const bin = nodePath.join(cwd, "node_modules", ".bin", "oxlint");
  if (!existsSync(bin)) {
    return undefined;
  }
  const out = run([bin, "--print-config"], cwd);
  return out.code === 0 ? Printed.parse(JSON.parse(out.stdout)) : undefined;
};

const severity = (value: unknown): string =>
  JSON.stringify(Array.isArray(value) ? value[0] : value);
const ON = new Set(['"deny"', '"error"', '"warn"', "2", "1"]);

/**
 * Rules that were on before and are off, lower or changed in their options after, and overrides that now relax a
 * rule that was on: what an owner must approve.
 */
export const looserRules = (before: Config, after: Config): string[] => {
  const known = new Set(
    before.overrides.flatMap((item) =>
      Object.entries(item.rules).map(([rule, value]) =>
        JSON.stringify([item.files, rule, value])
      )
    )
  );
  const rules = Object.entries(before.rules)
    .filter(([, value]) => ON.has(severity(value)))
    .filter(
      ([rule, value]) =>
        !ON.has(severity(after.rules[rule])) ||
        JSON.stringify(after.rules[rule]) !== JSON.stringify(value)
    )
    .map(
      ([rule, value]) =>
        `${rule}: ${JSON.stringify(value)} -> ${JSON.stringify(after.rules[rule] ?? "unset")}`
    );
  const overrides = after.overrides.flatMap((item) =>
    Object.entries(item.rules)
      .filter(([rule, value]) => {
        const was = before.rules[rule];
        return (
          ON.has(severity(was)) &&
          !known.has(JSON.stringify([item.files, rule, value])) &&
          (!ON.has(severity(value)) ||
            JSON.stringify(value) !== JSON.stringify(was))
        );
      })
      .map(
        ([rule, value]) =>
          `${rule} in ${item.files.join(", ")}: ${JSON.stringify(before.rules[rule])} -> ${JSON.stringify(value)} (override)`
      )
  );
  return [...rules, ...overrides];
};

/**
 * The TS configs import each other with a `.ts` extension, which TypeScript allows only with these two options.
 * Returns true when the file was changed.
 */
export const allowTsImports = (tsconfigBase: string): boolean => {
  if (!existsSync(tsconfigBase)) {
    return false;
  }
  const config: unknown = Bun.JSONC.parse(readFileSync(tsconfigBase, "utf-8"));
  const parsed = z
    .looseObject({ compilerOptions: z.looseObject({}).default({}) })
    .parse(config);
  const options = parsed.compilerOptions;
  if (options["allowImportingTsExtensions"] === true) {
    return false;
  }
  writeFileSync(
    tsconfigBase,
    `${JSON.stringify(
      {
        ...parsed,
        compilerOptions: {
          ...options,
          noEmit: true,
          allowImportingTsExtensions: true,
        },
      },
      null,
      2
    )}\n`
  );
  return true;
};
