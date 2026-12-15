import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { isObj } from "./json";
import type { RuleCategory } from "./loosenings";

/** Rule categories from `oxlint --rules`. CI's gates job passes OXLINT_BIN, installed from the base's
 * package.json, so the PR's own oxlint never runs; it runs in an empty folder with an empty bunfig and
 * config, so the PR's bunfig.toml, .env and .oxlintrc.json (whose jsPlugins would run) are never read. */
export const ruleCategory = (bin: string): RuleCategory => {
  const dir = mkdtempSync(nodePath.join(tmpdir(), "hqk-ratchet-"));
  writeFileSync(nodePath.join(dir, "bunfig.toml"), "");
  writeFileSync(nodePath.join(dir, "oxlintrc.json"), "{}");
  const oxlint = [
    bin,
    "-c",
    nodePath.join(dir, "oxlintrc.json"),
    "--rules",
    "--format=json",
  ];
  const flags = [
    "--no-env-file",
    `--config=${nodePath.join(dir, "bunfig.toml")}`,
  ];
  // A file, not a pipe: the CLI exits before a large piped write drains, which cuts the JSON short.
  const out = nodePath.join(dir, "rules.json");
  const proc = Bun.spawnSync([process.execPath, ...flags, ...oxlint], {
    cwd: dir,
    stdout: Bun.file(out),
    stderr: "pipe",
  });
  const text = readFileSync(out, "utf-8");
  rmSync(dir, { recursive: true, force: true });
  if (proc.exitCode !== 0) {
    throw new Error(
      `gate-ratchet: \`oxlint --rules\` failed: ${proc.stderr.toString()}`
    );
  }
  const rules: unknown = JSON.parse(text);
  const categories = new Map<string, string>(
    (Array.isArray(rules) ? rules : []).flatMap((rule) => {
      const { scope, value, category } = isObj(rule) ? rule : {};
      return typeof scope === "string" &&
        typeof value === "string" &&
        typeof category === "string"
        ? [[`${scope.replaceAll("_", "-")}/${value}`, category] as const]
        : [];
    })
  );
  return (rule) => categories.get(rule);
};
