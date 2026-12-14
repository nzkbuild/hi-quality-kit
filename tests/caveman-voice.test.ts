import { expect, test } from "bun:test";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { FALLBACK, appendRules, ultracaveRules } from "../extensions/caveman-voice";
import { tree } from "./helpers";

/** A temp plugins dir whose registry points caveman at a folder holding this ultracave skill file. */
const installed = (skillFile: string): string => {
  const plugins = tree();
  const install = tree({ "skills/ultracave/SKILL.md": skillFile });
  writeFileSync(
    join(plugins, "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "caveman@hi-quality-kit": [
          { scope: "user", installPath: install, version: "5.1.0", installedAt: "x" },
        ],
      },
    }),
  );
  return plugins;
};

test("with no caveman plugin in the registry the built-in rules apply", () => {
  expect(ultracaveRules(tree())).toBe(FALLBACK);
});

test("rules come from the registry's installPath, frontmatter stripped", () => {
  expect(
    ultracaveRules(installed("---\nname: ultracave\n---\n\n# ultracave\n\nFragments only.\n")),
  ).toBe("# ultracave\n\nFragments only.");
});

test("a CRLF skill file is stripped too", () => {
  expect(ultracaveRules(installed("---\r\nname: x\r\n---\r\n\r\nregistered\r\n"))).toBe(
    "registered",
  );
});

test("appendRules keeps the existing system prompt and adds the installed rules", () => {
  const rules = ultracaveRules(installed("---\nname: x\n---\nfrom the installed skill\n"));
  expect(appendRules(rules)({ systemPrompt: ["base"] })).toEqual({
    systemPrompt: ["base", "from the installed skill"],
  });
});

test("the extension loads from an installed copy that has no node_modules", () => {
  const copy = tree();
  cpSync(join(KIT_ROOT, "extensions"), join(copy, "extensions"), { recursive: true });
  cpSync(join(KIT_ROOT, "versions.json"), join(copy, "versions.json"));
  cpSync(join(KIT_ROOT, ".omp-plugin"), join(copy, ".omp-plugin"), { recursive: true });
  mkdirSync(join(copy, "scripts"));
  for (const file of ["code-intel.ts", "cli-table.ts"]) {
    cpSync(join(KIT_ROOT, "scripts", file), join(copy, "scripts", file));
  }
  const loaded = Bun.spawnSync(
    [
      "bun",
      "--no-install",
      "-e",
      `await import(${JSON.stringify(join(copy, "extensions", "caveman-voice.ts"))})`,
    ],
    { cwd: copy },
  );
  expect(loaded.stderr.toString()).toBe("");
  expect(loaded.exitCode).toBe(0);
});
