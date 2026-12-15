import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";

import {
  MAX_THINKING_SUFFIX_OPTIONS,
  splitThinkingSuffix,
} from "@oh-my-pi/pi-coding-agent/config/model-selector";
import { z } from "zod";

import pinned from "../versions.json" with { type: "json" };
import { stdoutOrThrow } from "./doctor-lib";

export const KIT_ROOT = join(import.meta.dir, "..");
type Asset = { file: string; sha256: string };
type Binary = { version: string; url: string; assets: Record<string, Asset> };
export type Versions = {
  omp: { package: string; version: string };
  runtime: { bun: string };
  plugins: Record<
    string,
    { repo: string; path?: string; ref: string; sha: string; version: string }
  >;
  /** Skill repos read from a pinned checkout, not an OMP plugin (see `pstack-mirror.ts`). */
  mirrors: Record<string, { repo: string; sha: string }>;
  binaries: Record<string, Binary>;
  /** Plugins init-project installs project-scoped when it finds the stack; every other pin installs globally. */
  stackPlugins: Record<string, string[]>;
  mcp: Record<string, { type: string; url: string }>;
  projectSkills: Record<string, string>;
  devDependencies: Record<string, string>;
};

export const versions: Versions = pinned;
export const MARKETPLACE = "hi-quality-kit";
const platformKey = `${process.platform}-${process.arch}`;

/**
 * Pinned-plugin skills the method never uses, or whose job another pinned skill owns: hidden so their
 * descriptions stop costing prompt tokens and no rule loads twice.
 */
export const IGNORED_SKILLS = [
  "hono-jsx",
  "hono-void",
  "vercel-react-view-transitions",
  "web-design-guidelines",
  "writing-guidelines",
  "deploy-to-vercel",
  "vercel-cli-with-tokens",
  "vercel-optimize",
  "expo-animation",
  "expo-app-clip",
  "expo-brownfield",
  "expo-dom",
  "expo-web-to-native",
  "expo-module",
  "eas-simulator",
  "eas-hosting",
  "eas-observe",
  "eas-update-insights",
  "connect-recommend",
  "connect-required-verification-information",
  "metronome",
  "stripe-apps",
  "stripe-bfcm-dashboard",
  "stripe-directory",
  "stripe-pay",
  "stripe-projects",
  "docker-agent-*",
  "docker-sandboxes-*",
  "antfu",
  "antfu-*",
  "nitro",
  "nuxt",
  "pinia",
  "pnpm",
  "unocss",
  "vitepress",
  "vue",
  "otel-browser",
  "otel-cicd",
  "otel-collector-builder",
  "otel-collector",
  "otel-declarative-config",
  "otel-dotnet",
  "otel-go",
  "otel-java",
  "otel-ottl",
  "otel-profiles",
  "otel-ruby",
  "otel-sdk-versions",
  "otel-span-events-to-logs-migration",
  "otel-telemetry-emissions",
  "otel-telemetrygen",
  "otel-upgrade",
  "otel-weaver",
  "accessibility",
  "best-practices",
  "seo",
  "web-quality-audit",
  "ask-matt",
  "chief-of-staff",
  "claude-handoff",
  "git-guardrails-claude-code",
  "grill-me",
  "grill-with-docs",
  "implement",
  "implement-spec",
  "loop-me",
  "migrate-to-shoehorn",
  "retro",
  "scaffold-exercises",
  "setup-matt-pocock-skills",
  "setup-pre-commit",
  "setup-ts-deep-modules",
  "teach",
  "to-questionnaire",
  "to-spec",
  "to-tickets",
  "triage",
  "wait-what",
  "wayfinder",
  "writing-beats",
  "writing-fragments",
  "writing-shape",
  // interfaces (jakubkrehel): off-scope
  "afk",
  "upskill",
  "explain-interface",
  "break",
  // emil: off-scope, or a better-* skill owns the job; prototype clashes with mattpocock's by name
  "ask-emil",
  "ask-sonner",
  "learn-taste",
  "animation-vocabulary",
  "pick-ui-library",
  "prototype",
  "review-animations",
  "animate",
  "emil-design-eng",
  // antislop: comments are out of scope, better-* owns UI; copywriting and pixel stay
  "antislop",
  "antislop-code",
  "antislop-ui",
  "antislop-human",
  "antislop-layoutmobile",
];

export type Stack = keyof typeof pinned.stackPlugins;

/** Skills a stack needs, as `skills.manualSkills` globs; `expo-*`, `stripe-*` and `otel-*` skills in IGNORED_SKILLS stay off. */
export const STACK_SKILLS: Partial<Record<Stack, readonly string[]>> = {
  mobile: [
    "expo-*",
    "eas-*",
    "vercel-react-native-skills",
    "animate-expo",
    "mobile-native",
    "write-swift",
  ],
  docker: [
    "docker-build-strategies",
    "docker-compose-patterns",
    "docker-docs",
    "docker-project-foundations",
  ],
  stripe: ["stripe-*"],
  otel: ["otel-*"],
  python: ["modern-python"],
};

/**
 * Skills hidden from the skill list but still read by `skill://<name>` (kit skills point at some): helpers no
 * job leads with, and every stack's skills until init-project finds the stack in a project.
 */
export const MANUAL_SKILLS: string[] = [
  "ponytail-gain",
  "ponytail-help",
  "ponytail-debt",
  "ponytail-review",
  "code-review",
  "handoff",
  // kit-setup replaces pstack's setup-pstack
  "setup-pstack",
  // emil: ux-motion and ux-ui read these by name; fix-layout-shift stays listed for the phase-end gate
  "animation-performance",
  "apple-design",
  "break-ui",
  "choreograph",
  "find-animation-opportunities",
  "gestures",
  "improve-animations",
  "remove-animations",
  ...Object.values(STACK_SKILLS).flat(),
];

const withoutLevel = (model: string): string =>
  splitThinkingSuffix(model, undefined, MAX_THINKING_SUFFIX_OPTIONS).base;

/** Without OMP's model registry, a literal ID ending in `:max` reads as the max level. */
export const differsFromDefault = (
  roles: Record<string, string>,
  role: string
): boolean => {
  const [base, model] = [roles["default"], roles[role]];
  return (
    base !== undefined &&
    model !== undefined &&
    withoutLevel(model) !== withoutLevel(base)
  );
};

/** `modelRoles` from `omp config get`; a role saved as an empty string reads as unset. */
export const modelRoles = (json: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(
      z.record(z.string(), z.string()).parse(JSON.parse(json))
    ).filter(([, model]) => model !== "")
  );

/** The roles kit agents and the advisor use. */
export type FallbackRole = "advisor" | "task" | "slow";

/** The model a role resolves to: its own, else OMP's fallback (an advisor never falls back to the default). */
export const roleModel = (
  roles: Record<string, string>,
  role: FallbackRole
): string => {
  const own = roles[role];
  if (own !== undefined) {
    return own;
  }
  if (role !== "advisor") {
    return `unset, uses default ${roles["default"] ?? "unset"}`;
  }
  return roles["slow"] === undefined
    ? "unset, uses OMP's built-in strong-model list"
    : `unset, uses slow ${roles["slow"]}`;
};

/**
 * Kit-owned OMP settings: install writes them, doctor fails when one drifts. Owner-only keys (modelRoles, session.warnCost,
 * claudeResets.*, tier.*, retry.fallbackChains) are never listed here; `kit-setup` writes those.
 */
export const kitSettings = (cores: number): Record<string, string> => ({
  // The kit pins OMP; auto-update would move it off the pin.
  "update.auto": "false",
  // Lessons become checks (`docs/LESSONS.md`), not prose the agent recalls.
  "autolearn.enabled": "false",
  // P0a: 1,470 advise calls and 580 guard blocks in 14 days.
  "advisor.enabled": "false",
  // Redacts secrets from what the agent shows and logs.
  "secrets.enabled": "on",
  // Prototype and arena playbooks run attempts in separate worktrees.
  "task.isolation.enabled": "true",
  // Half the cores, at least one, so subagents share the machine.
  "task.maxConcurrency": String(Math.max(1, Math.floor(cores / 2))),
  "skills.ignoredSkills": JSON.stringify(IGNORED_SKILLS),
  "skills.manualSkills": JSON.stringify(MANUAL_SKILLS),
  disabledExtensions: JSON.stringify(["mcp:expo:expo"]),
  "task.autoParallel": "on",
  "task.agentPrewalkAuto": JSON.stringify({ task: "on" }),
});

/** Roles a budget can set; a role outside a budget keeps its current model. */
export const KIT_ROLES = [
  "default",
  "task",
  "slow",
  "smol",
  "commit",
  "vision",
  "plan",
] as const;

/** Each set kit role with its model and whether that model (without its `:level`) is a selector in OMP's catalog. */
export const kitRoleModels = (
  catalog: Set<string>,
  roles: Record<string, string>
): Array<[role: string, model: string, known: boolean]> =>
  KIT_ROLES.flatMap((role) => {
    const model = roles[role];
    return model === undefined
      ? []
      : [[role, model, catalog.has(withoutLevel(model))]];
  });

/**
 * Each plugin's own `defaultMode` key in `<config dir>/<name>/config.json` (`hooks/ponytail-config.js`).
 * caveman has none here: its root package needs a package-manager install OMP cannot run, so the kit pins only its
 * `plugins/caveman` skills, and `extensions/caveman-voice.ts` adds the ultracave voice to every prompt.
 */
export const DEFAULT_MODES = { ponytail: "ultra" } as const;

export const binDir = join(homedir(), ".local", "bin");
/** OMP's plugin root: the plugin cache and npm-installed plugins. */
export const pluginsDir = join(homedir(), ".omp", "plugins");

/** Read a JSON file through its schema; a missing file reads as `{}`. */
export const readJsonFile = <T>(file: string, schema: z.ZodType<T>): T =>
  schema.parse(
    JSON.parse(existsSync(file) ? readFileSync(file, "utf8") : "{}")
  );
type SkillDir = [dir: string, name: string];

/** A skill's frontmatter name, which can differ from its folder (taste-skill). */
const declaredName = (skill: string, folder: string): string =>
  /^name:\s*["']?([^"'\n]+?)["']?\s*$/mu.exec(
    readFileSync(skill, "utf8")
  )?.[1] ?? folder;

/** Skills under `root`; a folder without SKILL.md is searched for nested skills. */
export const skillDirs = (root: string): SkillDir[] => {
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root)
    .filter((name) => !name.startsWith(".") && name !== "node_modules")
    .flatMap((name): SkillDir[] => {
      const path = join(root, name);
      if (!existsSync(path) || !statSync(path).isDirectory()) {
        return [];
      }
      const skill = join(path, "SKILL.md");
      if (!existsSync(skill)) {
        return skillDirs(path);
      }
      return [[path, declaredName(skill, name)]];
    });
};

const manifestSkillDirs = (root: string): string[] | undefined => {
  for (const file of [
    join(root, ".claude-plugin", "plugin.json"),
    join(root, "plugin.json"),
  ]) {
    if (!existsSync(file)) {
      continue;
    }
    const declared = readJsonFile(
      file,
      z.looseObject({
        skills: z.union([z.string(), z.array(z.string())]).optional(),
      })
    ).skills;
    const entries = declared === undefined ? [] : [declared].flat();
    if (entries.length > 0) {
      return entries.map((entry) => join(root, entry));
    }
    return undefined;
  }
  return undefined;
};

/**
 * The skills OMP loads from an installed plugin: the root itself when it is one skill (a git-subdir pin),
 * else the manifest's `skills` entries when it declares them (mattpocock lists each skill, so its
 * `in-progress/` drafts never count), else its `skills/` folder, else the root itself (a bare skills container).
 */
export const loadedSkillDirs = (root: string): SkillDir[] => {
  const single = join(root, "SKILL.md");
  if (existsSync(single)) {
    return [[root, declaredName(single, root.split("/").at(-1) ?? root)]];
  }
  const fromManifest = manifestSkillDirs(root);
  if (fromManifest !== undefined) {
    return fromManifest.flatMap((dir) =>
      existsSync(join(dir, "SKILL.md"))
        ? [
            [
              dir,
              declaredName(join(dir, "SKILL.md"), dir.split("/").at(-1) ?? dir),
            ],
          ]
        : skillDirs(dir)
    );
  }
  return skillDirs(
    existsSync(join(root, "skills")) ? join(root, "skills") : root
  );
};

/** Folders holding the pinned skills: the installed copy of each pinned plugin. */
export const pinnedSkillRoots = (): string[] => {
  const kitVersion = readJsonFile(
    join(KIT_ROOT, ".omp-plugin", "plugin.json"),
    z.looseObject({ version: z.string().optional() })
  ).version;
  const expected = new Set([
    ...Object.entries(versions.plugins).map(
      ([name, pin]) => `${MARKETPLACE}___${name}___${pin.version}`
    ),
    `${MARKETPLACE}___hi-quality-kit___${kitVersion ?? ""}`,
  ]);
  const cache = join(pluginsDir, "cache", "plugins");
  return existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => expected.has(name))
        .map((name) => join(cache, name))
    : [];
};

/** Folders OMP also loads skills from, outside the pinned plugins. */
export const looseSkillRoots = (agent: string): string[] => [
  join(homedir(), ".agents", "skills"),
  join(homedir(), ".claude", "skills"),
  join(agent, "skills"),
  join(agent, "managed-skills"),
];

/**
 * Where each loose copy of a pinned skill moves: `dest` plus its path under `home`, so same-named folders from
 * two roots never collide and each shows where it came from.
 */
export const duplicateMoves = (
  loose: SkillDir[],
  pinnedNames: ReadonlySet<string>,
  home: string,
  dest: string
): Array<[from: string, to: string]> => {
  const seen = new Set<string>();
  return loose
    .filter(([, name]) => pinnedNames.has(name))
    .flatMap(([dir]): Array<[from: string, to: string]> => {
      const real = realpathSync(dir);
      if (seen.has(real)) {
        return [];
      }
      seen.add(real);
      return [[dir, join(dest, relative(home, dir))]];
    });
};

export type RunResult = { code: number; stdout: string; stderr: string };

export const run = (cmd: string[], cwd?: string): RunResult => {
  const proc = Bun.spawnSync(cmd, {
    ...(cwd === undefined ? {} : { cwd }),
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
  });
  return {
    code: proc.exitCode,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
};

export const mustRun = (cmd: string[], cwd?: string): string =>
  stdoutOrThrow(cmd, run(cmd, cwd));

const ConfigList = z.record(
  z.string(),
  z.looseObject({ value: z.unknown().optional() })
);

/**
 * Every OMP setting's current value as `omp config set` text (strings as-is, others as JSON), read with one
 * `omp config list` call; each OMP start costs about 3 s, so per-key `omp config get` calls add up.
 */
export const parseConfigList = (json: string): Map<string, string> =>
  new Map(
    Object.entries(ConfigList.parse(JSON.parse(json)))
      .filter(([, setting]) => setting.value !== undefined)
      .map(([key, { value }]) => [
        key,
        typeof value === "string" ? value : JSON.stringify(value),
      ])
  );

export const ompConfig = (): Map<string, string> =>
  parseConfigList(mustRun(["omp", "config", "list", "--json"]));

const ModelCatalog = z.object({
  models: z.array(z.object({ selector: z.string() })),
});

/** Selectors in the output of `omp models --json`; throws on bad JSON or shape. */
export const parseModelCatalog = (json: string): Set<string> =>
  new Set(
    ModelCatalog.parse(JSON.parse(json)).models.map((model) => model.selector)
  );

/** Version text of a pinned binary: gitleaks answers `version`. */
export const installedVersion = (path: string): string =>
  `${run([path, "--version"]).stdout} ${run([path, "version"]).stdout}`.trim();

export const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** Download a pinned release asset and refuse it unless its SHA-256 matches versions.json. */
export const fetchVerified = async (
  binary: Binary,
  dest: string
): Promise<Asset> => {
  const asset = binary.assets[platformKey];
  if (asset === undefined) {
    throw new Error(`no pinned asset for ${platformKey}`);
  }
  const response = await fetch(binary.url.replace("{asset}", asset.file));
  if (!response.ok) {
    throw new Error(`download ${asset.file}: HTTP ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== asset.sha256) {
    throw new Error(
      `checksum mismatch for ${asset.file}: expected ${asset.sha256}, got ${got}`
    );
  }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, bytes);
  return asset;
};

/** OMP's agent dir for the active profile (OMP_PROFILE), as `omp config path` reports it. */
export const agentDir = (): string => {
  const out = run(["omp", "config", "path"]).stdout.trim().split("\n").at(-1);
  return out !== undefined && out.length > 0
    ? out
    : join(homedir(), ".omp", "agent");
};

export const McpConfig = z.looseObject({
  mcpServers: z.record(z.string(), z.unknown()).optional(),
});

/** `omp plugin list --json`. */
export const PluginList = z.looseObject({
  marketplace: z
    .array(
      z.looseObject({
        id: z.string(),
        scope: z.string().optional(),
        entries: z.array(z.looseObject({ version: z.string() })),
      })
    )
    .optional(),
  npm: z
    .array(
      z.looseObject({
        name: z.string(),
        version: z.string(),
        enabled: z.boolean(),
      })
    )
    .optional(),
});

export const writeJson = (file: string, value: unknown): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`);
};

export const exe = (name: string): string =>
  process.platform === "win32" ? `${name}.exe` : name;
