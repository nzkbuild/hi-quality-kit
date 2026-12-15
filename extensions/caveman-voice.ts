import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import nodePath from "node:path";

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";

import { installedPlugins } from "./kit-health";

/** Used when the caveman plugin is not installed, so the voice never silently turns off. */
export const FALLBACK = [
  "# ultracave",
  "Respond terse like smart caveman. All technical substance stay. Only fluff die. Then cut again.",
  "Fragments. Drop articles, filler, hedging, pleasantries. One word when one word is enough. Each fact once.",
  "Never cut: code, commands, paths, API names, error strings (verbatim), negations, numbers, the user's language.",
  'Every response, whole session, until the user says "stop caveman" or "normal mode".',
].join("\n");

/** The installed caveman plugin's ultracave skill body (frontmatter stripped), else FALLBACK. */
export const ultracaveRules = (
  pluginsDir = nodePath.join(homedir(), ".omp", "plugins")
): string => {
  const dir =
    installedPlugins(pluginsDir)?.plugins["caveman@hi-quality-kit"]?.[0]
      ?.installPath;
  const file =
    dir === undefined
      ? ""
      : nodePath.join(dir, "skills", "ultracave", "SKILL.md");
  if (!existsSync(file)) {
    return FALLBACK;
  }
  const body = readFileSync(file, "utf-8")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "")
    .trim();
  return body === "" ? FALLBACK : body;
};

/** The `before_agent_start` handler: the system prompt plus the rules. */
export const appendRules =
  (rules: string) =>
  (event: { systemPrompt: string[] }): { systemPrompt: string[] } => ({
    systemPrompt: [...event.systemPrompt, rules],
  });

/** Task-tool and eval subagents get this extension too (OMP rebinds factories to every session). */
export default function cavemanVoice(pi: Pick<ExtensionAPI, "on">): void {
  pi.on("before_agent_start", appendRules(ultracaveRules()));
}
