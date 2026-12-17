import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

import {
  MANUAL_SKILLS,
  STACK_SKILLS,
  mustRun,
  readJsonFile,
  run,
  versions,
} from "./lib";
import type { Stack } from "./lib";

const unignoreRouteTrees = (text: string): string =>
  text
    .split("\n")
    .filter(
      (line) =>
        !/(?:^|\/)routeTree[.]gen[.]ts$/u.test(line.trim().replace(/^!/u, ""))
    )
    .join("\n");

export const workspaces = (root: string): string[] =>
  ["apps", "packages"].flatMap((dir) =>
    existsSync(nodePath.join(root, dir))
      ? readdirSync(nodePath.join(root, dir))
          .filter((name) =>
            existsSync(nodePath.join(root, dir, name, "package.json"))
          )
          .map((name) => nodePath.join(dir, name))
      : []
  );

/** The root app and workspaces that have routes but no generated tree yet (knip names it as an entry). */
const missingRouteTrees = (root: string): string[] =>
  [".", ...workspaces(root)].filter(
    (workspace) =>
      existsSync(nodePath.join(root, workspace, "src", "routes")) &&
      !existsSync(nodePath.join(root, workspace, "src", "routeTree.gen.ts"))
  );

export const Deps = z.looseObject({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});
const STACK_DEP: Array<[Stack, RegExp]> = [
  ["mobile", /^(?:expo|react-native)$/u],
  ["stripe", /^(?:stripe|@stripe\/.+)$/u],
  ["otel", /^@opentelemetry\//u],
  ["hono", /^hono$/u],
  ["react", /^(?:react|next)$/u],
  ["supabase", /^@supabase\//u],
  ["vite", /^vite$/u],
  ["playwright", /^(?:@playwright\/test|playwright)$/u],
];
const STACK_FILE: Array<[Stack, string[]]> = [
  [
    "docker",
    ["Dockerfile", "compose.yaml", "compose.yml", "docker-compose.yml"],
  ],
  ["python", ["pyproject.toml"]],
];

/** The stacks a project uses: dependencies of the root app and every workspace, and root marker files. */
const projectStacks = (root: string): Stack[] => {
  const deps = [".", ...workspaces(root)].flatMap((workspace) => {
    const file = nodePath.join(root, workspace, "package.json");
    if (!existsSync(file)) {
      return [];
    }
    const pkg = Deps.parse(JSON.parse(readFileSync(file, "utf-8")));
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  });
  return [
    ...STACK_DEP.filter(([, dep]) => deps.some((name) => dep.test(name))),
    ...STACK_FILE.filter(([, files]) =>
      files.some((name) => existsSync(nodePath.join(root, name)))
    ),
  ].map(([stack]) => stack);
};

/** The dev tools the project's stacks call for: a `stackDevDependencies` key applies when the project has every stack it names. */
export const stackDevDependencies = (
  stacks: readonly string[]
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(versions.stackDevDependencies)
      .filter(([key]) =>
        key.split("+").every((stack) => stacks.includes(stack))
      )
      .flatMap(([, deps]) => Object.entries(deps))
  );

/**
 * Lists the skills of the project's stacks: its `.omp/config.yml` `skills.manualSkills` replaces the global
 * list. With no stack the key goes, so the global list applies. Returns the stacks found.
 */
export const showStackSkills = (root: string): Stack[] => {
  const stacks = projectStacks(root);
  const file = nodePath.join(root, ".omp", "config.yml");
  const config = z
    .record(z.string(), z.unknown())
    .parse(
      (existsSync(file)
        ? Bun.YAML.parse(readFileSync(file, "utf-8"))
        : undefined) ?? {}
    );
  const kept = Object.entries(
    z.record(z.string(), z.unknown()).parse(config["skills"] ?? {})
  ).filter(([key]) => key !== "manualSkills");
  const shown = new Set<string>(
    stacks.flatMap((stack) => STACK_SKILLS[stack] ?? [])
  );
  const skills =
    stacks.length === 0
      ? kept
      : [
          ...kept,
          ["manualSkills", MANUAL_SKILLS.filter((skill) => !shown.has(skill))],
        ];
  const others = Object.entries(config).filter(([key]) => key !== "skills");
  const next =
    skills.length === 0
      ? others
      : [...others, ["skills", Object.fromEntries(skills)]];
  const text = Bun.YAML.stringify(Object.fromEntries(next), null, 2);
  if (!existsSync(file) || readFileSync(file, "utf-8") !== text) {
    writeFileSync(file, text);
  }
  return stacks;
};

const KitLock = z.looseObject({ files: z.record(z.string(), z.string()) });
// Only kit-managed paths (init-project.ts KIT_MANAGED, and the retired judged rules in .agents/rules so an old lock
// still cleans them up), never a path that climbs out: the lock is project-editable.
const KIT_PATH = /^(?:\.omp\/(?:hooks|scripts)|\.agents\/rules)\/(?!.*\.\.)/u;

// A regular file reached through no symlinked folder: a linked folder in the project must not lead a delete outside it.
// existsSync first: lstat throws ENOTDIR when a folder on the path is a file.
const ownFile = (root: string, rel: string): boolean => {
  const target = nodePath.join(root, rel);
  return (
    existsSync(target) &&
    lstatSync(target).isFile() &&
    realpathSync(nodePath.dirname(target)) ===
      nodePath.join(realpathSync(root), nodePath.dirname(rel))
  );
};

// Doc templates the kit no longer ships, with what to do when the project's copy holds its own content.
const RETIRED_DOCS: Record<string, string> = {
  "docs/LINT.md":
    "delete it by hand (and drop links to it from CLAUDE.md); the kit's LINT.md replaces it",
  "docs/MIGRATION.md":
    "delete it by hand (and drop links to it from CLAUDE.md) unless it holds a real migration",
  "docs/RISKS.md":
    "move its content into PRD §9, then delete it by hand (and drop links to it from CLAUDE.md)",
  ...Object.fromEntries(
    [
      ["AFD", "PRD §5"],
      ["BSD", "TRD §3c"],
      ["CAPABILITIES", "TRD §3c"],
      ["RUNBOOK", "TRD §5e"],
      ["ARCHITECTURE", "TRD §3b"],
      ["GLOSSARY", "the code and PRD"],
    ].map(([name, into]) => [
      `docs/${name}.md`,
      `move what is worth keeping into ${into}, then delete it by hand (and drop links to it from CLAUDE.md)`,
    ])
  ),
};

// Evidence kinds the kit no longer writes (the retired comments bridge agent). verify- is current: the release gate reads it.
const retiredEvidence = (root: string): string[] => {
  const dir = nodePath.join(root, ".omp", "evidence");
  const names = (existsSync(dir) ? readdirSync(dir) : []).filter((name) =>
    name.startsWith("comments-")
  );
  if (names.length === 0) {
    return [];
  }
  const listed = run(
    ["git", "ls-files", "--", ...names.map((name) => `.omp/evidence/${name}`)],
    root
  );
  if (listed.code !== 0) {
    return [];
  }
  const tracked = listed.stdout.split("\n");
  return names
    .filter((name) => {
      const path = `.omp/evidence/${name}`;
      return !tracked.some(
        (file) => file === path || file.startsWith(`${path}/`)
      );
    })
    .filter((name) => {
      // Evidence an agent wrote for HEAD or its history is not yet committed: keep it.
      const sha = /^comments-(?<sha>[0-9a-f]{7,40})$/u.exec(name)?.groups?.[
        "sha"
      ];
      return (
        sha === undefined ||
        run(["git", "merge-base", "--is-ancestor", sha, "HEAD"], root).code !==
          0
      );
    })
    .map((name) => {
      rmSync(nodePath.join(dir, name), { recursive: true, force: true });
      return `gone .omp/evidence/${name} (retired evidence, untracked)`;
    });
};

/**
 * Removes what a kit upgrade retired: files the project's previous `.omp/kit-lock.json` pinned that
 * `<kit>/templates/` no longer has, and retired doc templates still byte-equal to a version the kit's git
 * history shipped. Call it before the new lock is written. Returns one line per file touched or left for the owner.
 */
export const removeRetired = (root: string, kit: string): string[] => {
  const lockFile = nodePath.join(root, ".omp", "kit-lock.json");
  const locked = existsSync(lockFile)
    ? Object.keys(readJsonFile(lockFile, KitLock).files)
    : [];
  const scripts = locked
    .filter(
      (rel) =>
        KIT_PATH.test(rel) &&
        ownFile(root, rel) &&
        !existsSync(nodePath.join(kit, "templates", rel))
    )
    .map((rel) => {
      rmSync(nodePath.join(root, rel));
      return `gone ${rel} (no longer in the kit)`;
    });
  const docs = Object.entries(RETIRED_DOCS)
    .filter(([rel]) => existsSync(nodePath.join(root, rel)))
    .map(([rel, manual]) => {
      const blob = run([
        "git",
        "hash-object",
        nodePath.join(root, rel),
      ]).stdout.trim();
      const shipped = run(
        [
          "git",
          "log",
          "--all",
          "--format=",
          "--raw",
          "--no-abbrev",
          "--",
          `templates/${rel}`,
        ],
        kit
      ).stdout;
      if (blob !== "" && shipped.includes(blob)) {
        rmSync(nodePath.join(root, rel));
        return `gone ${rel} (unchanged kit template)`;
      }
      return `KEEP ${rel} (edited): ${manual}`;
    });
  return [...scripts, ...docs, ...retiredEvidence(root)];
};

const RuleShape = z.looseObject({ name: z.string().optional() });
type Rule = z.infer<typeof RuleShape>;

const forbiddenOf = async (file: string): Promise<Rule[]> => {
  // The specifier is a runtime path (a project's config file); the query defeats the module cache.
  const mod: unknown = await import(`${file}?${Date.now()}`);
  return z
    .object({
      default: z.union([
        z.array(RuleShape),
        z.looseObject({ forbidden: z.array(RuleShape) }),
      ]),
    })
    .transform(({ default: value }) =>
      Array.isArray(value) ? value : value.forbidden
    )
    .parse(mod);
};

/**
 * Moves the `forbidden` rules of the project's own cruiser config that the kit's config lacks into the
 * project-owned rules file (merged by rule name, existing rules win). Returns one line per rule moved.
 */
export const moveProjectRules = async (
  oldConfig: string,
  kitConfig: string,
  projectFile: string
): Promise<string[]> => {
  const kit = await forbiddenOf(kitConfig);
  const have = existsSync(projectFile) ? await forbiddenOf(projectFile) : [];
  const old = await forbiddenOf(oldConfig);
  const kitNames = new Set(kit.map((rule) => rule.name));
  const haveNames = new Set(have.map((rule) => rule.name));
  const extra = old.filter(
    (rule) => !kitNames.has(rule.name) && !haveNames.has(rule.name)
  );
  if (extra.length > 0) {
    writeFileSync(
      projectFile,
      `// The project's own dependency-cruiser \`forbidden\` rules (TRD §3b). Owned by the project: the kit\n// never overwrites this file.\n\n/** @type {import('dependency-cruiser').IForbiddenType[]} */\nconst rules = ${JSON.stringify([...have, ...extra], null, 2)};\n\nexport default rules;\n`
    );
  }
  return extra.map(
    (rule) =>
      `moved rule ${rule.name ?? "(unnamed)"} to ${nodePath.basename(projectFile)}`
  );
};

/** Moves the project's cruiser rules into its project file before the kit's config replaces the old one. */
export const adoptProjectRules = async (
  oldConfig: string,
  kitConfig: string,
  projectFile: string
): Promise<string[]> => {
  try {
    return await moveProjectRules(oldConfig, kitConfig, projectFile);
  } catch (error) {
    return [
      `WARN could not read the project's rules from ${nodePath.basename(oldConfig)} (${String(error)}); copy them from its .bak into ${nodePath.basename(projectFile)} by hand`,
    ];
  }
};

/** The `.omp/kit-lock.json` text: kit commit, pinned kit-managed file hashes, and the kit's dev tool pins. */
export const kitLockText = (
  kitSha: string,
  files: Record<string, string>,
  added: Record<string, string>
): string =>
  `${JSON.stringify({ kit: kitSha === "" ? "unknown" : kitSha, files, added, devDependencies: versions.devDependencies }, null, 2)}\n`;

const WRITTEN = [
  "package.json",
  ".omp/config.yml",
  ".omp/kit-lock.json",
  ".dependency-cruiser.project.mjs",
  "oxlint.project.json",
];

/** Formats the files init writes with the project's pinned oxfmt, so the next `oxfmt --check` passes. */
export const formatWritten = (
  root: string,
  oxfmt = ["bun", "x", "oxfmt"]
): void => {
  mustRun(
    [
      ...oxfmt,
      "--write",
      "--no-error-on-unmatched-pattern",
      ...WRITTEN.filter((rel) => existsSync(nodePath.join(root, rel))),
    ],
    root
  );
};

export const cloneFiles = (root: string): string[] =>
  mustRun([
    "git",
    "-C",
    root,
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  ])
    .split("\0")
    .filter((file) => file !== "");

export const unignoreAndBuildRouteTrees = (root: string): void => {
  for (const file of [
    nodePath.join(root, ".gitignore"),
    ...new Set(
      workspaces(root).map((workspace) =>
        nodePath.join(root, nodePath.dirname(workspace), ".gitignore")
      )
    ),
    ...workspaces(root).map((workspace) =>
      nodePath.join(root, workspace, ".gitignore")
    ),
  ].filter((path) => existsSync(path))) {
    const text = readFileSync(file, "utf-8");
    const next = unignoreRouteTrees(text);
    if (next !== text) {
      writeFileSync(file, next);
      console.log(
        `edit ${nodePath.relative(root, file)} (routeTree.gen.ts no longer ignored)`
      );
    }
  }
  for (const workspace of missingRouteTrees(root)) {
    const tree = nodePath.join(workspace, "src", "routeTree.gen.ts");
    console.log(`gen  ${tree}`);
    const built = run(["bun", "run", "build"], nodePath.join(root, workspace));
    if (!existsSync(nodePath.join(root, tree))) {
      throw new Error(
        `gen  ${tree} still missing after \`bun run build\`:\n${`${built.stdout}${built.stderr}`.trim()}`
      );
    }
  }
};

/** Tests plus the line-coverage floor; CI runs it. Playwright specs under e2e/ are not bun tests. */
export const COVERAGE_SCRIPT =
  "bun test --pass-with-no-tests --path-ignore-patterns='**/e2e/**' --coverage --coverage-reporter=lcov --coverage-dir=coverage && bun .omp/scripts/coverage.ts";

/** The folders init lints and scans for clones: a single app has src/ (Next.js: app/ or pages/), a monorepo apps/ and packages/. */
export const sourceRoots = (root: string): string[] =>
  ["src", "apps", "packages", "app", "pages"].filter((dir) =>
    existsSync(nodePath.join(root, dir))
  );

// Files the gates depend on: a scaffold's own copy would silently drop the kit's checks, so the kit's version
// wins and the old one is kept beside it as <name>.bak. knip.json is merged (the project's entries stay).
export const GATE_FILES: Record<string, true> = {
  "knip.json": true,
  ".dependency-cruiser.mjs": true,
  ".gitleaks.toml": true,
  ".jscpd.json": true,
};
