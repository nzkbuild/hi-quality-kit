// Skill automation for the hi-quality-kit method. Loaded by OMP from <project>/.omp/hooks/pre/.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import nodePath from "node:path";

import type {
  HookAPI,
  ToolCallEventResult,
  ToolResultEventResult,
} from "@oh-my-pi/pi-coding-agent/extensibility/hooks";

import {
  CODE_FILE,
  EVIDENCE_DIR,
  UI_FILE,
  git,
  lines,
  prKind,
  prProblems,
} from "../../scripts/gates";
import type { Exec, PrKind } from "../../scripts/gates";
import { baseBranch, resolveRef } from "../../scripts/git-base";
import { leadingFolder } from "../../scripts/git-cwd";
import { cleanVerdicts, recordEvidence } from "../../scripts/reviews";
import { executed } from "../../scripts/run-argvs";
import {
  EDIT_TOOLS,
  strings,
  toolInput,
  touchedPaths,
} from "../../scripts/writes";
import type { ToolInput } from "../../scripts/writes";

/** Skills the hook injects; doctor checks each resolves. */
export const HOOK_SKILLS = {
  ui: "ux-ui",
  code: "tdd",
  audit: "ponytail-audit",
  burnDown: "burn-down",
} as const;

// OMP's plugin cache: every pinned plugin, one version each.
const PLUGIN_CACHE = nodePath.join(
  homedir(),
  ".omp",
  "plugins",
  "cache",
  "plugins"
);
// pstack ships a `tdd` too; the kit's copy is the mattpocock one.
const SKILL_OWNER = new Map([["tdd", "*___mattpocock-skills___*"]]);
const PR_CREATE = /\bgh\s+pr\s+create\b/u;

type GhRun = { args: string[]; chained: boolean };

/**
 * The arguments of the `gh pr <sub>` command a bash command really runs (not one named in a heredoc body or a quoted
 * string), and whether other work than a `cd` runs before it.
 */
const ghPr = (command: string, subcommand: string): GhRun | undefined => {
  const argvs = executed(command);
  for (const [at, argv] of argvs.entries()) {
    // Any position: `tmux new gh pr merge 3` or a wrapper the guard does not know still reaches the gate.
    for (const [place, word] of argv.entries()) {
      const pr = argv.indexOf("pr", place);
      if (
        (word.split("/").at(-1) ?? "") === "gh" &&
        pr !== -1 &&
        argv[pr + 1] === subcommand
      ) {
        return {
          args: argv.slice(pr + 2),
          chained: argvs.slice(0, at).some((before) => before[0] !== "cd"),
        };
      }
    }
  }
  return undefined;
};

const ownCall = (run: GhRun, what: string): string =>
  run.chained
    ? `\nRun \`gh pr ${what}\` as its own call, not chained after other commands.`
    : "";

const skillRead = (toolName: string, input: ToolInput): string | undefined =>
  toolName === "read"
    ? /^skill:\/\/(?<skill>[\w-]+)/u.exec(strings(input, ["path"])[0] ?? "")
        ?.groups?.["skill"]
    : undefined;

const COMMIT_ALL =
  "hi-quality-kit: `gh pr create` needs every change committed; the gates judge the committed code. Commit, then create the PR.";
/** `gh pr checks` arguments for a `gh pr merge` command: its PR selector and `-R/--repo`, if given. */
export const checksArgs = (mergeArgs: string): string[] => {
  // Only this command's own arguments: stop at the first shell operator.
  const own = mergeArgs.split(/&&|\|\||;|\|/u)[0] ?? "";
  const tokens = own.split(/\s+/u).filter((token) => token !== "");
  const repoAt = tokens.findIndex(
    (token) => token === "-R" || token === "--repo"
  );
  const repo = repoAt === -1 ? [] : ["-R", tokens[repoAt + 1] ?? ""];
  // shortcut: a quoted --body/--subject value can be taken for the selector; checks then fail closed.
  const selector = tokens.find(
    (token, index) =>
      !token.startsWith("-") && (repoAt === -1 || index !== repoAt + 1)
  );
  return [
    "pr",
    "checks",
    ...(selector === undefined ? [] : [selector]),
    ...repo,
  ];
};

// `gh -q` prints the plain lines parsed here; no JSON handling needed.
const JQ_REQUIRED =
  '.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context';

/** The status checks the base branch's ruleset requires; none when unreadable or none required. */
const requiredChecks = async (
  viewArgs: string[],
  exec: Exec
): Promise<string[]> => {
  const view = await exec("gh", [
    ...viewArgs,
    "--json",
    "baseRefName,url",
    "-q",
    '.baseRefName + " " + .url',
  ]);
  const [base = "", url = ""] = view.stdout.trim().split(" ");
  const repo = /github\.com\/(?<repo>[^/]+\/[^/]+)\/pull\//u.exec(url)
    ?.groups?.["repo"];
  if (view.code !== 0 || base === "" || repo === undefined) {
    return [];
  }
  const rules = await exec("gh", [
    "api",
    `repos/${repo}/rules/branches/${base}`,
    "-q",
    JQ_REQUIRED,
  ]);
  return rules.code === 0 ? lines(rules.stdout) : [];
};

const notGreen = (detail: string, out: string, own: string): string =>
  `hi-quality-kit: CI is not green on this PR (${detail}). Wait for every check to pass, fix any failure, then merge.${own}\n\n${out.slice(-1500)}`;

/**
 * Blocks `gh pr merge` until the checks the base branch's ruleset requires passed (`gh api .../rules/branches`);
 * when the ruleset cannot be read or requires none, until every check passed.
 */
export const mergeGate = async (
  command: string,
  exec: Exec
): Promise<string | undefined> => {
  const merge = ghPr(command, "merge");
  if (merge === undefined) {
    return undefined;
  }
  const own = ownCall(merge, "merge");
  const checksCommand = checksArgs(merge.args.join(" "));
  const required = await requiredChecks(
    ["pr", "view", ...checksCommand.slice(2)],
    exec
  );
  if (required.length === 0) {
    const checks = await exec("gh", checksCommand);
    return checks.code === 0
      ? undefined
      : notGreen(`\`gh pr checks\` exit ${checks.code}`, checks.stdout, own);
  }
  const checks = await exec("gh", [
    ...checksCommand,
    "--json",
    "name,bucket",
    "-q",
    '.[] | .name + "\t" + .bucket',
  ]);
  const passed = new Set(
    lines(checks.stdout)
      .map((line) => line.split("\t"))
      .filter(([, bucket]) => bucket === "pass" || bucket === "skipping")
      .map(([name]) => name)
  );
  const open = required.filter((name) => !passed.has(name));
  return open.length === 0
    ? undefined
    : notGreen(
        `required checks not passed: ${open.join(", ")}`,
        checks.stdout,
        own
      );
};

/** The value of a `gh pr create` flag (`--base x`, `--base=x`, `-B x`), unquoted, without an `owner:` prefix. */
export const prFlag = (
  command: string,
  names: string[]
): string | undefined => {
  const own =
    command.slice(command.search(PR_CREATE)).split(/&&|\|\||;|\|/u)[0] ?? "";
  const tokens = own.match(/"[^"]*"|'[^']*'|\S+/gu) ?? [];
  const at = tokens.findIndex((token) =>
    names.includes(token.split("=")[0] ?? "")
  );
  const token = tokens[at] ?? "";
  const raw = token.includes("=")
    ? token.slice(token.indexOf("=") + 1)
    : tokens[at + 1];
  return at === -1 || raw === undefined
    ? undefined
    : raw.replaceAll(/^["']|["']$/gu, "").replace(/^[^:]*:/u, "");
};

/** The lead skill of the job a file edit belongs to. */
export const leadSkill = (file: string): string | undefined => {
  if (UI_FILE.test(file)) {
    return HOOK_SKILLS.ui;
  }
  return CODE_FILE.test(file) ? HOOK_SKILLS.code : undefined;
};

/** A skill's SKILL.md body from the plugin cache, at any depth under a plugin's skills/. */
export const skillBody = (
  name: string,
  root = PLUGIN_CACHE
): string | undefined => {
  if (!existsSync(root)) {
    return undefined;
  }
  const plugin = SKILL_OWNER.get(name) ?? "*";
  const first = new Bun.Glob(`${plugin}/skills/**/${name}/SKILL.md`)
    .scanSync(root)
    .next();
  return first.done === true
    ? undefined
    : readFileSync(nodePath.join(root, first.value), "utf-8");
};

const skillBlock = (name: string): string =>
  `<skill name="${name}" files="skill://${name}/<file>">\n${skillBody(name) ?? `Read skill://${name}.`}\n</skill>`;

/** True when no tracked file differs from HEAD; a commit through another index leaves the real one stale. */
export const committed = async (exec: Exec): Promise<boolean> => {
  const diff = await exec("git", ["diff", "--name-only", "HEAD", "--"]);
  return diff.code === 0 && diff.stdout.trim() === "";
};

/** Blocks `gh pr create` on uncommitted work or a missing review or release gate. */
export const createGate = async (
  command: string,
  exec: Exec
): Promise<string | undefined> => {
  const create = ghPr(command, "create");
  if (create === undefined) {
    return undefined;
  }
  const named = prFlag(command, ["--base", "-B"]) ?? (await baseBranch(exec));
  const [current, clean, base] = await Promise.all([
    git(exec, ["rev-parse", "--abbrev-ref", "HEAD"]),
    committed(exec),
    resolveRef(exec, named),
  ]);
  const branch = current.trim();
  if (base === undefined) {
    return `hi-quality-kit: base \`${named}\` not found locally or on origin; fetch it, or pass the PR base with --base.`;
  }
  const head = prFlag(command, ["--head", "-H"]);
  if (head !== undefined && head !== branch) {
    return `hi-quality-kit: run \`gh pr create\` from \`${head}\` itself; the gates judge the checked-out branch.`;
  }
  if (!clean) {
    return COMMIT_ALL;
  }
  const kind = await prKind(exec, base, branch);
  const problems = await prProblems(exec, { kind, base, branch, head: "HEAD" });
  if (problems.length === 0) {
    return undefined;
  }
  const others = await exec("git", [
    "ls-files",
    "--others",
    "--exclude-standard",
    "--",
    EVIDENCE_DIR,
  ]);
  const untracked = lines(others.stdout);
  const spawn =
    untracked.length > 0
      ? `The verdicts are recorded but not committed (${untracked.join(", ")}). Commit ${EVIDENCE_DIR}/ in its own call, then run \`gh pr create\` alone.`
      : `Spawn each named agent once; the hook adds its clean verdict to ${EVIDENCE_DIR}/. Commit that folder, then create the PR.`;
  const fix: Record<PrKind, string> = {
    release: `Run each gate (METHOD §5), record it in docs/VERIFICATION.md with its evidence, and close every Assumed claim.\n\n${skillBlock(HOOK_SKILLS.audit)}\n\n${skillBlock(HOOK_SKILLS.burnDown)}`,
    feature: spawn,
    "wrong-base": "Retarget the PR with `--base staging`.",
  };
  return `hi-quality-kit: \`gh pr create\` into \`${named}\` is held:\n- ${problems.join("\n- ")}\n${fix[kind]}${ownCall(create, "create")}`;
};

export default function skills(pi: HookAPI): void {
  // Session id + skill name: one hand-over per skill per session, also when the hook outlives a /new.
  const handedOver = new Set<string>();
  const readSkills = new Set<string>();

  const firstHandOver = (session: string, skill: string): boolean => {
    const key = `${session}:${skill}`;
    if (handedOver.has(key)) {
      return false;
    }
    handedOver.add(key);
    return true;
  };

  pi.on(
    "tool_call",
    async (event, ctx): Promise<ToolCallEventResult | undefined> => {
      const input = toolInput(event.input);
      const session = ctx.sessionManager.getSessionId();
      const read = skillRead(event.toolName, input);
      if (read !== undefined) {
        readSkills.add(`${session}:${read}`);
        return undefined;
      }
      const command = event.toolName === "bash" ? input["command"] : undefined;
      if (typeof command !== "string") {
        return undefined;
      }
      // `cd ~/other-repo && gh pr create` is judged in that repo, not the session's
      const where = leadingFolder(command, ctx.cwd);
      const exec: Exec = async (cmd, args) =>
        pi.exec(cmd, args, { cwd: where, timeout: 30_000 });
      try {
        const reason =
          (await mergeGate(command, exec)) ?? (await createGate(command, exec));
        return reason === undefined ? undefined : { block: true, reason };
      } catch (error) {
        // A failed `cd` leaves no folder to run the gates in; exec throws ENOENT (or ENOTDIR).
        const folder =
          error instanceof Error &&
          "code" in error &&
          (error.code === "ENOENT" || error.code === "ENOTDIR");
        return {
          block: true,
          reason: folder
            ? `hi-quality-kit: cannot judge \`gh pr\` in \`${where}\`: the folder does not exist or cannot be entered. Check the \`cd\` path, then run it again.`
            : "hi-quality-kit: cannot judge this `gh pr` command: the gate check failed to run. Run it again as its own call.",
        };
      }
    }
  );

  // Verdicts arrive in wait results and async deliveries alike; each turn's end sees both.
  pi.on("turn_end", async (_event, ctx) => {
    const exec: Exec = async (cmd, args) =>
      pi.exec(cmd, args, { cwd: ctx.cwd, timeout: 30_000 });
    await recordEvidence(
      exec,
      ctx.cwd,
      cleanVerdicts(ctx.sessionManager.getBranch())
    );
  });

  // tool_result, not tool_call: a call the guard blocks never runs, so its skill stays unloaded.
  pi.on("tool_result", (event, ctx): ToolResultEventResult | undefined => {
    const session = ctx.sessionManager.getSessionId();
    const input = toolInput(event.input);
    if (event.isError === true || !EDIT_TOOLS.has(event.toolName)) {
      return undefined;
    }
    const paths = touchedPaths(input, ctx.cwd);
    const skill = paths
      .map((file) => leadSkill(file))
      .find(
        (name) =>
          name !== undefined &&
          !readSkills.has(`${session}:${name}`) &&
          firstHandOver(session, name)
      );
    if (skill === undefined) {
      return undefined;
    }
    return {
      additionalContext: `hi-quality-kit: this edit starts a job whose lead skill is ${skill}. Follow it from now on.\n\n${skillBlock(skill)}`,
    };
  });
}
