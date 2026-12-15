import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import {
  allowTsImports,
  frameworksOf,
  looserRules,
} from "../scripts/ultracite-setup";
import { tree } from "./helpers";

describe("frameworksOf", () => {
  test.each([
    [
      "React and Vite on vitest",
      { devDependencies: { react: "19", vitest: "4" } },
      ["react", "vitest"],
    ],
    [
      "a static React site on bun test",
      { dependencies: { react: "19" } },
      ["jest", "react"],
    ],
    [
      "React Native and Expo",
      { dependencies: { "react-native": "0.8", expo: "54" } },
      ["jest", "react", "react-native"],
    ],
    [
      "Next with Playwright",
      {
        dependencies: { next: "16" },
        devDependencies: { "@playwright/test": "1" },
      },
      ["jest", "next", "playwright", "react"],
    ],
    [
      "no framework (a Hono API on bun test)",
      { dependencies: { hono: "4" } },
      ["jest"],
    ],
    [
      "jest named, not added twice",
      { devDependencies: { jest: "30" } },
      ["jest"],
    ],
    [
      "a peer dependency counts",
      { peerDependencies: { react: "19" } },
      ["jest", "react"],
    ],
  ])("%s", (_name, pkg, want) => {
    expect(frameworksOf(pkg)).toEqual(want);
  });
});

describe("looserRules", () => {
  test("a rule that is off, lower or has other options now is reported; a new or stricter one is not", () => {
    const before = {
      overrides: [],
      rules: {
        a: "deny",
        b: ["deny", { max: 3 }],
        c: "deny",
        d: "allow",
        e: ["deny", "always"],
        g: "deny",
      },
    };
    const after = {
      overrides: [
        { files: ["**/*.spec.ts"], rules: { g: "allow", d: "deny" } },
      ],
      rules: {
        a: "allow",
        b: ["deny", { max: 9 }],
        d: "deny",
        e: ["deny", "always"],
        f: "deny",
        g: "deny",
      },
    };
    expect(looserRules(before, after)).toEqual([
      'a: "deny" -> "allow"',
      'b: ["deny",{"max":3}] -> ["deny",{"max":9}]',
      'c: "deny" -> "unset"',
      'g in **/*.spec.ts: "deny" -> "allow" (override)',
    ]);
  });
});

const base = (text: string): string => {
  const root = tree();
  mkdirSync(root, { recursive: true });
  const file = nodePath.join(root, "tsconfig.base.json");
  writeFileSync(file, text);
  return file;
};

describe("allowTsImports", () => {
  test("adds noEmit and allowImportingTsExtensions once, keeping the other options", () => {
    const file = base('{ // old\n "compilerOptions": { "strict": true } }');
    expect(allowTsImports(file)).toBe(true);
    const options: unknown = JSON.parse(readFileSync(file, "utf-8"));
    expect(options).toEqual({
      compilerOptions: {
        strict: true,
        noEmit: true,
        allowImportingTsExtensions: true,
      },
    });
    expect(allowTsImports(file)).toBe(false);
  });
  test("no file, no change", () => {
    expect(allowTsImports(nodePath.join(tree(), "tsconfig.base.json"))).toBe(
      false
    );
  });
});
