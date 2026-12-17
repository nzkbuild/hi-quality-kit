import { existsSync, readFileSync } from "node:fs";
import nodePath from "node:path";

import type {
  BashToolResultEvent,
  ExtensionAPI,
  ToolResultEvent,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";

import {
  commandIndex,
  evalRunsApprove,
  runsApprove,
  SPAWNS,
} from "../../scripts/approve-run";
import { browserRefusal } from "../../scripts/browser-rules";
import { destructiveDelete } from "../../scripts/delete-rules";
import {
  deploymentApprovalRuns,
  evalApprovesDeployment,
} from "../../scripts/deploy-approval";
import { exposesDevServer } from "../../scripts/dev-server-rules";
import { OWNER_ROW } from "../../scripts/docs-check";
import { endOfRunCheck } from "../../scripts/end-check";
import type { GitOut } from "../../scripts/end-check";
import { CODE_FILE } from "../../scripts/gates";
import { gitRuns, gitViolation, headBranch } from "../../scripts/git-rules";
import type { GitRuns } from "../../scripts/git-rules";
import {
  DOOP_KEY_DENIED,
  readsDoopKey,
  typesDoopKey,
} from "../../scripts/secret-rules";
import {
  colonSections,
  EDIT_TOOLS,
  realPaths,
  replacements,
  repoPath,
  treeWrites,
  strings,
  toolInput,
  writtenBy,
} from "../../scripts/writes";
import type { ToolInput } from "../../scripts/writes";

export type Block = { block: true; reason: string };

export const block = (reason: string): Block => ({
  block: true,
  reason: `hi-quality-kit: ${reason}`,
});

// Any suppression marker; allowed ones are filtered out by ALLOWED_SUPPRESSION first.
const SUPPRESSION =
  /(?:oxlint-disable|eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|noqa|type:\s*ignore)/u;

// ~/hi-quality-kit/LINT.md §6: one line, one named rule, a reason. `@ts-expect-error` needs a description.
const ALLOWED_SUPPRESSION =
  /(?:oxlint-disable-next-line\s+[\w/@-]+(?:\s*,\s*[\w/@-]+)*\s+--\s+\S.*|@ts-expect-error\s+\S.*|noqa:\s*[A-Z]+\d+.*)$/u;

const EVIDENCE_PATH = /\/\.omp\/evidence(?:\/|$)/u;

const KIT_MANAGED =
  /^\.omp(?:\/(?:hooks|scripts|evidence|agents)(?:\/|$)|\/kit-lock\.json$|$)/u;

// Tools that only read or search; bash and eval are judged by their text (`typesDoopKey`).
const READ_TOOLS = new Set(["read", "grep", "glob", "find", "lsp", "search"]);

const OWN_CHECK = /^\s*bun run check\s*(?:&&|$)/u;

const ADDING = new Set(["rep", "repn", "before", "after"]);

export const addedText = (input: ToolInput): string =>
  strings(input, [
    "content",
    "input",
    "new_string",
    "newText",
    "patch",
    "diff",
    "out",
  ])
    .flatMap(
      (text) =>
        colonSections(text)
          ?.filter((section) => ADDING.has(section.op))
          .map((section) => section.body) ??
        // hashline and patch edits: drop removed rows (-...) and apply_patch file headers
        text
          .split("\n")
          .filter((line) => !line.startsWith("-") && !line.startsWith("*** "))
    )
    .join("\n");

export const suppressionViolation = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => SUPPRESSION.test(line) && !ALLOWED_SUPPRESSION.test(line));

/** True for a repo-relative path the kit installed at the repo root (`.omp/hooks`, `.omp/scripts`, the lock). */
export const kitManaged = (file: string): boolean => KIT_MANAGED.test(file);

/** Files the project's kit lock pins (the kit's lint and format configs): managed there, free in the kit's own repo. */
export const lockedFiles = (cwd: string): ReadonlySet<string> => {
  try {
    const lock: unknown = JSON.parse(
      readFileSync(nodePath.join(cwd, ".omp", "kit-lock.json"), "utf-8")
    );
    const files =
      typeof lock === "object" && lock !== null && "files" in lock
        ? lock.files
        : undefined;
    return new Set(
      typeof files === "object" && files !== null ? Object.keys(files) : []
    );
  } catch {
    return new Set();
  }
};

// A table row in added text with an owner cell anywhere, or ending in `owner` (a swapped Who cell).
const OWNER_TEXT = /^[+\s]*\|.*(?:\|\s*owner\s*\||\bowner\s*\|?\s*$)/imu;

const isDecisions = (file: string): boolean =>
  file.toLowerCase().endsWith("decisions.md");

/** True for a folder that holds `docs/DECISIONS.md` (`docs`, the repo root). */
const holdsDecisions = (file: string): boolean =>
  file === "" || "docs/decisions.md".startsWith(`${file.toLowerCase()}/`);

/** True when text an agent adds would write an owner-signed DECISIONS row. */
export const forgesOwnerRow = (paths: string[], text: string): boolean =>
  paths.some((file) => isDecisions(file)) && OWNER_TEXT.test(text);

/** True when the edit's replacements, applied to the current file, make a new owner row (`ag`→`own`, `ent`→`er`). */
const replacesIntoOwnerRow = (
  input: ToolInput,
  decisions: string,
  cwd: string
): boolean => {
  const file = nodePath.join(cwd, decisions);
  const before = existsSync(file) ? readFileSync(file, "utf-8") : "";
  const rows = new Set(before.split("\n"));
  let after = before;
  for (const { file: target, old, now } of replacements(input)) {
    const [real] = realPaths([repoPath(target, cwd) ?? target], cwd);
    after = real === decisions ? after.replaceAll(old, now) : after;
  }
  return after.split("\n").some((row) => !rows.has(row) && OWNER_ROW.test(row));
};

/** Suppression rule for an edit that touches code files. */
const codeGate = (paths: string[], input: ToolInput): Block | undefined => {
  if (!paths.some((file) => CODE_FILE.test(file))) {
    return undefined;
  }
  const bad = suppressionViolation(addedText(input));
  return bad === undefined
    ? undefined
    : block(
        `suppression not in ~/hi-quality-kit/LINT.md §6 form: "${bad}". Fix the code, or use \`// oxlint-disable-next-line <rule> -- <why>\` on that one line.`
      );
};

/** Adopted kit files stay read-only. */
const kitGate = (
  file: string,
  locked: ReadonlySet<string>
): Block | undefined =>
  kitManaged(file) || locked.has(file)
    ? block(
        `${file} is kit-managed. Never edit it; re-run the kit's init-project.ts to update it.`
      )
    : undefined;

const kitRefusal = (paths: string[], cwd: string): Block | undefined => {
  const locked = lockedFiles(cwd);
  return paths
    .map((file) => kitGate(file, locked))
    .find((refusal) => refusal !== undefined);
};

const writeGate = (
  paths: string[],
  text: string,
  cwd: string,
  input: ToolInput
): Block | undefined => {
  const real = realPaths(paths, cwd);
  const decisions = real.find((file) => isDecisions(file));
  return forgesOwnerRow(real, text) ||
    (decisions !== undefined && replacesIntoOwnerRow(input, decisions, cwd))
    ? block(
        "only the owner writes a DECISIONS row with Who = owner. For a decision the owner gave you in chat or a form, write Who = `agent, from the owner's instruction` and quote their words in Why; record your own decisions with Who = agent. A gate loosening still needs the owner's own row."
      )
    : kitRefusal(real, cwd);
};

/**
 * Bash and eval never write DECISIONS.md, by any name, or by a folder that holds it when a command restores a whole
 * tree (`git checkout <ref> -- docs`): a copy, move or dd brings rows the guard cannot read.
 */
const decisionsWrite = (
  text: string,
  written: string[],
  cwd: string
): Block | undefined => {
  const path =
    realPaths(written, cwd).find((file) => isDecisions(file)) ??
    realPaths(treeWrites(text, cwd), cwd).find((file) => holdsDecisions(file));
  return path === undefined
    ? undefined
    : block(
        `${path || "."}: bash and eval never write docs/DECISIONS.md; edit it with the edit tool, and agents may not write owner rows (Who = owner).`
      );
};

// A patch applier writes the files its patch names, which the guard cannot read from the command.
const PATCH_DENIED =
  "apply patches with the edit tool so the guard sees the change";

const READ_ONLY_PATCH =
  /^--(?:check|stat|numstat|summary|dry-run|abort|continue|skip|quit)$/u;

const patchRefusal = (run: GitRuns): Block | undefined => {
  const patches = run.argvs.some((argv) => {
    const at = commandIndex(argv);
    const first = argv[at] ?? "";
    return (
      (first === "patch" || first.endsWith("/patch")) &&
      !argv.some((word) => READ_ONLY_PATCH.test(word))
    );
  });
  const applies = run.calls.some(
    (call) =>
      ["apply", "am"].includes(call.sub) &&
      !call.args.some((arg) => READ_ONLY_PATCH.test(arg))
  );
  return patches || applies ? block(PATCH_DENIED) : undefined;
};

const APPROVE_DENIED =
  "approve.ts signs an owner DECISIONS row; only the owner runs it, in their own terminal. Agents never run it.";

const DEPLOY_DENIED =
  "Deployments are approved by the owner's GitHub login. Agents never approve or reject a deployment, through gh api, gh run or gh workflow.";

const browserDenied = (flag: string): string =>
  `chrome-devtools \`${flag}\` leaves the project folder or attaches the owner's own browser or profile. Only the owner authorises that, in their own terminal; use the kit's config and a \`--workspace\` inside the project or /tmp.`;

const DEV_SERVER_DENIED =
  "a dev server on the VPS listens on localhost only; the owner reaches it with `ssh -L 5173:localhost:5173`. Drop `--host`, or use `--host localhost`.";

const bashGate = (
  command: string,
  written: string[],
  cwd: string
): Block | undefined => {
  if (typesDoopKey(command)) {
    return block(DOOP_KEY_DENIED);
  }
  const rule = gitViolation(command, cwd, headBranch);
  if (rule !== undefined) {
    return block(
      `blocked git command (${rule}). Work on a branch from staging; main takes release PRs only; no force push, no history rewrite, no hook bypass.`
    );
  }
  if (runsApprove(gitRuns(command).argvs)) {
    return block(APPROVE_DENIED);
  }
  if (deploymentApprovalRuns(gitRuns(command).argvs)) {
    return block(DEPLOY_DENIED);
  }
  const browser = browserRefusal(gitRuns(command).argvs, cwd);
  if (browser !== undefined) {
    return block(browserDenied(browser));
  }
  if (exposesDevServer(gitRuns(command).argvs)) {
    return block(DEV_SERVER_DENIED);
  }
  const doomed = destructiveDelete(gitRuns(command).argvs, cwd);
  if (doomed !== undefined) {
    return block(
      `\`rm -r ${doomed}\` would delete the repo root, .git, your home folder or files outside the repo. Name the files inside the repo to remove.`
    );
  }
  return (
    patchRefusal(gitRuns(command)) ??
    decisionsWrite(command, written, cwd) ??
    kitRefusal(realPaths(written, cwd), cwd)
  );
};

const evalGate = (
  code: string,
  written: string[],
  cwd: string
): Block | undefined => {
  if (typesDoopKey(code)) {
    return block(DOOP_KEY_DENIED);
  }
  const rule = gitViolation(code, cwd, headBranch);
  if (rule !== undefined) {
    return block(
      `blocked git command in an eval cell (${rule}). Run git through bash.`
    );
  }
  if (evalRunsApprove(code)) {
    return block(APPROVE_DENIED);
  }
  if (evalApprovesDeployment(code)) {
    return block(DEPLOY_DENIED);
  }
  const browser = SPAWNS.test(code)
    ? browserRefusal(gitRuns(code).argvs, cwd)
    : undefined;
  if (browser !== undefined) {
    return block(browserDenied(browser));
  }
  if (SPAWNS.test(code) && exposesDevServer(gitRuns(code).argvs)) {
    return block(DEV_SERVER_DENIED);
  }
  return (
    patchRefusal(
      SPAWNS.test(code) ? gitRuns(code) : { ...gitRuns(code), argvs: [] }
    ) ??
    decisionsWrite(code, written, cwd) ??
    kitRefusal(realPaths(written, cwd), cwd)
  );
};

const isBashResult = (event: ToolResultEvent): event is BashToolResultEvent =>
  event.toolName === "bash";

export default function guard(
  pi: Pick<ExtensionAPI, "on" | "exec" | "sendMessage">
): void {
  const git: GitOut = async (cwd, args) => {
    const result = await pi.exec("git", args, { cwd, timeout: 10_000 });
    return result.code === 0 ? result.stdout : "";
  };
  const end = endOfRunCheck(pi, git);
  pi.on("tool_call", (event, ctx): Block | undefined => {
    const input = toolInput(event.input);
    const { text, written, absolute } = writtenBy(
      event.toolName,
      input,
      ctx.cwd
    );
    if (written.length > 0) {
      end.wrote();
    }
    if (absolute.some((file) => EVIDENCE_PATH.test(file))) {
      return block(
        "hi-quality-kit: bash and eval may not write into .omp/evidence, wherever the path resolves. Verdict files come from the reviewers and the verifier through their own runs."
      );
    }
    if (READ_TOOLS.has(event.toolName) && readsDoopKey(event.input)) {
      return block(DOOP_KEY_DENIED);
    }
    if (event.toolName === "bash") {
      return bashGate(text, written, ctx.cwd);
    }
    if (event.toolName === "eval") {
      return evalGate(text, written, ctx.cwd);
    }
    return EDIT_TOOLS.has(event.toolName)
      ? (writeGate(written, addedText(input), ctx.cwd, input) ??
          codeGate(written, input))
      : undefined;
  });

  const clearAfterOwnGreenCheck = (event: ToolResultEvent): void => {
    if (!isBashResult(event) || event.isError) {
      return;
    }
    const { details } = event;
    if (
      details !== undefined &&
      details.exitCode === undefined &&
      details.timedOut !== true &&
      details.async === undefined &&
      OWN_CHECK.test(strings(toolInput(event.input), ["command"])[0] ?? "")
    ) {
      end.green();
    }
  };

  pi.on("tool_result", clearAfterOwnGreenCheck);

  pi.on("agent_end", (_event, ctx) => {
    if (ctx.agent.kind !== "sub") {
      end.stop(ctx.cwd, ctx.ui.notify.bind(ctx.ui));
    }
  });
}
