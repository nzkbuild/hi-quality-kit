import { expect, test } from "bun:test";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import cavemanVoice, { FALLBACK, ultracaveRules } from "../extensions/caveman-voice";
import type { ExtensionHandler } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { tree } from "./helpers";

declare class BivariantHandler {
  call(event: unknown, ctx: unknown): unknown;
}
type Handler = BivariantHandler["call"];

const skill = (plugins: string, body: string): void => {
  const dir = join(
    plugins,
    "cache",
    "plugins",
    "hi-quality-kit___caveman___5.1.0",
    "skills",
    "ultracave",
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), body);
};

test("with no caveman plugin installed the built-in rules apply", () => {
  expect(ultracaveRules(tree())).toBe(FALLBACK);
});

test("rules come from the installed caveman skill, frontmatter stripped", () => {
  const plugins = tree();
  skill(plugins, "---\nname: ultracave\n---\n\n# ultracave\n\nFragments only.\n");
  expect(ultracaveRules(plugins)).toBe("# ultracave\n\nFragments only.");
});

test("a CRLF skill file is stripped too, and the registry's installPath wins over the cache scan", () => {
  const plugins = tree();
  skill(plugins, "---\r\nname: x\r\n---\r\n\r\nscanned\r\n");
  const other = tree({ "skills/ultracave/SKILL.md": "---\r\nname: x\r\n---\r\nregistered\r\n" });
  expect(ultracaveRules(plugins)).toBe("scanned");
  writeFileSync(
    join(plugins, "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "caveman@hi-quality-kit": [
          { scope: "user", installPath: other, version: "5.1.0", installedAt: "x" },
        ],
      },
    }),
  );
  expect(ultracaveRules(plugins)).toBe("registered");
});

test("before_agent_start appends the rules to the system prompt, keeping what is there", () => {
  const handlers = new Map<string, Handler>();
  const plugins = tree();
  skill(plugins, "---\nname: ultracave\n---\nfrom the installed skill\n");
  cavemanVoice(
    {
      on: <E, R>(name: string, handler: ExtensionHandler<E, R>): void => {
        handlers.set(name, handler);
      },
    },
    plugins,
  );
  const result = handlers.get("before_agent_start")?.({ systemPrompt: ["base"] }, {});
  expect(result).toEqual({ systemPrompt: ["base", "from the installed skill"] });
  expect(FALLBACK).not.toBe("from the installed skill");
});

test("the extension loads from an installed copy that has no node_modules", () => {
  const copy = tree();
  cpSync(join(KIT_ROOT, "extensions"), join(copy, "extensions"), { recursive: true });
  cpSync(join(KIT_ROOT, "versions.json"), join(copy, "versions.json"));
  cpSync(join(KIT_ROOT, ".omp-plugin"), join(copy, ".omp-plugin"), { recursive: true });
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
