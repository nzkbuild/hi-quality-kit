export const git = (args: string[]): string | undefined => {
  const proc = Bun.spawnSync(["git", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return proc.exitCode === 0 ? proc.stdout.toString() : undefined;
};

// The one reader of "now": the committed HEAD, never the file system, so a symlink or a file an install
// creates later is never what the ratchet judges.
export const committed = (path: string): string | undefined =>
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
  const merge =
    [
      "origin/staging",
      "origin/main",
      git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])?.trim(),
    ]
      .flatMap((ref) => (ref === undefined || ref === "" ? [] : [ref]))
      .map((ref) => git(["merge-base", "HEAD", ref])?.trim())
      .find((found) => found !== undefined) ?? head;
  const clean = treeClean(git);
  return merge === head && clean
    ? (git(["rev-parse", "HEAD^"])?.trim() ?? head)
    : merge;
};
