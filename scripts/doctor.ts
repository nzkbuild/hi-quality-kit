// Checks this machine matches versions.json. Exit code 1 when anything is off.
// Usage: bun scripts/doctor.ts   (respects OMP_PROFILE)
import { Database } from "bun:sqlite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  IGNORED_SKILLS,
  MARKETPLACE,
  MODEL_ROLES,
  SETTINGS,
  McpConfig,
  agentDir,
  binDir,
  differsFromDefault,
  modelRoles,
  roleModel,
  kitRoleModels,
  exe,
  installedVersion,
  loadedSkillDirs,
  looseSkillRoots,
  parseConfigList,
  parseModelCatalog,
  pinnedSkillNames,
  pinnedSkillRoots,
  pluginsDir,
  readJsonFile,
  run,
  skillDirs,
  versions,
  KIT_ROOT,
} from "./lib";
import type { FallbackRole } from "./lib";
import { formatCheck, mustRunAsync, runAsync, stdoutOrThrow } from "./doctor-lib";
import type { Check } from "./doctor-lib";
import { z } from "zod";
import { HOOK_SKILLS, skillBody } from "../templates/.omp/hooks/pre/skills";
import { driftedFiles, installedPlugins, pluginGaps } from "../extensions/kit-health";
import { INDEX_BUILDS, WANTED_MCP, indexCommand, indexStates, toolVersion } from "./code-intel";
import { cliChecks } from "./cli-checks";

const kitPlugin = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(join(KIT_ROOT, ".omp-plugin", "plugin.json"), "utf8")));

// `warn` marks an optional capability: reported, never fails the run.
const checks: Check[] = [];
const check = (
  name: string,
  ok: boolean,
  detail: string,
  opts: { warn?: boolean; fix?: string } = {},
): void => {
  checks.push({ name, ok, detail, ...opts });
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

// Every OMP start costs seconds of CPU: launch all of them now (one per core at a time) and read results where needed.
const pinnedDirs = pinnedSkillRoots();
const ignored = IGNORED_SKILLS.map((pattern) => new Bun.Glob(pattern));
const ompVersionRun = runAsync(["omp", "--version"]);
const configRun = mustRunAsync(["omp", "config", "list", "--json"]);
// runAsync rejects only when the binary is missing, not on a non-zero exit; `model catalog` awaits it.
const modelsCmd = ["omp", "models", "--json"];
const modelsRun = runAsync(modelsCmd);
const ttsrRun = runAsync(["omp", "ttsr", "list"]);
// Resolution: the copy OMP actually loads, for the kit's own skills and one skill per pinned plugin.
const probes = [
  ...new Set([
    ...readdirSync(join(import.meta.dir, "..", "skills")),
    ...pinnedDirs
      .map((root) =>
        loadedSkillDirs(root)
          .map(([, name]) => name)
          .find((name) => !ignored.some((glob) => glob.match(name))),
      )
      .filter((name) => name !== undefined),
  ]),
];
const resolvedRuns = probes.map(async (name) => {
  const read = await runAsync(["omp", "read", `skill://${name}`]);
  const first = read.stdout.split("\n")[0] ?? "";
  return { name, path: /^\[Skill file: (.+)\]$/u.exec(first)?.[1] ?? "unknown skill" };
});

const ompVersion = await ompVersionRun;
const omp = ompVersion.stdout.trim().replace(/^omp\//u, "");
check(
  "omp",
  semverAtLeast(omp, versions.omp.version),
  `${omp || "missing"} (want >= ${versions.omp.version})`,
);
check("bun", Bun.version === versions.runtime.bun, `${Bun.version} (want ${versions.runtime.bun})`);
check(
  "bun on PATH",
  Bun.which("bun") !== null,
  `${Bun.which("bun") ?? "missing"} (git hooks run \`bun x\` in non-interactive shells)`,
  { fix: "ln -s ~/.bun/bin/bun ~/.bun/bin/bunx ~/.local/bin/" },
);
const node = run(["node", "--version"]).stdout.trim().replace(/^v/u, "");
check(
  "node",
  semverAtLeast(node, "22.13.0"),
  `${node || "missing"} (want >= 22.13.0; pinned ${versions.runtime.node})`,
);

const gaps = pluginGaps(
  { "hi-quality-kit": { version: kitPlugin.version }, ...versions.plugins },
  installedPlugins(pluginsDir),
);
check("plugins", gaps.length === 0, gaps.length === 0 ? "all at their pins" : gaps.join("; "));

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
for (const name of [...Object.keys(WANTED_MCP), "codebase-memory-mcp"]) {
  check(
    `mcp ${name}`,
    mcp.mcpServers?.[name] !== undefined,
    mcp.mcpServers?.[name] === undefined ? "not in mcp.json" : "configured",
  );
}
// OMP keeps an MCP OAuth login in the profile's agent.db as provider `mcp_oauth:profile:<profile>:<server url>`;
// the table appears with the first stored credential.
const agentDb = join(dir, "agent.db");
const db = existsSync(agentDb) ? new Database(agentDb, { readonly: true }) : undefined;
const logins =
  db === undefined ||
  db.query("select 1 from sqlite_master where name = 'auth_credentials'").all().length === 0
    ? []
    : db
        .query<{ provider: string }, []>(
          "select provider from auth_credentials where provider like 'mcp_oauth:%' and disabled_cause is null",
        )
        .all()
        .map((row) => row.provider);
for (const [name, server] of Object.entries(versions.mcp)) {
  const signedIn = logins.some((provider) => provider.endsWith(`:${server.url}`));
  check(
    `${name} sign-in`,
    signedIn,
    signedIn ? "signed in" : "not signed in: sign in before the design step (METHOD.md §8.2)",
    { warn: true, fix: "/mcp (inside omp: sign in to the server)" },
  );
}
// User-level context and sticky rules ride in every session, kit project or not.
for (const file of ["AGENTS.md", "RULES.md"]) {
  const path = join(dir, file);
  const empty = !existsSync(path) || readFileSync(path, "utf8").trim() === "";
  check(
    `user ${file}`,
    empty,
    empty
      ? "none"
      : `${path.replace(homedir(), "~")} loads in every session and can conflict with the kit's rules`,
    { warn: true, fix: `mv ${path} ${path}.off` },
  );
}
// The skills hook injects these bodies; a skill it cannot find degrades to a bare "Read skill://…" line.
for (const skill of Object.values(HOOK_SKILLS)) {
  check(`hook skill ${skill}`, skillBody(skill) !== undefined, "resolved from the plugin cache");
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
const cbmBin = join(binDir, exe("codebase-memory-mcp"));
for (const [key, on, off] of [
  ["auto_index", "on: a session indexes its project", "off: projects stay unindexed"],
  [
    "auto_watch",
    "on: a session keeps its index fresh",
    "off: a session's index goes stale after edits",
  ],
] as const) {
  const enabled = /\btrue\b/u.test(run([cbmBin, "config", "get", key]).stdout);
  check(`codebase-memory ${key}`, enabled, enabled ? on : off, {
    fix: `${cbmBin} config set ${key} true`,
  });
}

// Code-intelligence tools at their pins, then the cwd project's indexes (warn: a project may not use them yet).
const { codegraph, graphify } = versions.codeIntel;
for (const [name, pin] of [
  ["codegraph", codegraph.version],
  ["graphify", graphify.version],
] as const) {
  const have = toolVersion(name);
  check(name, have === pin, have === "" ? `missing (want ${pin})` : `${have} (want ${pin})`);
}
const singleTool = !JSON.stringify(mcp.mcpServers?.["codegraph"] ?? {}).includes(
  "CODEGRAPH_MCP_TOOLS",
);
check(
  "mcp codegraph tools",
  singleTool,
  singleTool
    ? "default single tool (codegraph_explore)"
    : "CODEGRAPH_MCP_TOOLS is set: unset it for the single tool (codegraph_explore)",
);
const project = process.cwd();
const states = indexStates(project);
if (states !== undefined) {
  for (const build of INDEX_BUILDS) {
    const { tool } = build;
    const state = states[tool];
    check(
      `${tool} index`,
      state === "fresh",
      state === "fresh" ? "present, newer than the last commit" : `${state} in ${project}`,
      { warn: true, fix: indexCommand(build) },
    );
  }
}
checks.push(...cliChecks());

const config = parseConfigList(await configRun);
for (const [key, want] of Object.entries(SETTINGS)) {
  const value = config.get(key) ?? "";
  check(key, value === want, value === "" ? "unset" : value.slice(-80));
}

// Judged rules (`question:`) fire only when the judge role is a native TypeSafe jev model (ttsr.judge auto).
const roles = modelRoles(config.get("modelRoles") ?? "{}");
const judge = roles["judge"] ?? "";
const ownModelRoles: Array<[role: FallbackRole, use: string]> = [
  ["advisor", "watches, never writes code: a model cheaper than default"],
  ["task", `subagents that write code: install.ts sets ${MODEL_ROLES.task}`],
];
for (const [role, use] of ownModelRoles) {
  check(`${role} role`, differsFromDefault(roles, role), `${roleModel(roles, role)} (${use})`, {
    warn: true,
  });
}
check(
  "slow role",
  roles["slow"] !== undefined,
  `${roleModel(roles, "slow")} (the kit's review agents: your strongest reasoning model)`,
  { warn: true },
);
try {
  for (const [role, model, known] of kitRoleModels(
    parseModelCatalog(stdoutOrThrow(modelsCmd, await modelsRun)),
    roles,
  )) {
    check(
      `${role} model exists`,
      known,
      known ? model : `${model} is not in OMP's model catalog (omp models --json)`,
    );
  }
} catch (error) {
  check("model catalog", false, String(error));
}
check(
  "judge role",
  judge.startsWith("typesafe/jev"),
  judge === ""
    ? "unset: every judged rule stays silent; set modelRoles.judge to a typesafe/jev model"
    : `${judge}: judged rules need a typesafe/jev model`,
  { fix: "/model (inside omp: set the judge role to a typesafe/jev model)" },
);
const ttsrOn = config.get("ttsr.enabled");
check("ttsr.enabled", ttsrOn === "true", ttsrOn ?? "unset");
const ttsrMode = config.get("ttsr.judge");
check("ttsr.judge", ttsrMode !== "off", ttsrMode ?? "unset");
const kitRules = readdirSync(join(KIT_ROOT, "rules"))
  .filter((name) => name.endsWith(".md"))
  .map((name) => name.slice(0, -3));
const { stdout: registered } = await ttsrRun;
const installedKit = join(
  pluginsDir,
  "cache",
  "plugins",
  `${MARKETPLACE}___hi-quality-kit___${kitPlugin.version}`,
);
for (const rule of kitRules) {
  // An always-apply rule rides in every system prompt; only trigger rules show in `omp ttsr list`.
  const alwaysOn = /^alwaysApply: true$/mu.test(
    readFileSync(join(KIT_ROOT, "rules", `${rule}.md`), "utf8"),
  );
  check(
    `rule ${rule}`,
    alwaysOn || registered.includes(rule),
    alwaysOn ? "always on" : "registered",
  );
}
// OMP loads rules and task agents only from the registered install path; init-project copies project rules from it.
const drift = driftedFiles(KIT_ROOT, installedKit);
check(
  "installed kit",
  drift.length === 0,
  drift.length === 0
    ? "matches the checkout"
    : `differs: ${drift.slice(0, 5).join(", ")}; bump the kit version and run install.ts`,
);

// Skills: every pinned skill name must have exactly one copy OMP can load. When a loose copy shares the name,
// which one loads is not stable, so any duplicate fails, not only one that wins today.
const pinnedSkills = pinnedSkillNames();
for (const root of looseSkillRoots(dir)) {
  const shadows = skillDirs(root)
    .map(([, name]) => name)
    .filter((name) => pinnedSkills.has(name));
  check(
    `skills in ${root.replace(homedir(), "~")}`,
    shadows.length === 0,
    shadows.length === 0
      ? "no copy of a pinned skill"
      : `${shadows.join(", ")} duplicate pinned skills; run: bun scripts/install.ts`,
  );
}
const resolved = await Promise.all(resolvedRuns);
for (const { name, path } of resolved) {
  check(
    `skill ${name} loads pinned copy`,
    path.startsWith(pluginsDir),
    path.replace(homedir(), "~"),
  );
}

for (const item of checks) {
  console.log(formatCheck(item));
}
const failed = checks.filter((item) => !item.ok && item.warn !== true).length;
console.log(
  failed === 0 ? "\nAll checks ok." : `\n${failed} check(s) failed. Run: bun scripts/install.ts`,
);
process.exitCode = failed === 0 ? 0 : 1;
