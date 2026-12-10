// Adds the kit's lint, hook, CI and OMP templates to a project repo. Replaces gate files (old copy kept as .bak).
// Usage: bun <kit>/scripts/init-project.ts <project dir>
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { z } from "zod";
import {
  KIT_ROOT,
  cloneFiles,
  missingRouteTrees,
  mustRun,
  readJsonFile,
  run,
  sha256,
  unignoreRouteTrees,
  versions,
  workspaces,
  writeJson,
} from "./lib";

const arg = process.argv[2];
if (arg === undefined || !existsSync(join(arg, "package.json"))) {
  throw new Error("usage: bun scripts/init-project.ts <project dir with package.json>");
}
const target = resolve(arg);
const templates = join(KIT_ROOT, "templates");

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

/** Commits the generated route tree: un-ignore it, then build every workspace that has routes but no tree. */
const commitRouteTrees = (root: string): void => {
  for (const file of [
    join(root, ".gitignore"),
    ...workspaces(root).map((workspace) => join(root, workspace, ".gitignore")),
  ].filter((path) => existsSync(path))) {
    const text = readFileSync(file, "utf8");
    const next = unignoreRouteTrees(text);
    if (next !== text) {
      writeFileSync(file, next);
      console.log(`edit ${relative(root, file)} (routeTree.gen.ts committed)`);
    }
  }
  for (const workspace of missingRouteTrees(root)) {
    const tree = join(workspace, "src", "routeTree.gen.ts");
    console.log(`gen  ${tree}`);
    const built = run(["bun", "run", "build"], join(root, workspace));
    if (!existsSync(join(root, tree))) {
      throw new Error(
        `gen  ${tree} still missing after \`bun run build\` (knip names it as an entry):\n${`${built.stdout}${built.stderr}`.trim()}`,
      );
    }
  }
};

/**
 * Copies the files a commit would hold (tracked and new, never ignored) into an empty dir, then installs and
 * builds there. Ignored files (a filled .env, an ignored generated tree) stay behind, so a fresh clone breaks at
 * setup, not in CI.
 */
const freshCloneBuilds = (root: string): void => {
  const clone = mkdtempSync(join(tmpdir(), "hqk-clone-"));
  try {
    for (const file of cloneFiles(root).filter((path) => existsSync(join(root, path)))) {
      mkdirSync(dirname(join(clone, file)), { recursive: true });
      cpSync(join(root, file), join(clone, file));
    }
    mustRun(["bun", "install", "--frozen-lockfile"], clone);
    const built = run(["bun", "run", "--if-present", "build"], clone);
    if (built.code !== 0) {
      throw new Error(
        `clone: a fresh clone does not build (a required env var with no default, or a generated file git ignores):\n${`${built.stdout}${built.stderr}`.trim()}`,
      );
    }
    console.log("clone: a fresh clone builds");
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
};

// Files the gates depend on: a scaffold's own copy (Better-T-Stack ships lefthook.yml) would silently drop
// the kit's hooks, so the kit's version wins and the old one is kept beside it as <name>.bak to merge by hand.
const GATE_FILES: Record<string, true> = {
  "lefthook.yml": true,
  "knip.json": true,
  ".dependency-cruiser.mjs": true,
  ".oxlintrc.json": true,
  ".oxfmtrc.json": true,
  ".gitleaks.toml": true,
  ".jscpd.json": true,
};
// The guard and the check scripts belong to the kit: always the kit's copy, pinned in .omp/kit-lock.json so
// gate-ratchet fails when anything edits them, and the judged rules in .agents/rules/ too.
const KIT_MANAGED = /^\.omp[\\/](hooks|scripts)[\\/]|^\.agents[\\/]rules[\\/]/u;
const locked: Record<string, string> = {};

// Docs belong to METHOD step 2 and are sized to the project (METHOD §3); init never adds them.
for (const file of walk(templates).filter(
  (path) => !relative(templates, path).startsWith("docs"),
)) {
  const rel = relative(templates, file);
  const dest = join(target, rel);
  if (KIT_MANAGED.test(rel)) {
    cpSync(file, dest, { recursive: true });
    locked[rel.split("\\").join("/")] = sha256(readFileSync(dest));
    console.log(`kit  ${rel}`);
  } else if (!existsSync(dest)) {
    cpSync(file, dest, { recursive: true });
    console.log(`add  ${rel}`);
  } else if (GATE_FILES[rel] === true && !existsSync(`${dest}.bak`)) {
    // A .bak means an earlier run already replaced this file: never overwrite the owner's original.
    renameSync(dest, `${dest}.bak`);
    cpSync(file, dest);
    console.log(`REPLACED ${rel} (old copy: ${rel}.bak; merge anything project-specific back in)`);
  } else if (rel === ".gitignore") {
    const have = new Set(readFileSync(dest, "utf8").split(/\r?\n/u));
    const add = readFileSync(file, "utf8")
      .split(/\r?\n/u)
      .filter((line) => line !== "" && !have.has(line));
    if (add.length > 0) {
      appendFileSync(dest, `\n${add.join("\n")}\n`);
    }
    console.log(`merge .gitignore (+${add.length} lines)`);
  } else {
    console.log(`skip ${rel} (exists; merge by hand)`);
  }
}
const kitSha = run(["git", "-C", KIT_ROOT, "rev-parse", "HEAD"]).stdout.trim();
writeFileSync(
  join(target, ".omp", "kit-lock.json"),
  `${JSON.stringify({ kit: kitSha === "" ? "unknown" : kitSha, files: locked }, null, 2)}\n`,
);
console.log(`lock .omp/kit-lock.json (${Object.keys(locked).length} kit-managed files)`);

const Pkg = z.looseObject({
  version: z.string().optional(),
  packageManager: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});
const pkgFile = join(target, "package.json");
const pkg = readJsonFile(pkgFile, Pkg);
// .omp/scripts/release.ts checks and tags this version.
pkg.version ??= "0.1.0";
pkg.packageManager = `bun@${versions.runtime.bun}`;
pkg.devDependencies = { ...pkg.devDependencies, ...versions.devDependencies };
// Source roots: a single app has src/, a monorepo (Better-T-Stack, turborepo) has apps/ and packages/.
const roots = ["src", "apps", "packages"].filter((dir) => existsSync(join(target, dir)));
if (roots.length === 0) {
  throw new Error(
    "no src/, apps/ or packages/ found: scaffold the project first (METHOD §8.2 step 5)",
  );
}
// The baseline step runs oxlint with TypeScript diagnostics, so plain tsc is not needed; a scaffold's own
// `check-types` (vue-tsc, svelte-check, per-package builds) still runs.
const typecheck = pkg.scripts?.["check-types"] === undefined ? "" : "bun run check-types && ";
const JSCPD_BASELINE = ".omp/jscpd-baseline.json";
const jscpd = ["jscpd", ...roots, "--baseline", JSCPD_BASELINE];
pkg.scripts = {
  ...pkg.scripts,
  check: `oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts && oxfmt --check && ${typecheck}tsc -p .omp && bun .omp/scripts/depcruise.ts && ${jscpd.join(" ")} --fail-on-new-clones && bun .omp/scripts/docs-check.ts && bun .omp/scripts/gate-ratchet.ts && knip && gitleaks git --redact --no-banner`,
  // Tests plus the line-coverage floor; pre-push and CI run it.
  coverage:
    "vitest run --passWithNoTests --coverage.enabled --coverage.reporter=json-summary --coverage.reporter=text-summary && bun .omp/scripts/coverage.ts",
  prepare: "lefthook install",
};
writeJson(pkgFile, pkg);
console.log(
  `pin  package.json: packageManager bun@${versions.runtime.bun}, ${Object.keys(versions.devDependencies).length} dev tools exact, check script`,
);

mustRun(["bun", "install"], target);
// oxfmt sorts package.json keys; formatting with the pinned oxfmt keeps `check` green after an init re-run.
mustRun(["bun", "x", "oxfmt", "--write", "package.json"], target);
commitRouteTrees(target);
if (!existsSync(join(target, JSCPD_BASELINE))) {
  mustRun(["bun", "x", ...jscpd, "--update-baseline"], target);
  console.log(`add  ${JSCPD_BASELINE} (clones already in the code recorded once; new ones fail)`);
}
const mwg = versions.projectSkills["modern-web-guidance"];
if (
  mwg !== undefined &&
  run(["npx", "-y", `modern-web-guidance@${mwg}`, "install"], target).code === 0
) {
  console.log(`add  modern-web-guidance ${mwg} (.agents/skills, skills-lock.json)`);
}
freshCloneBuilds(target);
console.log(
  "\nNext: tsconfig.json extends ./tsconfig.base.json; existing code: `bun x oxfmt --write .`, then `bun x oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts --init` and `bun .omp/scripts/depcruise.ts --baseline`, and commit; write the project's CLAUDE.md (METHOD.md §3); run `bun run check`.",
);
