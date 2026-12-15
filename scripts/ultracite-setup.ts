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

const Printed = z.object({ rules: z.record(z.string(), z.unknown()) });

/** The effective rules oxlint resolves in `cwd` (its own config discovery), or undefined without a working oxlint. */
export const printedRules = (
  cwd: string
): Record<string, unknown> | undefined => {
  const bin = nodePath.join(cwd, "node_modules", ".bin", "oxlint");
  if (!existsSync(bin)) {
    return undefined;
  }
  const out = run([bin, "--print-config"], cwd);
  return out.code === 0
    ? Printed.parse(JSON.parse(out.stdout)).rules
    : undefined;
};

const severity = (value: unknown): string =>
  JSON.stringify(Array.isArray(value) ? value[0] : value);
const ON = new Set(['"deny"', '"error"', '"warn"', "2", "1"]);

/** Rules that were on before and are off, lower or changed in their options after; what an owner must approve. */
export const looserRules = (
  before: Record<string, unknown>,
  after: Record<string, unknown>
): string[] =>
  Object.entries(before)
    .filter(([, value]) => ON.has(severity(value)))
    .filter(
      ([rule, value]) =>
        !ON.has(severity(after[rule])) ||
        JSON.stringify(after[rule]) !== JSON.stringify(value)
    )
    .map(
      ([rule, value]) =>
        `${rule}: ${JSON.stringify(value)} -> ${JSON.stringify(after[rule] ?? "unset")}`
    );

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
