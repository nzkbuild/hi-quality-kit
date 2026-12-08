import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import pinned from "../versions.json" with { type: "json" };
import { z } from "zod";

export const KIT_ROOT = join(import.meta.dir, "..");
export type Asset = { file: string; sha256: string };
export type Binary = { version: string; url: string; assets: Record<string, Asset> };
export type Versions = {
  omp: { package: string; version: string };
  runtime: { bun: string; node: string };
  plugins: Record<
    string,
    { repo: string; path?: string; ref: string; sha: string; version: string }
  >;
  caveman: { repo: string; ref: string; sha: string; version: string };
  binaries: Record<string, Binary>;
  mcp: Record<string, { type: string; url: string }>;
  projectSkills: Record<string, string>;
  devDependencies: Record<string, string>;
};

export const versions: Versions = pinned;
export const MARKETPLACE = "hi-quality-kit";
export const platformKey = `${process.platform}-${process.arch}`;

/**
 * Pinned-plugin skills the method never uses, or whose job another pinned skill owns: hidden so their
 * descriptions stop costing prompt tokens and no rule loads twice.
 */
export const IGNORED_SKILLS = [
  // database-skills: MySQL, Vitess and Neki are outside the PostgreSQL default.
  "mysql",
  "neki",
  "vitess",
  // hono: server-side JSX and Void are outside the stack.
  "hono-jsx",
  "hono-void",
  // vercel-agent-skills: modern-web-guidance, better-* and antislop own these; Vercel deploy is per project.
  "vercel-react-view-transitions",
  "web-design-guidelines",
  "writing-guidelines",
  "deploy-to-vercel",
  "vercel-cli-with-tokens",
  "vercel-optimize",
  // expo: animate-expo owns animation; the rest serve app types the kit does not build by default.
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
  // stripe: Connect, Metronome and dashboard skills are per project.
  "connect-recommend",
  "connect-required-verification-information",
  "metronome",
  "stripe-apps",
  "stripe-bfcm-dashboard",
  "stripe-directory",
  "stripe-pay",
  "stripe-projects",
  // docker: Docker agent and sandbox tooling is not part of shipping an app.
  "docker-agent-*",
  "docker-sandboxes-*",
  // antfu-skills: only vite and vitest are in the stack.
  "antfu",
  "antfu-*",
  "nitro",
  "nuxt",
  "pinia",
  "pnpm",
  "unocss",
  "vitepress",
  "vue",
  // opentelemetry: only otel-js, otel-python and otel-semantic-conventions are in the stack.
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
  // web-quality: better-accessibility, seo and audits live elsewhere in the kit.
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
  // interfaces (jakubkrehel): off-scope, or emil break-ui owns the job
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
  // antislop: no-comments owns comments, better-* owns UI; copywriting and pixel stay
  "antislop",
  "antislop-code",
  "antislop-ui",
  "antislop-human",
  "antislop-layoutmobile",
];

/** OMP settings the installer writes and the doctor checks, as `omp config set` values. */
export const SETTINGS: Record<string, string> = {
  "advisor.enabled": "true",
  "autolearn.enabled": "true",
  "skills.ignoredSkills": JSON.stringify(IGNORED_SKILLS),
  // The pinned Expo plugin ships Expo's MCP server, which needs a per-account sign-in.
  disabledExtensions: JSON.stringify(["mcp:expo:expo"]),
};

export const binDir = join(homedir(), ".local", "bin");
/** OMP's plugin root: the plugin cache and npm-installed plugins (caveman). */
export const pluginsDir = join(homedir(), ".omp", "plugins");

export type RunResult = { code: number; stdout: string; stderr: string };

export const run = (cmd: string[], cwd?: string): RunResult => {
  const proc = Bun.spawnSync(cmd, {
    ...(cwd === undefined ? {} : { cwd }),
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
  });
  return { code: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
};

export const mustRun = (cmd: string[], cwd?: string): string => {
  const result = run(cmd, cwd);
  if (result.code !== 0) {
    throw new Error(
      `${cmd.join(" ")} failed (${result.code}):\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
};

const ConfigList = z.record(z.string(), z.looseObject({ value: z.unknown().optional() }));

/**
 * Every OMP setting's current value as `omp config set` text (strings as-is, others as JSON), read with one
 * `omp config list` call; each OMP start costs about 3 s, so per-key `omp config get` calls add up.
 */
export const ompConfig = (): Map<string, string> =>
  new Map(
    Object.entries(ConfigList.parse(JSON.parse(mustRun(["omp", "config", "list", "--json"]))))
      .filter(([, setting]) => setting.value !== undefined)
      .map(([key, { value }]) => [key, typeof value === "string" ? value : JSON.stringify(value)]),
  );

/** Version text of a pinned binary: gitleaks answers `version`, codebase-memory-mcp `--version`. */
export const installedVersion = (path: string): string =>
  `${run([path, "--version"]).stdout} ${run([path, "version"]).stdout}`.trim();

export const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** Download a pinned release asset and refuse it unless its SHA-256 matches versions.json. */
export const fetchVerified = async (binary: Binary, dest: string): Promise<Asset> => {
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
    throw new Error(`checksum mismatch for ${asset.file}: expected ${asset.sha256}, got ${got}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, bytes);
  return asset;
};

/** OMP's agent dir for the active profile (OMP_PROFILE), as `omp config path` reports it. */
export const agentDir = (): string => {
  const out = run(["omp", "config", "path"]).stdout.trim().split("\n").at(-1);
  return out !== undefined && out.length > 0 ? out : join(homedir(), ".omp", "agent");
};

/** Read a JSON file through its schema; a missing file reads as `{}`. */
export const readJsonFile = <T>(file: string, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(existsSync(file) ? readFileSync(file, "utf8") : "{}"));

export const McpConfig = z.looseObject({
  mcpServers: z.record(z.string(), z.unknown()).optional(),
});

/** `omp plugin list --json`. */
export const PluginList = z.looseObject({
  marketplace: z
    .array(
      z.looseObject({ id: z.string(), entries: z.array(z.looseObject({ version: z.string() })) }),
    )
    .optional(),
  npm: z
    .array(z.looseObject({ name: z.string(), version: z.string(), enabled: z.boolean() }))
    .optional(),
});

export const writeJson = (file: string, value: unknown): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`);
};

export const exe = (name: string): string => (process.platform === "win32" ? `${name}.exe` : name);
