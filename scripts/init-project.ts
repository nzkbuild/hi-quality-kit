// Adds the kit's lint, hook, CI and OMP templates to a project repo. Replaces gate files (old copy kept as .bak).
// Usage: bun <kit>/scripts/init-project.ts <project dir>
import {
  appendFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { z } from "zod";

import { KIT_CONFIGS } from "../templates/.omp/scripts/gates";
import { adoptProjectKnip } from "./knip-merge";
import {
  KIT_ROOT,
  mustRun,
  readJsonFile,
  run,
  sha256,
  versions,
  writeJson,
} from "./lib";
import { freshCloneBuilds, installStackPlugins } from "./project-plugins";
import {
  COVERAGE_SCRIPT,
  formatWritten,
  adoptProjectRules,
  kitLockText,
  removeRetired,
  showStackSkills,
  sourceRoots,
  stackDevDependencies,
  unignoreAndBuildRouteTrees,
} from "./project-setup";
import {
  allowTsImports,
  frameworksOf,
  looserRules,
  printedConfig,
} from "./ultracite-setup";

const arg = process.argv.at(2);
if (arg === undefined || !existsSync(nodePath.join(arg, "package.json"))) {
  throw new Error(
    "usage: bun scripts/init-project.ts <project dir with package.json>"
  );
}
const target = nodePath.resolve(arg);
const templates = nodePath.join(KIT_ROOT, "templates");

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = nodePath.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

// Files the gates depend on: a scaffold's own copy would silently drop
// the kit's checks, so the kit's version wins and the old one is kept beside it as <name>.bak to merge by hand.
const GATE_FILES: Record<string, true> = {
  ".dependency-cruiser.mjs": true,
  ".gitleaks.toml": true,
  ".jscpd.json": true,
};
// The guard and the check scripts belong to the kit: always the kit's copy, pinned in .omp/kit-lock.json so
// gate-ratchet fails when anything edits them.
const KIT_MANAGED = /^\.omp[\\/](?:hooks|scripts)[\\/]/u;
const locked: Record<string, string> = {};
// Template files init newly creates: the lock records their final hash (`added`) so the ratchet accepts a
// created file as the kit wrote it, and nothing edited afterwards.
const added: string[] = [];

// The project's own cruiser rules move into its project file (created by the walk below when absent)
// before the kit's config replaces the old one.
const CRUISER = ".dependency-cruiser.mjs";
if (
  existsSync(nodePath.join(target, CRUISER)) &&
  !existsSync(nodePath.join(target, `${CRUISER}.bak`))
) {
  for (const line of await adoptProjectRules(
    nodePath.join(target, CRUISER),
    nodePath.join(templates, CRUISER),
    nodePath.join(target, ".dependency-cruiser.project.mjs")
  )) {
    console.log(line);
  }
}

// What the project's lint resolved before init, to compare with the Ultracite config after the install.
const rulesBefore = printedConfig(target);
// The JSON configs are retired: oxlint and oxfmt would read them beside the TS ones. The old copy stays as .bak.
for (const old of [".oxlintrc.json", ".oxfmtrc.json"]) {
  const file = nodePath.join(target, old);
  if (existsSync(file) && !existsSync(`${file}.bak`)) {
    renameSync(file, `${file}.bak`);
    console.log(
      `REPLACED ${old} (old copy: ${old}.bak; move project rules into oxlint.project.json, see LINT.md §3)`
    );
  }
}

// Docs belong to METHOD step 2 and are sized to the project (METHOD §3); init never adds them.
for (const file of walk(templates).filter(
  (path) => !nodePath.relative(templates, path).startsWith("docs")
)) {
  const rel = nodePath.relative(templates, file);
  const dest = nodePath.join(target, rel);
  if (KIT_MANAGED.test(rel) || KIT_CONFIGS.includes(rel)) {
    cpSync(file, dest, { recursive: true });
    locked[rel.split("\\").join("/")] = sha256(readFileSync(dest));
    console.log(`kit  ${rel}`);
  } else if (!existsSync(dest)) {
    cpSync(file, dest, { recursive: true });
    added.push(rel.split("\\").join("/"));
    console.log(`add  ${rel}`);
  } else if (rel === "knip.json") {
    // Every run re-merges: the kit's template updates arrive, the project's entries stay.
    const previous = readFileSync(dest, "utf-8");
    if (!existsSync(`${dest}.bak`)) {
      writeFileSync(`${dest}.bak`, previous);
    }
    cpSync(file, dest);
    for (const line of adoptProjectKnip(previous, file, dest)) {
      console.log(line);
    }
    console.log(`kit  ${rel} (project entries kept; old copy: ${rel}.bak)`);
  } else if (GATE_FILES[rel] === true && !existsSync(`${dest}.bak`)) {
    // A .bak means an earlier run already replaced this file: never overwrite the owner's original.
    renameSync(dest, `${dest}.bak`);
    cpSync(file, dest);
    console.log(
      `REPLACED ${rel} (old copy: ${rel}.bak; merge anything project-specific back in)`
    );
  } else if (rel === ".gitignore") {
    const have = new Set(readFileSync(dest, "utf-8").split(/\r?\n/u));
    const add = readFileSync(file, "utf-8")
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
// lefthook is retired: its file is kept as .bak to merge by hand, and its git hooks are removed when it is installed.
const LEFTHOOK = nodePath.join(target, "lefthook.yml");
if (existsSync(LEFTHOOK) && !existsSync(`${LEFTHOOK}.bak`)) {
  renameSync(LEFTHOOK, `${LEFTHOOK}.bak`);
  console.log(
    "REPLACED lefthook.yml (old copy: lefthook.yml.bak; the hooks are now .githooks/)"
  );
  if (Bun.which("lefthook") !== null) {
    run(["lefthook", "uninstall"], target);
  }
}
for (const line of removeRetired(target, KIT_ROOT)) {
  console.log(line);
}
const kitSha = run(["git", "-C", KIT_ROOT, "rev-parse", "HEAD"]).stdout.trim();
const stacks = showStackSkills(target);
console.log(
  `skills .omp/config.yml: ${stacks.length === 0 ? "no stack skills listed" : `listed for ${stacks.join(", ")}`}`
);

const Pkg = z.looseObject({
  version: z.string().optional(),
  packageManager: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});
const pkgFile = nodePath.join(target, "package.json");
const pkg = readJsonFile(pkgFile, Pkg);
// .omp/scripts/release.ts checks and tags this version.
pkg.version ??= "0.1.0";
pkg.packageManager = `bun@${versions.runtime.bun}`;
pkg.devDependencies = {
  ...pkg.devDependencies,
  ...versions.devDependencies,
  ...stackDevDependencies(stacks),
};
delete pkg.devDependencies["lefthook"];
// Source roots: a single app has src/ (Next.js: app/ or pages/), a monorepo (Better-T-Stack, turborepo) has apps/ and packages/.
const roots = sourceRoots(target);
if (roots.length === 0) {
  throw new Error(
    "no src/, app/, pages/, apps/ or packages/ found: scaffold the project first (METHOD §1 step 4)"
  );
}
// The baseline step runs oxlint with TypeScript diagnostics, so plain tsc is not needed; a scaffold's own
// `check-types` (vue-tsc, svelte-check, per-package builds) still runs.
const typecheck =
  pkg.scripts?.["check-types"] === undefined ? "" : "bun run check-types && ";
const JSCPD_BASELINE = ".omp/jscpd-baseline.json";
const jscpd = ["jscpd", ...roots, "--baseline", JSCPD_BASELINE];
pkg.scripts = {
  ...pkg.scripts,
  check: `oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts && oxfmt --check && ${typecheck}tsc -p .omp && bun .omp/scripts/depcruise.ts && ${jscpd.join(" ")} --fail-on-new-clones && bun .omp/scripts/docs-check.ts && bun .omp/scripts/gate-ratchet.ts && knip && gitleaks git --redact --no-banner`,
  // Tests plus the line-coverage floor; CI runs it.
  coverage: COVERAGE_SCRIPT,
  // The commit-msg hook runs this; knip counts a script's binary as the dependency's use.
  commitlint: "commitlint",
  prepare: "git config core.hooksPath .githooks",
};
writeJson(pkgFile, pkg);
console.log(
  `pin  package.json: packageManager bun@${versions.runtime.bun}, ${Object.keys(versions.devDependencies).length} dev tools exact, check script`
);

// The framework presets come from the dependencies, once; the project file is the project's after that.
const PROJECT_JSON = "oxlint.project.json";
if (added.includes(PROJECT_JSON)) {
  const file = nodePath.join(target, PROJECT_JSON);
  const project = readJsonFile(file, z.looseObject({}));
  writeJson(file, { ...project, frameworks: frameworksOf(pkg) });
  console.log(
    `pin  ${PROJECT_JSON} frameworks: ${frameworksOf(pkg).join(", ")}`
  );
}
if (allowTsImports(nodePath.join(target, "tsconfig.base.json"))) {
  console.log(
    "edit tsconfig.base.json (noEmit, allowImportingTsExtensions: the lint configs import each other as .ts)"
  );
}

mustRun(["bun", "install"], target);
// oxfmt sorts package.json keys; formatting what init wrote with the pinned oxfmt keeps `check` green.
formatWritten(target);
unignoreAndBuildRouteTrees(target);
const rulesAfter = printedConfig(target);
if (rulesBefore !== undefined && rulesAfter !== undefined) {
  const looser = looserRules(rulesBefore, rulesAfter);
  console.log(
    looser.length === 0
      ? "rules: every rule that was on is still on, with the same options"
      : `CHANGED ${looser.length} rules, each off, lower or with other options than before (the owner reviews them and approves with \`bun .omp/scripts/approve.ts\`):\n${looser.map((line) => `  ${line}`).join("\n")}`
  );
}
if (!existsSync(nodePath.join(target, JSCPD_BASELINE))) {
  mustRun(["bun", "x", ...jscpd, "--update-baseline"], target);
  added.push(JSCPD_BASELINE);
  console.log(
    `add  ${JSCPD_BASELINE} (clones already in the code recorded once; new ones fail)`
  );
}
// The lock's `added` hashes are of the final (formatted) content.
const addedHashes = Object.fromEntries(
  added
    .filter((rel) => existsSync(nodePath.join(target, rel)))
    .map((rel) => [rel, sha256(readFileSync(nodePath.join(target, rel)))])
);
writeFileSync(
  nodePath.join(target, ".omp", "kit-lock.json"),
  kitLockText(kitSha, locked, addedHashes)
);
console.log(
  `lock .omp/kit-lock.json (${Object.keys(locked).length} kit-managed files)`
);
formatWritten(target);
const mwg = versions.projectSkills["modern-web-guidance"];
if (
  mwg !== undefined &&
  run(["bun", "x", `modern-web-guidance@${mwg}`, "install"], target).code === 0
) {
  console.log(
    `add  modern-web-guidance ${mwg} (.agents/skills, skills-lock.json)`
  );
}
const clone = freshCloneBuilds(target);
console.log(`${clone.ok ? "clone" : "WARN clone"}: ${clone.message}`);
for (const line of installStackPlugins(target, stacks)) {
  console.log(line);
}
console.log(
  "\nNext: an existing tsconfig.json extends ./tsconfig.base.json; existing code: `bun x oxfmt --write .` (the Ultracite format), then `bun x oxlint --type-aware --type-check -f json | bun .omp/scripts/baseline.ts --init` and `bun .omp/scripts/depcruise.ts --baseline`, and commit; write the project's CLAUDE.md (METHOD.md §3); run `bun run check`; after the kit commit merges, the owner runs METHOD.md §6 (server-side protection) (the Actions policy and the GitHub ruleset)."
);
if (!clone.ok) {
  // The steps above all ran; the exit code still says the project does not build from a fresh clone.
  process.exitCode = 1;
}
