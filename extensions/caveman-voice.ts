import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { installedPlugins } from "./kit-health";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";

/** Used when the caveman plugin is not installed, so the voice never silently turns off. */
export const FALLBACK = [
  "# ultracave",
  "Respond terse like smart caveman. All technical substance stay. Only fluff die. Then cut again.",
  "Fragments. Drop articles, filler, hedging, pleasantries. One word when one word is enough. Each fact once.",
  "Never cut: code, commands, paths, API names, error strings (verbatim), negations, numbers, the user's language.",
  'Every response, whole session, until the user says "stop caveman" or "normal mode".',
].join("\n");

/** The caveman plugin's cache folder: the registry's `installPath`, else the newest-named folder in the cache. */
const cavemanDir = (pluginsDir: string): string | undefined => {
  const registered =
    installedPlugins(pluginsDir)?.plugins["caveman@hi-quality-kit"]?.[0]?.installPath;
  if (registered !== undefined) {
    return registered;
  }
  const cache = join(pluginsDir, "cache", "plugins");
  const copy = existsSync(cache)
    ? readdirSync(cache).findLast((name) => name.startsWith("hi-quality-kit___caveman___"))
    : undefined;
  return copy === undefined ? undefined : join(cache, copy);
};

/** The installed caveman plugin's ultracave skill body (frontmatter stripped), else FALLBACK. */
export const ultracaveRules = (pluginsDir = join(homedir(), ".omp", "plugins")): string => {
  const dir = cavemanDir(pluginsDir);
  const file = dir === undefined ? "" : join(dir, "skills", "ultracave", "SKILL.md");
  if (!existsSync(file)) {
    return FALLBACK;
  }
  const body = readFileSync(file, "utf8")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "")
    .trim();
  return body === "" ? FALLBACK : body;
};

/** Task-tool and eval subagents get this extension too (OMP rebinds factories to every session). */
export default function cavemanVoice(pi: Pick<ExtensionAPI, "on">, pluginsDir?: string): void {
  const rules = ultracaveRules(pluginsDir);
  pi.on("before_agent_start", (event) => ({ systemPrompt: [...event.systemPrompt, rules] }));
}
