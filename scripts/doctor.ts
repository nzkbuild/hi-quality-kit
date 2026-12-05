// Checks this machine matches versions.json. Exit code 1 when anything is off.
// Usage: bun scripts/doctor.ts   (respects OMP_PROFILE)
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  MARKETPLACE,
  PluginList,
  McpConfig,
  agentDir,
  binDir,
  exe,
  installedVersion,
  readJsonFile,
  run,
  versions,
} from "./lib";

type Check = { name: string; ok: boolean; detail: string };
const checks: Check[] = [];
const check = (name: string, ok: boolean, detail: string): void => {
  checks.push({ name, ok, detail });
};

const semverAtLeast = (have: string, want: string): boolean => {
  const a = have.split(".").map(Number);
  const b = want.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) {
      return x > y;
    }
  }
  return true;
};

const omp = run(["omp", "--version"])
  .stdout.trim()
  .replace(/^omp\//u, "");
check(
  "omp",
  semverAtLeast(omp, versions.omp.version),
  `${omp || "missing"} (want >= ${versions.omp.version})`,
);
check("bun", Bun.version === versions.runtime.bun, `${Bun.version} (want ${versions.runtime.bun})`);
const node = run(["node", "--version"]).stdout.trim().replace(/^v/u, "");
check(
  "node",
  semverAtLeast(node, "22.13.0"),
  `${node || "missing"} (want >= 22.13.0 for caveman; pinned ${versions.runtime.node})`,
);

const listed = PluginList.parse(
  JSON.parse(run(["omp", "plugin", "list", "--json"]).stdout || "{}"),
);
const pinned: Record<string, string> = { "hi-quality-kit": "1.0.0" };
for (const [name, pin] of Object.entries(versions.plugins)) {
  pinned[name] = pin.version;
}
for (const [name, want] of Object.entries(pinned)) {
  const entry = listed.marketplace?.find((plugin) => plugin.id === `${name}@${MARKETPLACE}`);
  const have = entry?.entries[0]?.version;
  check(`plugin ${name}`, have === want, `${have ?? "missing"} (want ${want} from ${MARKETPLACE})`);
}
const caveman = listed.npm?.find((plugin) => plugin.name === "caveman");
check(
  "plugin caveman",
  caveman?.version === versions.caveman.version && caveman.enabled,
  `${caveman?.version ?? "missing"} (want ${versions.caveman.version})`,
);

for (const [name, pin] of Object.entries(versions.binaries)) {
  const path = join(binDir, exe(name));
  const out = existsSync(path) ? installedVersion(path) : "";
  check(
    name,
    out.includes(pin.version),
    existsSync(path)
      ? `${out.trim().split("\n")[0] ?? ""} (want ${pin.version})`
      : `missing at ${path}`,
  );
}

const dir = agentDir();
const mcp = readJsonFile(join(dir, "mcp.json"), McpConfig);
for (const name of [...Object.keys(versions.mcp), "codebase-memory-mcp"]) {
  check(
    `mcp ${name}`,
    mcp.mcpServers?.[name] !== undefined,
    mcp.mcpServers?.[name] === undefined ? "not in mcp.json" : "configured",
  );
}
check(
  "skill codebase-memory",
  existsSync(join(dir, "skills", "codebase-memory", "SKILL.md")),
  "written by the codebase-memory installer",
);
for (const agent of ["codebase-memory", "codebase-memory-scout", "codebase-memory-auditor"]) {
  check(
    `agent ${agent}`,
    existsSync(join(dir, "agents", `${agent}.md`)),
    "written by the codebase-memory installer",
  );
}

for (const key of ["advisor.enabled", "autolearn.enabled"]) {
  const value = run(["omp", "config", "get", key]).stdout.trim().split("\n").at(-1);
  check(key, value === "true", value ?? "unset");
}

for (const item of checks) {
  console.log(`${item.ok ? "ok  " : "FAIL"} ${item.name}: ${item.detail}`);
}
const failed = checks.filter((item) => !item.ok).length;
console.log(
  failed === 0 ? "\nAll checks ok." : `\n${failed} check(s) failed. Run: bun scripts/install.ts`,
);
process.exitCode = failed === 0 ? 0 : 1;
