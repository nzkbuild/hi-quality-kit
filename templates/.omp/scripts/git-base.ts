import type { Exec } from "./gates";

/** `origin/<name>` when the remote branch exists (what a PR merges into), else a local `<name>`, else undefined. */
export const resolveRef = async (
  exec: Exec,
  name: string
): Promise<string | undefined> => {
  const [remote, local] = await Promise.all([
    exec("git", [
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/remotes/origin/${name}`,
    ]),
    exec("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`]),
  ]);
  if (remote.code === 0) {
    return `origin/${name}`;
  }
  return local.code === 0 ? name : undefined;
};

/** The repo's default branch (`origin/HEAD`), for a repo that has neither staging nor main (`master`, `trunk`). */
const defaultBranch = async (exec: Exec): Promise<string | undefined> => {
  const head = await exec("git", [
    "symbolic-ref",
    "--short",
    "refs/remotes/origin/HEAD",
  ]);
  const name = head.stdout.trim().replace(/^origin\//u, "");
  return head.code === 0 && name !== "" ? name : undefined;
};

/** The branch a PR defaults to: staging, else main, else the repo's default branch; `staging` when none is found. */
export const baseBranch = async (exec: Exec): Promise<string> => {
  const [staging, main] = await Promise.all([
    resolveRef(exec, "staging"),
    resolveRef(exec, "main"),
  ]);
  if (staging !== undefined) {
    return "staging";
  }
  return main === undefined
    ? ((await defaultBranch(exec)) ?? "staging")
    : "main";
};
