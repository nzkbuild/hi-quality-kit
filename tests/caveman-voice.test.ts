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

test("rules come from the installed caveman skill, frontmatter stripped", () => {
  const plugins = tree();
  skill(plugins, "---\nname: ultracave\n---\n\n# ultracave\n\nFragments only.\n");
  expect(ultracaveRules(plugins)).toBe("# ultracave\n\nFragments only.");
});

test("a missing skill falls back to the built-in rules, never to nothing", () => {
  expect(ultracaveRules(tree())).toBe(FALLBACK);
  expect(FALLBACK).toContain("ultracave");
});

test("before_agent_start appends the rules to the system prompt, keeping what is there", () => {
  const handlers = new Map<string, Handler>();
  cavemanVoice({
    on: <E, R>(name: string, handler: ExtensionHandler<E, R>): void => {
      handlers.set(name, handler);
    },
  });
  const result = handlers.get("before_agent_start")?.({ systemPrompt: ["base"] }, {});
  expect(result).toEqual({ systemPrompt: ["base", expect.stringContaining("ultracave")] });
});

test("the extension loads from an installed copy that has no node_modules", () => {
  const copy = tree();
  cpSync(join(KIT_ROOT, "extensions"), join(copy, "extensions"), { recursive: true });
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
