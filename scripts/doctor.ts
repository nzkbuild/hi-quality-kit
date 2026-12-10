// Checks this machine matches versions.json. Exit code 1 when anything is off.
// Usage: bun scripts/doctor.ts   (respects OMP_PROFILE)
import { Database } from "bun:sqlite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  IGNORED_SKILLS,
  MARKETPLACE,
  SETTINGS,
  PluginList,
  McpConfig,
  agentDir,
  binDir,
  exe,
  installedVersion,
  loadedSkillDirs,
  looseSkillRoots,
  ompConfig,
  pinnedSkillNames,
  pinnedSkillRoots,
  pluginsDir,
  readJsonFile,
  run,
  skillDirs,
  versions,
  KIT_ROOT,
} from "./lib";
import { z } from "zod";
import { HOOK_SKILLS, skillBody } from "../templates/.omp/hooks/pre/skills";

const kitPlugin = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(join(KIT_ROOT, ".omp-plugin", "plugin.json"), "utf8")));

// `warn` marks an optional capability: reported, never fails the run.
type Check = { name: string; ok: boolean; detail: string; warn?: boolean };
const checks: Check[] = [];
const check = (name: string, ok: boolean, detail: string, warn = false): void => {
  checks.push({ name, ok, detail, warn });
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
check(
  "bun on PATH",
  Bun.which("bun") !== null,
  `${Bun.which("bun") ?? "missing"} (git hooks run \`bun x\` in non-interactive shells; missing: ln -s ~/.bun/bin/bun ~/.bun/bin/bunx ~/.local/bin/)`,
);
const node = run(["node", "--version"]).stdout.trim().replace(/^v/u, "");
check(
  "node",
  semverAtLeast(node, "22.13.0"),
  `${node || "missing"} (want >= 22.13.0 for caveman; pinned ${versions.runtime.node})`,
);

const listed = PluginList.parse(
  JSON.parse(run(["omp", "plugin", "list", "--json"]).stdout || "{}"),
);
const pinned: Record<string, string> = { "hi-quality-kit": kitPlugin.version };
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
    true,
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
    true,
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
const autoIndex = run([
  join(binDir, exe("codebase-memory-mcp")),
  "config",
  "get",
  "auto_index",
]).stdout;
check(
  "codebase-memory auto_index",
  /\btrue\b/u.test(autoIndex),
  /\btrue\b/u.test(autoIndex)
    ? "on: a session indexes its project"
    : "off: projects stay unindexed",
);

const config = ompConfig();
for (const [key, want] of Object.entries(SETTINGS)) {
  const value = config.get(key) ?? "";
  check(key, value === want, value === "" ? "unset" : value.slice(-80));
}

// Judged rules (`question:`) fire only when the judge role is a native TypeSafe jev model (ttsr.judge auto).
const roles = z.record(z.string(), z.string()).parse(JSON.parse(config.get("modelRoles") ?? "{}"));
const judge = roles["judge"] ?? "";
// Same model at another effort level costs about the same: compare without the `:effort` suffix.
const advisor = roles["advisor"] ?? "";
const base = roles["default"]?.split(":")[0];
const cheaperAdvisor = advisor !== "" && base !== undefined && advisor.split(":")[0] !== base;
check(
  "advisor model",
  cheaperAdvisor,
  cheaperAdvisor
    ? advisor
    : `${advisor === "" ? "unset" : advisor}: pick a cheaper model than default; the advisor watches, it does not write code`,
  true,
);
const kitAgentRoles: Array<[role: string, use: string, cheaperThanDefault: boolean]> = [
  ["task", "subagents that write code: a coding model cheaper than default", true],
  ["smol", "kit reviewers and chores: fast and cheap, ideally another family than task", true],
  ["slow", "the security auditor: your strongest reasoning model", false],
];
for (const [role, use, cheaperThanDefault] of kitAgentRoles) {
  const model = roles[role] ?? "";
  check(
    `${role} role`,
    !cheaperThanDefault || (model !== "" && model.split(":")[0] !== base),
    `${model === "" ? "unset, uses default" : model} (${use})`,
    true,
  );
}
check(
  "judge role",
  judge.startsWith("typesafe/jev"),
  judge === ""
    ? "unset: every judged rule stays silent; set modelRoles.judge to a typesafe/jev model (/model)"
    : `${judge}: judged rules need a typesafe/jev model`,
);
const ttsrOn = config.get("ttsr.enabled");
check("ttsr.enabled", ttsrOn === "true", ttsrOn ?? "unset");
const ttsrMode = config.get("ttsr.judge");
check("ttsr.judge", ttsrMode !== "off", ttsrMode ?? "unset");
const kitRules = readdirSync(join(KIT_ROOT, "rules"))
  .filter((name) => name.endsWith(".md"))
  .map((name) => name.slice(0, -3));
const registered = run(["omp", "ttsr", "list"]).stdout;
const installedKit = join(
  pluginsDir,
  "cache",
  "plugins",
  `${MARKETPLACE}___hi-quality-kit___${kitPlugin.version}`,
);
const installedRules = join(installedKit, "rules");
for (const rule of kitRules) {
  const installed = join(installedRules, `${rule}.md`);
  const text = readFileSync(join(KIT_ROOT, "rules", `${rule}.md`), "utf8");
  const same = existsSync(installed) && readFileSync(installed, "utf8") === text;
  // An always-apply rule rides in every system prompt; only trigger rules show in `omp ttsr list`.
  const alwaysOn = /^alwaysApply: true$/mu.test(text);
  check(
    `rule ${rule}`,
    (alwaysOn || registered.includes(rule)) && same,
    same
      ? `${alwaysOn ? "always on" : "registered"}, matches the kit`
      : "installed copy differs or missing: bump the kit version and run install.ts",
  );
}
// OMP loads task agents only from the registered install path; init-project copies project rules from it.
const installedCopies: Array<[label: string, folder: string]> = [
  ["project rule", join("templates", ".agents", "rules")],
  ["agent", "agents"],
];
for (const [label, folder] of installedCopies) {
  for (const file of readdirSync(join(KIT_ROOT, folder))) {
    const installed = join(installedKit, folder, file);
    const same =
      existsSync(installed) &&
      readFileSync(installed, "utf8") === readFileSync(join(KIT_ROOT, folder, file), "utf8");
    check(
      `${label} ${file.replace(/\.md$/u, "")}`,
      same,
      same
        ? "installed, matches the kit"
        : "missing or stale: bump the kit version and run install.ts",
    );
  }
}

// Skills: every pinned skill name must have exactly one copy OMP can load. When a loose copy shares the name,
// which one loads is not stable, so any duplicate fails, not only one that wins today.
const pinnedDirs = pinnedSkillRoots();
const pinnedSkills = pinnedSkillNames();
const ignored = IGNORED_SKILLS.map((pattern) => new Bun.Glob(pattern));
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
const resolved = await Promise.all(
  probes.map(async (name) => {
    const proc = Bun.spawn(["omp", "read", `skill://${name}`], { stdout: "pipe", stderr: "pipe" });
    const out = await new Response(proc.stdout).text();
    const first = out.split("\n")[0] ?? "";
    return { name, path: /^\[Skill file: (.+)\]$/u.exec(first)?.[1] ?? "unknown skill" };
  }),
);
for (const { name, path } of resolved) {
  check(
    `skill ${name} loads pinned copy`,
    path.startsWith(pluginsDir),
    path.replace(homedir(), "~"),
  );
}

for (const item of checks) {
  const failMark = item.warn === true ? "warn" : "FAIL";
  const mark = item.ok ? "ok  " : failMark;
  console.log(`${mark} ${item.name}: ${item.detail}`);
}
const failed = checks.filter((item) => !item.ok && item.warn !== true).length;
console.log(
  failed === 0 ? "\nAll checks ok." : `\n${failed} check(s) failed. Run: bun scripts/install.ts`,
);
process.exitCode = failed === 0 ? 0 : 1;
