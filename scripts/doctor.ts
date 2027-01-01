// Checks this machine matches versions.json. Exit code 1 when a kit-owned setting or anything else is off.
// Usage: bun scripts/doctor.ts [--budget small|medium|large [--warn-cost n]] [--probe]
//   --budget  compares owner-set values with that budget (owner values only warn)
//   --probe   one paid call per configured role; off by default (OMP_PROFILE respected)
import { Database } from "bun:sqlite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

import {
  driftedFiles,
  installedPlugins,
  kitGaps,
} from "../extensions/kit-health";
import { HOOK_SKILLS, skillBody } from "../templates/.omp/hooks/pre/skills";
import { CHROMIUM_ADVICE, cd4aConfigFile, findChromium } from "./browser-setup";
import {
  formatCheck,
  mustRunAsync,
  runAsync,
  stdoutOrThrow,
} from "./doctor-lib";
import type { Check } from "./doctor-lib";
import {
  MARKETPLACE,
  McpConfig,
  agentDir,
  binDir,
  differsFromDefault,
  kitSettings,
  platformKey,
  modelRoles,
  roleModel,
  kitRoleModels,
  exe,
  installedVersion,
  parseConfigList,
  parseModelCatalog,
  pluginsDir,
  readJsonFile,
  run,
  versions,
  KIT_ROOT,
} from "./lib";
import type { FallbackRole } from "./lib";
import { looseSkillRoots, skillDirs } from "./lib-skills";
import {
  DEFAULT_WARN_COST,
  argValue,
  changesFor,
  isBudget,
  numberArg,
  ompProbe,
  ownerValues,
  probeRoles,
} from "./owner-settings";
import {
  customDirsOf,
  mirrorDetail,
  mirrorDir,
  mirrorHead,
  mirrorSkills,
  pinnedSkillNames,
} from "./pstack-mirror";

const kitPlugin = z
  .object({ version: z.string() })
  .parse(
    JSON.parse(
      readFileSync(
        nodePath.join(KIT_ROOT, ".omp-plugin", "plugin.json"),
        "utf-8"
      )
    )
  );

// `warn` marks an optional capability: reported, never fails the run.
const checks: Check[] = [];
const check = (
  name: string,
  ok: boolean,
  detail: string,
  opts: { warn?: boolean; fix?: string } = {}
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
const ompVersionRun = runAsync(["omp", "--version"]);
const configRun = mustRunAsync(["omp", "config", "list", "--json"]);
// runAsync rejects only when the binary is missing, not on a non-zero exit; `model catalog` awaits it.
const modelsCmd = ["omp", "models", "--json"];
const modelsRun = runAsync(modelsCmd);
const ttsrRun = runAsync(["omp", "ttsr", "list"]);

const ompVersion = await ompVersionRun;
const omp = ompVersion.stdout.trim().replace(/^omp\//u, "");
check(
  "omp",
  semverAtLeast(omp, versions.omp.version),
  `${omp || "missing"} (want >= ${versions.omp.version})`
);
check(
  "bun",
  Bun.version === versions.runtime.bun,
  `${Bun.version} (want ${versions.runtime.bun})`
);
check(
  "bun on PATH",
  Bun.which("bun") !== null,
  `${Bun.which("bun") ?? "missing"} (git hooks run \`bun x\` in non-interactive shells)`,
  { fix: "ln -s ~/.bun/bin/bun ~/.bun/bin/bunx ~/.local/bin/" }
);
const gaps = kitGaps(installedPlugins(pluginsDir), kitPlugin.version, KIT_ROOT);
check(
  "plugins",
  gaps.length === 0,
  gaps.length === 0 ? "all at their pins" : gaps.join("; ")
);

for (const [name, pin] of Object.entries(versions.binaries)) {
  if (pin.assets[platformKey] === undefined) {
    continue;
  }
  const path = nodePath.join(binDir, exe(name));
  const out = existsSync(path) ? installedVersion(path) : "";
  check(
    name,
    out.includes(pin.version),
    existsSync(path)
      ? `${out.trim().split("\n")[0] ?? ""} (want ${pin.version})`
      : `missing at ${path}`
  );
}

const dir = agentDir();
const mcp = readJsonFile(nodePath.join(dir, "mcp.json"), McpConfig);
// Design MCPs are configured but disabled until an agent mounts them, so only the entry is checked.
for (const name of Object.keys(versions.mcp)) {
  check(
    `mcp ${name}`,
    mcp.mcpServers?.[name] !== undefined,
    mcp.mcpServers?.[name] === undefined ? "not in mcp.json" : "configured"
  );
}
// OMP keeps an MCP OAuth login in the profile's agent.db as provider `mcp_oauth:profile:<profile>:<server url>`;
// the table appears with the first stored credential.
const agentDb = nodePath.join(dir, "agent.db");
const db = existsSync(agentDb)
  ? new Database(agentDb, { readonly: true })
  : undefined;
const logins =
  db === undefined ||
  db.query("select 1 from sqlite_master where name = 'auth_credentials'").all()
    .length === 0
    ? []
    : db
        .query<{ provider: string }, []>(
          "select provider from auth_credentials where provider like 'mcp_oauth:%' and disabled_cause is null"
        )
        .all()
        .map((row) => row.provider);
for (const [name, server] of Object.entries(versions.mcp)) {
  const signedIn = logins.some((provider) =>
    provider.endsWith(`:${server.url}`)
  );
  check(
    `${name} sign-in`,
    signedIn,
    signedIn
      ? "signed in"
      : "not signed in: sign in before the design step (METHOD.md §4 (design step))",
    { warn: true, fix: "/mcp (inside omp: sign in to the server)" }
  );
}
// User-level context and sticky rules ride in every session, kit project or not.
for (const file of ["AGENTS.md", "RULES.md"]) {
  const path = nodePath.join(dir, file);
  const empty = !existsSync(path) || readFileSync(path, "utf-8").trim() === "";
  check(
    `user ${file}`,
    empty,
    empty
      ? "none"
      : `${path.replace(homedir(), "~")} loads in every session and can conflict with the kit's rules`,
    { warn: true, fix: `mv ${path} ${path}.off` }
  );
}
// The skills hook injects these bodies; a skill it cannot find degrades to a bare "Read skill://…" line.
for (const skill of Object.values(HOOK_SKILLS)) {
  check(
    `hook skill ${skill}`,
    skillBody(skill) !== undefined,
    "resolved from the plugin cache"
  );
}
const config = parseConfigList(await configRun);
for (const [key, want] of Object.entries(kitSettings(availableParallelism()))) {
  const value = config.get(key) ?? "";
  check(key, value === want, value === "" ? "unset" : value.slice(-80), {
    fix: `bun scripts/install.ts`,
  });
}
// A mirror checkout must sit at its pin, have its built skills folder, and be listed in `skills.customDirectories`; older folders are left for the owner to prune.
const mirrorRoot = nodePath.join(agentDir(), "kit");
for (const [name, pin] of Object.entries(versions.mirrors)) {
  const path = mirrorDir(mirrorRoot, name, pin.sha);
  const head = mirrorHead(path);
  const skills = mirrorSkills(mirrorRoot, name, pin.sha);
  const listed = customDirsOf(
    config.get("skills.customDirectories") ?? ""
  ).includes(skills);
  const built = existsSync(skills);
  check(
    `mirror ${name}`,
    head === pin.sha && built && listed,
    mirrorDetail({ path, head, sha: pin.sha, skills, built, listed }),
    { fix: "bun scripts/install.ts" }
  );
}
const budgetName = argValue("--budget");
if (budgetName === undefined) {
  check(
    "owner settings",
    true,
    "not compared: pass --budget to check the models and warn cost kit-setup wrote",
    {
      warn: true,
    }
  );
} else if (isBudget(budgetName)) {
  const warnCost = numberArg("--warn-cost", DEFAULT_WARN_COST);
  for (const change of changesFor(
    ownerValues(budgetName, warnCost, config),
    config
  )) {
    check(change.key, false, `${change.from} (want ${change.to})`, {
      warn: true,
    });
  }
} else {
  check(
    "owner settings",
    false,
    `--budget ${budgetName} is not small, medium or large`
  );
}

// No cost cap exists: a session.maxCost stops work, so it must be unset.
const cap = config.get("session.maxCost");
check("session.maxCost", cap === undefined, `${cap} (must be unset)`, {
  fix: "omp config reset session.maxCost",
});
check(
  "weekly cost report",
  true,
  "run: bun scripts/baseline.ts --days 7 (cost by project and model)"
);

const roles = modelRoles(config.get("modelRoles") ?? "{}");
if (process.argv.includes("--probe")) {
  for (const row of await probeRoles(roles, ompProbe)) {
    check(
      `probe ${row.role}`,
      row.ok,
      `${row.model}: ${row.detail} (${row.ms} ms)`
    );
  }
}
const ownModelRoles: Array<[role: FallbackRole, use: string]> = [
  ["advisor", "watches, never writes code: a model cheaper than default"],
  ["task", "subagents that write code: set by kit-setup"],
];
for (const [role, use] of ownModelRoles) {
  check(
    `${role} role`,
    differsFromDefault(roles, role),
    `${roleModel(roles, role)} (${use})`,
    {
      warn: true,
    }
  );
}
check(
  "slow role",
  roles["slow"] !== undefined,
  `${roleModel(roles, "slow")} (the kit's review agents: your strongest reasoning model)`,
  { warn: true }
);
try {
  const catalog = parseModelCatalog(stdoutOrThrow(modelsCmd, await modelsRun));
  // OMP lists a provider's models only once you are signed in to it: an unsigned provider is a warning, not a failure.
  for (const [role, model, known] of kitRoleModels(catalog, roles)) {
    const provider = model.split("/")[0] ?? "";
    const signedIn = [...catalog].some((selector) =>
      selector.startsWith(`${provider}/`)
    );
    let detail = model;
    if (!known && signedIn) {
      detail = `${model} is not in OMP's model catalog (omp models --json)`;
    } else if (!known) {
      detail = `${model}: provider ${provider} not signed in, so not checked`;
    }
    check(`${role} model exists`, known || !signedIn, detail, {
      warn: !signedIn,
      fix: "/login (inside omp: sign in to the provider)",
    });
  }
} catch (error) {
  check("model catalog", false, String(error));
}
const ttsrOn = config.get("ttsr.enabled");
check("ttsr.enabled", ttsrOn === "true", ttsrOn ?? "unset");
const kitRules = readdirSync(nodePath.join(KIT_ROOT, "rules"))
  .filter((name) => name.endsWith(".md"))
  .map((name) => name.slice(0, -3));
const { stdout: registered } = await ttsrRun;
const installedKit = nodePath.join(
  pluginsDir,
  "cache",
  "plugins",
  `${MARKETPLACE}___hi-quality-kit___${kitPlugin.version}`
);
for (const rule of kitRules) {
  // An always-apply rule rides in every system prompt; only trigger rules show in `omp ttsr list`.
  const alwaysOn = /^alwaysApply: true$/mu.test(
    readFileSync(nodePath.join(KIT_ROOT, "rules", `${rule}.md`), "utf-8")
  );
  check(
    `rule ${rule}`,
    alwaysOn || registered.includes(rule),
    alwaysOn ? "always on" : "registered"
  );
}
// OMP loads rules and task agents only from the registered install path; init-project copies project rules from it.
const drift = driftedFiles(KIT_ROOT, installedKit);
check(
  "installed kit",
  drift.length === 0,
  drift.length === 0
    ? "matches the checkout"
    : `differs: ${drift.slice(0, 5).join(", ")}; bump the kit version and run install.ts`
);

// Skills: every pinned skill name must have exactly one copy OMP can load. When a loose copy shares the name,
// which one loads is not stable, so any duplicate fails, not only one that wins today.
const pinnedSkills = pinnedSkillNames(mirrorRoot);
for (const root of looseSkillRoots(dir)) {
  const shadows = skillDirs(root)
    .map(([, name]) => name)
    .filter((name) => pinnedSkills.has(name));
  check(
    `skills in ${root.replace(homedir(), "~")}`,
    shadows.length === 0,
    shadows.length === 0
      ? "no copy of a pinned skill"
      : `${shadows.join(", ")} duplicate pinned skills; run: bun scripts/install.ts`
  );
}

// Measurement (chrome-devtools) runs headless on this machine's own Chromium; the CLI itself is a project devDependency.
const browserFile = cd4aConfigFile();
const browserSet = z
  .looseObject({
    headless: z.boolean().optional(),
    isolated: z.boolean().optional(),
    allowUnrestrictedPaths: z.boolean().optional(),
    executablePath: z.string().optional(),
  })
  .parse(
    existsSync(browserFile)
      ? JSON.parse(readFileSync(browserFile, "utf-8"))
      : {}
  );
const chromium = findChromium();
check(
  "chromium",
  chromium !== undefined,
  chromium ?? `none found; ask the owner to run: ${CHROMIUM_ADVICE}`,
  { warn: true, fix: CHROMIUM_ADVICE }
);
const browserScoped =
  browserSet.headless === true &&
  browserSet.isolated === true &&
  browserSet.allowUnrestrictedPaths === false &&
  (browserSet.executablePath === undefined ||
    existsSync(browserSet.executablePath));
check(
  "chrome-devtools config",
  browserScoped,
  browserScoped
    ? `${browserFile.replace(homedir(), "~")}: headless, isolated, temp folder only`
    : `${browserFile} is missing or not headless, isolated and restricted`,
  { fix: "bun scripts/install.ts" }
);
const devtools = run([
  "bunx",
  `chrome-devtools-mcp@${versions.devDependencies["chrome-devtools-mcp"]}`,
  "--version",
]);
check(
  "chrome-devtools-mcp",
  devtools.code === 0 &&
    devtools.stdout.includes(
      versions.devDependencies["chrome-devtools-mcp"] ?? ""
    ),
  `${devtools.stdout.trim() || "not available"} (want ${versions.devDependencies["chrome-devtools-mcp"]})`
);

for (const item of checks) {
  console.log(formatCheck(item));
}
const failed = checks.filter((item) => !item.ok && item.warn !== true).length;
console.log(
  failed === 0
    ? "\nAll checks ok."
    : `\n${failed} check(s) failed. Run: bun scripts/install.ts`
);
process.exitCode = failed === 0 ? 0 : 1;
