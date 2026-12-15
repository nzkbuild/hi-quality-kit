// Gate ratchet: gate config may only get stricter. Compares each gate file with the base commit and fails when
// a lint rule runs at a lower level or has its options changed, an ignore or allowlist grows, a `check` step or CI/hook command is
// removed, a strict compiler option is turned off, a .omp/baseline.json entry grows, or a kit-managed file no
// longer matches .omp/kit-lock.json.
// A loosening passes only with a new docs/DECISIONS.md row naming the file whose Who column is `owner`.
// Base: GATE_BASE, else origin/$GITHUB_BASE_REF, else merge-base with origin/staging, else HEAD (HEAD^ when
// the tree is clean and HEAD is the base, so a push to staging checks its last commit). A set GATE_BASE or
// GITHUB_BASE_REF that does not resolve is an error: a missing base must not pass a loosening.
// Usage: bun .omp/scripts/gate-ratchet.ts
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { OWNER_ROW } from "./docs-check";
import { isObj, parse } from "./json";
import type { Json, Obj } from "./json";
import { configLoosenings } from "./loosenings";
import type { RuleCategory } from "./loosenings";

/** The committed coverage floor (`.omp/coverage.json` `lines`, percent); no file means 0. */
export const floorOf = (text?: string): number => {
  const lines = text === undefined ? undefined : parse(text)["lines"];
  return typeof lines === "number" ? lines : 0;
};

/** A coverage floor lower than the base's floor. */
export const floorLowered = (
  base: string | undefined,
  now: string | undefined
): string[] =>
  floorOf(now) < floorOf(base)
    ? [`coverage floor lowered from ${floorOf(base)}% to ${floorOf(now)}%`]
    : [];

/** Files whose sha256 differs from the lock (`{ "files": { "<path>": "<sha256>" } }`). */
export const lockMismatches = (
  lock: Obj,
  read: (path: string) => string | undefined
): string[] => {
  const files = isObj(lock["files"]) ? lock["files"] : {};
  return Object.entries(files)
    .filter(([path, sum]) => {
      const text = read(path);
      return (
        text === undefined ||
        createHash("sha256").update(text).digest("hex") !== sum
      );
    })
    .map(([path]) => `kit-managed ${path} differs from .omp/kit-lock.json`);
};

/** Baseline entries (`{ file: { rule: count } }`) added or raised since the base; a deleted baseline is clean. */
export const baselineGrown = (base: Obj | undefined, now: Obj): string[] =>
  Object.entries(now).flatMap(([file, rules]) =>
    Object.entries(isObj(rules) ? rules : {})
      .filter(([rule, n]) => {
        const before = base === undefined ? undefined : base[file];
        const old = isObj(before) ? before[rule] : undefined;
        return typeof n === "number" && n > (typeof old === "number" ? old : 0);
      })
      .map(
        ([rule, n]) => `baseline ${file} ${rule} raised to ${JSON.stringify(n)}`
      )
  );

/** `[from, to, rule]` keys of a dependency-cruiser known-violations list, with moved files renamed. */
export const knownEdges = (
  text: string | undefined,
  renames: Array<[string, string]> = []
): string[] => {
  const to = new Map(renames);
  const path = (file: Json | undefined): Json | undefined =>
    typeof file === "string" ? (to.get(file) ?? file) : file;
  const list: unknown = JSON.parse(text ?? "[]");
  return (Array.isArray(list) ? list : []).map((edge: unknown) => {
    const { from, to: target, rule } = isObj(edge) ? edge : {};
    const name = isObj(rule) ? rule["name"] : undefined;
    return JSON.stringify([path(from), path(target), name]);
  });
};

/** Known dependency-cruiser edges absent at the base (moved files followed). */
export const knownEdgesAdded = (
  base: string | undefined,
  now: string,
  renames: Array<[string, string]> = []
): string[] => {
  const old = new Set(knownEdges(base, renames));
  return knownEdges(now)
    .filter((edge) => !old.has(edge))
    .map((edge) => `known dependency violation added: ${edge}`);
};

const newRowsNaming = (base: string, now: string, file: string): string[] => {
  const old = new Set(base.split("\n"));
  return now
    .split("\n")
    .filter(
      (line) =>
        !old.has(line) &&
        /^\|\s*D?\d+\s*\|/u.test(line) &&
        line.includes(file.split("/").at(-1) ?? file)
    );
};

// Joined, so this kit file itself never carries the comment.
const ALLOW = ["gitleaks", "allow"].join(":");

/** Lines added since `base` that carry a gitleaks allow comment (it skips the secrets scan), read with the
 * base's attributes as text so a PR's `-diff` cannot hide them; `pinned` (kit-lock files) are skipped. */
export const allowsAdded = (
  runGit: (args: string[]) => string | undefined,
  base: string,
  pinned: string[]
): string[] => {
  const exclude = pinned.map((file) => `:(exclude)${file}`);
  const diff = runGit([
    `--attr-source=${base}`,
    "diff",
    "-a",
    "-U0",
    base,
    "--",
    ".",
    ...exclude,
  ]);
  // `+++`/`---` are headers only before a file's first `@@`; after it they are added or removed text.
  let file = "";
  let inHunk = false;
  return (diff ?? "").split("\n").flatMap((line) => {
    if (line.startsWith("diff --git ")) {
      file = line.slice(line.lastIndexOf(" b/") + " b/".length);
      inHunk = false;
    } else if (line.startsWith("@@")) {
      inHunk = true;
    } else if (inHunk && line.startsWith("+") && line.includes(ALLOW)) {
      return [`${file}: ${ALLOW} added: ${line.slice(1)}`];
    }
    return [];
  });
};

/** True when a DECISIONS row new since base names the file and its last cell is `owner`. */
export const ownerApproved = (
  base: string,
  now: string,
  file: string
): boolean =>
  newRowsNaming(base, now, file).some((line) => OWNER_ROW.test(line));

/** New DECISIONS rows (absent at base) that name the file, any Who. Covers kit upgrades the agent records. */
export const agentApproved = (
  base: string,
  now: string,
  file: string
): boolean => newRowsNaming(base, now, file).length > 0;

export type Gate = {
  file: string;
  base: string | undefined;
  now: string | undefined;
  renames?: Array<[string, string]>;
  category: RuleCategory;
  plugins: string[];
  /** Set when .omp/kit-lock.json changed: rows it newly pins, and the dev tool versions it pins. */
  kit?: { files: string[]; devDependencies: Obj; added: Obj } | undefined;
};

const LOCAL_SPEC = /^\.{0,2}\//u;

/** jsPlugins an oxlint config loads: npm package names and repo-relative local files. */
export type JsPlugins = { packages: string[]; files: string[] };

/** What an oxlint config loads as jsPlugins: package names (the name before any subpath) and local files
 * (repo paths), whose code runs inside the linter. */
export const jsPlugins = (oxlintrc: string | undefined): JsPlugins => {
  const entries =
    oxlintrc === undefined ? undefined : parse(oxlintrc)["jsPlugins"];
  const specs = (Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const spec = isObj(entry) ? entry["specifier"] : entry;
    return typeof spec === "string" ? [spec] : [];
  });
  return {
    packages: specs
      .filter((spec) => !LOCAL_SPEC.test(spec))
      .map((spec) =>
        spec
          .split("/")
          .slice(0, spec.startsWith("@") ? 2 : 1)
          .join("/")
      ),
    files: specs
      .filter((spec) => LOCAL_SPEC.test(spec))
      .map((spec) => spec.replace(/^\.\//u, "")),
  };
};

/** Counts keyed by file, with each renamed file under its new path. */
export const renamed = (counts: Obj, renames: Array<[string, string]>): Obj => {
  const to = new Map(renames);
  return Object.fromEntries(
    Object.entries(counts).map(([file, rules]) => [to.get(file) ?? file, rules])
  );
};

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

// A created package.json or tsconfig is judged against an empty one; any other created gate file counts.
const fileLoosenings = ({
  file,
  base,
  now,
  category,
  plugins,
  kit,
}: Gate): string[] => {
  if (now === undefined) {
    return base === undefined ? [] : [`${file} deleted`];
  }
  const options = { category, plugins, pinned: kit?.devDependencies ?? {} };
  if (base !== undefined) {
    return configLoosenings(file, base, now, options);
  }
  if (kit?.files.includes(file) === true || kit?.added[file] === sha256(now)) {
    return [];
  }
  return /(?:^|\/)(?:package|tsconfig[^/]*)\.json$/u.test(file)
    ? configLoosenings(file, "{}", now, options)
    : [`${file} created (direction cannot be checked)`];
};

// A baseline absent at the base is "raised" unless the kit lock's `added` hashes it exactly as init wrote it.
const baselineLoosenings = ({
  file,
  base,
  now,
  renames,
  kit,
}: Gate): string[] =>
  base === undefined && now !== undefined && kit?.added[file] === sha256(now)
    ? []
    : baselineGrown(
        base === undefined ? undefined : renamed(parse(base), renames ?? []),
        parse(now ?? "{}")
      );

export const loosenings = (gate: Gate): string[] => {
  if (gate.file === ".omp/coverage.json") {
    return floorLowered(gate.base, gate.now);
  }
  if (
    gate.file === ".omp/baseline.json" ||
    gate.file === ".omp/jscpd-baseline.json"
  ) {
    return baselineLoosenings(gate);
  }
  return gate.file === ".omp/depcruise-known.json"
    ? knownEdgesAdded(gate.base, gate.now ?? "[]", gate.renames ?? [])
    : fileLoosenings(gate);
};

const git = (args: string[]): string | undefined => {
  const proc = Bun.spawnSync(["git", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
};

// The one reader of "now": the committed HEAD, never the file system, so a symlink or a file an install
// creates later is never what the ratchet judges.
const committed = (path: string): string | undefined =>
  git(["show", `HEAD:${path}`]);

/** True when the working tree matches HEAD and has no untracked files; the index may be stale. */
export const treeClean = (
  runGit: (args: string[]) => string | undefined
): boolean =>
  runGit(["diff", "--name-only", "HEAD", "--"]) === "" &&
  runGit(["ls-files", "--others", "--exclude-standard"]) === "";

/** `[old, new]` paths git sees as moved between `ref` and `target`; without `target`, the working tree
 * (staged moves included). The ratchet passes `HEAD`, so renames come from the commit its "now" files do. */
export const gitRenames = (
  ref: string,
  target?: string
): Array<[string, string]> =>
  (
    git([
      "diff",
      "-M",
      "--name-status",
      "--diff-filter=R",
      ref,
      ...(target === undefined ? [] : [target]),
    ]) ?? ""
  )
    .split("\n")
    .flatMap((line): Array<[string, string]> => {
      const [, from, to] = line.split("\t");
      return from !== undefined && to !== undefined ? [[from, to]] : [];
    });

const cannotResolve = (ref: string): never => {
  console.error(
    `gate-ratchet: cannot resolve base ${ref}; fetch it (actions/checkout fetch-depth: 0) and run again.`
  );
  process.exit(1);
};

/** The commit the ratchet judges against (see the header); undefined when there is no git base. */
export const baseRef = (): string | undefined => {
  const explicit = process.env["GATE_BASE"];
  if (explicit !== undefined && explicit !== "") {
    if (git(["rev-parse", "--verify", `${explicit}^{commit}`]) === undefined) {
      cannotResolve(explicit);
    }
    return explicit;
  }
  const ci = process.env["GITHUB_BASE_REF"];
  if (ci !== undefined && ci !== "") {
    const merge = git(["merge-base", "HEAD", `origin/${ci}`])?.trim();
    if (merge === undefined) {
      cannotResolve(`origin/${ci}`);
    }
    return merge;
  }
  const head = git(["rev-parse", "HEAD"])?.trim();
  const merge = git(["merge-base", "HEAD", "origin/staging"])?.trim() ?? head;
  const clean = treeClean(git);
  return merge === head && clean
    ? (git(["rev-parse", "HEAD^"])?.trim() ?? head)
    : merge;
};

const TREE_GATE =
  /^(?:apps|packages)\/[^/]+\/(?:package|tsconfig)\.json$|(?:^|\/)(?:\.gitattributes|\.oxlintrc\.json|\.env(?:\.(?:local|development|production|test)(?:\.local)?)?)$/u;

/** Gate files; `files` lists the tree at the base and now, so a deleted or created one still counts. */
export const gateFiles = (files: string[]): string[] => [
  ...new Set([
    ".oxlintrc.json",
    "package.json",
    "tsconfig.json",
    "tsconfig.base.json",
    "knip.json",
    ".jscpd.json",
    ".githooks/pre-commit",
    ".githooks/commit-msg",
    ".dependency-cruiser.mjs",
    ".gitleaks.toml",
    ".gitleaksignore",
    "bunfig.toml",
    "bun.lock",
    ...["vite"].flatMap((tool) =>
      ["ts", "mts", "cts", "js", "mjs", "cjs"].map(
        (ext) => `${tool}.config.${ext}`
      )
    ),
    ".oxfmtrc.json",
    "commitlint.config.ts",
    "ruff.toml",
    ".omp/config.yml",
    ".omp/lsp.json",
    ".omp/tsconfig.json",
    ".omp/baseline.json",
    ".omp/depcruise-known.json",
    ".omp/jscpd-baseline.json",
    ".omp/coverage.json",
    ...files.filter(
      (file) => file.startsWith(".github/") || TREE_GATE.test(file)
    ),
  ]),
];

/** Gate paths committed as symlinks (mode 120000 in `git ls-files -s`): a link can point at a file the
 * ratchet never sees, such as one an install creates later. */
export const symlinkedGates = (staged: string): string[] => {
  const links = staged
    .split("\n")
    .flatMap((line) =>
      line.startsWith("120000 ") ? [line.split("\t")[1] ?? ""] : []
    );
  const gates = new Set(gateFiles(links));
  return links
    .filter((file) => gates.has(file))
    .map((file) => `${file}: a symlink; gate files must be regular files`);
};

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

/** What a changed kit lock newly pins: files absent from the base lock, and its `devDependencies`. */
export const kitChange = (lockBase: string, lockNow: string): Gate["kit"] => {
  if (lockBase === lockNow) {
    return undefined;
  }
  const had = parse(lockBase)["files"];
  const now = parse(lockNow);
  const files = isObj(now["files"]) ? Object.keys(now["files"]) : [];
  const old = new Set(isObj(had) ? Object.keys(had) : []);
  return {
    files: files.filter((path) => !old.has(path)),
    devDependencies: isObj(now["devDependencies"])
      ? now["devDependencies"]
      : {},
    added: isObj(now["added"]) ? now["added"] : {},
  };
};

const lockFindings = (
  lockBase: string,
  decisionsBase: string,
  decisionsNow: string
): string[] => {
  const lockText = committed(".omp/kit-lock.json");
  if (lockText === undefined) {
    return [
      ".omp/kit-lock.json deleted: kit-managed files are no longer pinned",
    ];
  }
  const mismatches = lockMismatches(parse(lockText), committed);
  const unrecorded =
    lockBase !== lockText &&
    !ownerApproved(decisionsBase, decisionsNow, "kit-lock.json") &&
    !(
      mismatches.length === 0 &&
      agentApproved(decisionsBase, decisionsNow, "kit-lock.json")
    );
  return unrecorded
    ? [
        ...mismatches,
        ".omp/kit-lock.json changed: kit upgrades need a DECISIONS row naming kit-lock.json with the kit version (Who = agent is fine when the locked files match; only gate weakening needs Who = owner)",
      ]
    : mismatches;
};

const main = (): void => {
  const base = baseRef();
  if (base === undefined) {
    console.log("gate-ratchet: no git base; skipped");
    return;
  }
  // Before the kit was installed at the base there is nothing to ratchet from: init-project replaces a
  // scaffold's gate files on purpose.
  const lockBase = git(["show", `${base}:.omp/kit-lock.json`]);
  if (lockBase === undefined) {
    console.log("gate-ratchet: kit not installed at the base commit; skipped");
    return;
  }
  const decisionsBase = git(["show", `${base}:docs/DECISIONS.md`]) ?? "";
  const decisionsNow = committed("docs/DECISIONS.md") ?? "";
  const renames = gitRenames(base, "HEAD");
  const category = ruleCategory(
    nodePath.resolve(process.env["OXLINT_BIN"] ?? "node_modules/.bin/oxlint")
  );
  const { packages: plugins, files: pluginFiles } = jsPlugins(
    git(["show", `${base}:.oxlintrc.json`])
  );
  const kit = kitChange(lockBase, committed(".omp/kit-lock.json") ?? lockBase);
  const staged = git(["ls-files", "-s"]) ?? "";
  const paths = staged.split("\n").map((line) => line.split("\t")[1] ?? "");
  const tree = [
    ...(git(["ls-tree", "-r", "--name-only", base]) ?? "").split("\n"),
    ...paths,
  ];
  const findings = [...new Set([...gateFiles(tree), ...pluginFiles])].flatMap(
    (file) =>
      loosenings({
        file,
        base: git(["show", `${base}:${file}`]),
        now: committed(file),
        renames,
        category,
        plugins,
        kit,
      })
        .filter(() => !ownerApproved(decisionsBase, decisionsNow, file))
        .map((finding) => `${file}: ${finding}`)
  );
  findings.push(...symlinkedGates(staged));
  if (!ownerApproved(decisionsBase, decisionsNow, ALLOW)) {
    const pinned = parse(lockBase)["files"];
    findings.push(
      ...allowsAdded(git, base, Object.keys(isObj(pinned) ? pinned : {}))
    );
  }
  findings.push(...lockFindings(lockBase, decisionsBase, decisionsNow));
  for (const finding of findings) {
    console.error(`gate-ratchet: ${finding}`);
  }
  if (findings.length > 0) {
    console.error(
      "gate-ratchet: gate config may only get stricter. Undo the loosening, or ask the owner and record a DECISIONS row naming the file with Who = owner."
    );
    process.exitCode = 1;
  }
};

if (import.meta.main) {
  main();
}
