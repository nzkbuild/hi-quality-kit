import { homedir } from "node:os";

/** The command alone or with more words after it, so `wrangler deploy` does not catch `wrangler deployments list`. */
const words = (rules: string[]): string[] =>
  rules.flatMap((rule) => [rule, `${rule} *`]);

/** Also with flags between the program and its verb: `git -C app push`, `gh -R a/b pr merge`. */
const withFlags = (program: string, verbs: string[]): string[] =>
  verbs.flatMap((verb) => [`${program} ${verb}`, `${program} -* ${verb}`]);

// Discarding one named file (`git restore a.ts`) does not ask; discarding all of them does.
const GIT = withFlags("git", [
  ...words(["push", "stash drop", "stash clear", "worktree remove"]),
  "reset*--hard*",
  "clean -*f*",
  "branch*-D *",
  "branch*--delete*--force*",
  "branch*--force*--delete*",
  "checkout .",
  "checkout * .",
  "checkout -f*",
  "checkout --force*",
  "restore .",
  "restore --worktree* .",
  "restore --source* .",
  "switch*--discard-changes*",
]);

const GITHUB = withFlags("gh", [
  ...words([
    "pr merge",
    "release create",
    "release delete",
    "release edit",
    "release upload",
    "repo delete",
    "workflow run",
  ]),
  "repo create*--push*",
]);

// Hosting tools; `*` after the name covers a version, a subcommand and flags.
const HOSTS = [
  ...words([
    "wrangler*deploy",
    "wrangler*delete",
    "vercel* promote",
    "vercel* rollback",
    "vercel* remove",
    "vercel* rm",
    "netlify*deploy*--prod",
    "firebase*deploy",
  ]),
  "vercel*--prod*",
  "vercel*--target*production*",
];
const RUNNERS = ["", "bunx *", "bun x *", "npx *", "pnpm *", "yarn *"];

const LIVE = [
  ...RUNNERS.flatMap((runner) => HOSTS.map((rule) => `${runner}${rule}`)),
  ...["npm", "pnpm", "yarn", "bun", "cargo"].flatMap((program) =>
    withFlags(program, words(["publish"]))
  ),
  ...["npm", "pnpm", "yarn", "bun"].flatMap((program) => [
    ...withFlags(program, ["run deploy*", "deploy*"]),
    ...words([`${program} run -* deploy`]),
  ]),
  ...words([
    "yarn npm publish",
    "fly deploy",
    "flyctl deploy",
    "railway up",
    "docker push",
    "supabase db push",
  ]),
];

// A recursive rm of the home folder, a parent folder, the whole project or its history. Build folders and /tmp pass.
const RM_TARGETS = [
  "~*",
  "$HOME*",
  '"$HOME*',
  `${homedir()}*`,
  "../*",
  "..",
  ".",
  "./",
  ".git",
  ".git/",
  "*/.git",
  "*/.git/",
];
const RM = ["rm -*r* ", "rm -*R* "].flatMap((rm) =>
  RM_TARGETS.map((target) => `${rm}${target}`)
);

const RULES = [...GIT, ...GITHUB, ...LIVE, ...RM];

// `rtk`, a command shortener, rewrites `git push` to `rtk git push` before OMP judges it.
const PREFIXES = ["", "rtk ", "timeout *", "sudo *", "env *", "nohup *"];

/**
 * OMP `bash.patterns` rules: the owner says yes on screen before work is deleted, uploaded or put live, in every
 * project. OMP refuses the command where there is no screen, and a project's own settings cannot loosen them.
 * shortcut: judges the command as written, so `bash -c`, a script file, `gh api` or `cd .. && rm -r x` passes; write
 * an extension when that happens in real use.
 */
export const ASK_FIRST = PREFIXES.flatMap((prefix) =>
  RULES.map((rule) => ({
    match: `${prefix}${rule}`,
    approval: "prompt",
  }))
);

// In the eval rule a space stands for what can part two words: a space in a shell string, or quotes and a comma in an
// argument list. `SOME` is up to four words between a program and its verb. The rule may catch too much: the bash
// tool it points to judges the command exactly.
const GAP = String.raw`["'\`,\s\[\]]+`;
const SOME = String.raw`(?:\S+ ){0,4}`;
const SPAWNS = String.raw`^\s*(?:\w+\s*=\s*)?!|^\s*%%(?:bash|sh)\b|\bsh\s*[(\`]|\brun\s*\(|\btool\.bash\b|\bsubprocess\b|\bos\.(?:system|popen)\b|\bBun\.(?:spawn|\$)|\$\`|\bchild_process\b|\bexec(?:File)?(?:Sync)?\s*\(`;
const ASKS = [
  `git ${SOME}(?:push|clean|checkout|restore|drop|clear|remove|--hard|-D|--force|--discard-changes)\\b`,
  `gh ${SOME}(?:merge|delete|upload|release (?:create|edit)|workflow run|--push)\\b`,
  `(?:npm|pnpm|yarn|bun|bunx|npx|cargo|wrangler|vercel|netlify|firebase|fly|flyctl|railway) ${SOME}(?:publish|deploy|up|promote|rollback|delete|remove|rm|--prod|--target\\S*)(?![\\w-])`,
  `(?:docker|supabase db) push\\b`,
  `rm -\\w*[rR]\\w* ${SOME}(?:~|\\$HOME|${homedir()}|\\.\\.|(?:\\S*/)?\\.git\\b|\\.?/?\\*|\\./?(?=["'\`\\s]))`,
].map((rule) => rule.replaceAll(" ", GAP));

/** OMP `toolInterceptor.rules` entries, decided by pattern alone: no AI call is made. */
export const SEND_TO_BASH = [
  {
    tools: ["eval"],
    // Anchored without the `m` flag: unanchored, a 20 KB cell held OMP for over a second.
    pattern: `^(?=[\\s\\S]*?(?:${SPAWNS.replaceAll("^", "(?<![^\\n])")}))[\\s\\S]*?(?<![\\w-])(?:${ASKS.join("|")})`,
    message:
      "This command may delete work, upload or go live, so the owner must be able to say yes first. Run it with the bash tool, on its own: OMP asks them there when needed.",
  },
  {
    tools: ["github"],
    pattern: '"op"\\s*:\\s*"pr_push"',
    message:
      "Pushing needs the owner's yes. Run `git push` with the bash tool: OMP asks them there.",
  },
  {
    // `bash.patterns` cannot name a literal `*`.
    tools: ["bash"],
    pattern: String.raw`\brm\s+-\w*[rR]\w*\s+(?:-\S+\s+)*(?:\./)?\*(?=\s|$|[;&|)])`,
    message:
      "`rm -r *` deletes everything in the folder. Name the folders to delete.",
  },
];
