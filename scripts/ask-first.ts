import { homedir } from "node:os";

const GIT = [
  "push*",
  "reset --hard*",
  "clean -*f*",
  "branch -D*",
  "stash drop*",
  "stash clear*",
  "worktree remove *",
];

// Hosting tools, run directly or through a package runner.
const HOSTS = [
  "vercel --prod*",
  "vercel * --prod*",
  "vercel remove *",
  "vercel rm *",
  "wrangler deploy*",
  "wrangler delete*",
];
const RUNNERS = ["", "bunx ", "bun x ", "npx ", "pnpm dlx "];

const LIVE = [
  "gh pr merge*",
  "gh release create*",
  "gh release delete*",
  "gh repo delete*",
  "gh workflow run*",
  "npm publish*",
  "bun publish*",
  "cargo publish*",
  "fly deploy*",
  "railway up*",
  "bun run deploy*",
  "npm run deploy*",
  "pnpm deploy*",
  "pnpm run deploy*",
  ...RUNNERS.flatMap((runner) => HOSTS.map((rule) => `${runner}${rule}`)),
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
  "*/.git",
];
const RM = ["rm -*r* ", "rm -*R* "].flatMap((rm) =>
  RM_TARGETS.map((target) => `${rm}${target}`)
);

// `rtk`, a command shortener, rewrites `git push` to `rtk git push` before OMP judges it.
const PREFIXES = ["", "rtk ", "timeout * "];

/**
 * OMP `bash.patterns` rules: the owner says yes on screen before work is deleted, uploaded or put live, in every
 * project. OMP refuses the command where there is no screen, and a project's own settings cannot loosen them.
 * shortcut: judges the command as written, so `bash -c`, a script file or
 * `cd .. && rm -r x` passes; write an extension when that happens in real use.
 */
export const ASK_FIRST = PREFIXES.flatMap((prefix) =>
  [
    ...GIT.flatMap((rule) => [`git ${rule}`, `git -C * ${rule}`]),
    ...LIVE,
    ...RM,
  ].map((rule) => ({ match: `${prefix}${rule}`, approval: "prompt" }))
);

// Between two words of a command: a space in a shell string, or quotes and a comma in an argument list.
const GAP = String.raw`["'\`,\s]+`;
const SPAWNS = String.raw`\bsh\s*[(\`]|\bsubprocess\b|\bos\.(?:system|popen)\b|\bBun\.(?:spawn|\$)|\$\`|\bchild_process\b|\bexec(?:File)?(?:Sync)?\s*\(`;
const ASKS = [
  "git (?:-C \\S+ )?(?:push|reset --hard|clean -\\w*f|branch -D|stash (?:drop|clear)|worktree remove)\\b",
  "gh (?:pr merge|release (?:create|delete)|repo delete|workflow run)\\b",
  "(?:npm|bun|cargo) publish\\b",
  "(?:npm|pnpm|bun) (?:run )?deploy\\b",
  "vercel (?:\\S+ )*?--prod\\b",
  "vercel (?:rm|remove)\\b",
  "wrangler (?:deploy|delete)\\b",
  "fly deploy\\b",
  "railway up\\b",
  `rm -\\w*[rR]\\w* (?:~|\\$HOME|${homedir()}|\\.\\.|\\.git\\b|\\.(?=["'\`\\s]))`,
].map((rule) => rule.replaceAll(" ", GAP));

/** OMP `toolInterceptor.rules` entries: the same commands go to the bash tool, whose rules ask. No AI call is made. */
export const SEND_TO_BASH = [
  {
    tools: ["eval"],
    pattern: `(?=[\\s\\S]*(?:${SPAWNS}))(?:^|[\\s\\S]*?[^\\w-])(?:${ASKS.join("|")})`,
    message:
      "This command deletes work, uploads or goes live, so the owner must say yes first. Run it with the bash tool, on its own: OMP asks them there.",
  },
  {
    tools: ["github"],
    pattern: '"op"\\s*:\\s*"pr_push"',
    message:
      "Pushing needs the owner's yes. Run `git push` with the bash tool: OMP asks them there.",
  },
];
