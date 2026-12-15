import { commandIndex, SPAWNS } from "./approve-run";

// Deployment approval endpoints and the production environment. Reads pass; writes to these are blocked.
const DEPLOYMENT =
  /pending_deployments|deployment_protection_rule|\/environments(?:\/|$)/u;
const GRAPHQL_APPROVE = /approveDeployments|rejectDeployments/u;
const APPROVAL_WORD = /^(?:approve|reject)$/u;
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const WRITE_FLAGS = new Set(["-f", "-F", "--field", "--raw-field", "--input"]);
const EVAL_WRITE = /\b(?:POST|PUT|PATCH|DELETE)\b|-X|--method|--input|-f\b/u;
const GH_API = /["'`]gh["'`][\s\S]*["'`]api["'`]/u;
// The REST endpoint of a `gh api` call: the first word that is an API path, never a field value.
const ENDPOINT =
  /^(?:https?:\/\/[^/]+)?\/?(?:repos|orgs|users|graphql)(?:\/|$)/u;

// The HTTP method a `gh api` word sets, or undefined when the word sets none.
const methodAt = (args: string[], at: number): string | undefined => {
  const word = args[at] ?? "";
  if (word === "-X" || word === "--method") {
    return args[at + 1] ?? "";
  }
  if (word.startsWith("-X")) {
    return word.slice(2);
  }
  return word.startsWith("--method=")
    ? word.slice("--method=".length)
    : undefined;
};

// gh sends a body, and so writes, when a method is POST/PUT/PATCH/DELETE or a field or input flag is given.
const writes = (args: string[]): boolean => {
  const explicit = args
    .map((_, at) => methodAt(args, at))
    .find((method) => method !== undefined);
  return explicit === undefined
    ? args.some((word) => WRITE_FLAGS.has(word))
    : WRITE_METHODS.has(explicit.toUpperCase());
};

const apiApproves = (args: string[]): boolean => {
  const endpoint = args.find((word) => ENDPOINT.test(word)) ?? "";
  return (
    args.some((word) => GRAPHQL_APPROVE.test(word)) ||
    (writes(args) && DEPLOYMENT.test(endpoint))
  );
};

/** True when a gh command in the argvs approves or rejects a deployment, or edits the production gate. The owner's login is the reviewer; agents never answer for it. */
export const deploymentApprovalRuns = (argvs: string[][]): boolean =>
  argvs.some((argv) => {
    const at = commandIndex(argv);
    if ((argv[at] ?? "").split("/").at(-1) !== "gh") {
      return false;
    }
    const args = argv.slice(at + 1);
    const [sub = "", word = ""] = args;
    if (sub === "api") {
      return apiApproves(args.slice(1));
    }
    if (sub === "run" || sub === "workflow") {
      return APPROVAL_WORD.test(word);
    }
    if (sub === "variable") {
      return (
        ["set", "delete"].includes(word) && args.includes("AUTONOMY_LEVEL")
      );
    }
    return false;
  });

/** True when an eval cell calls the GraphQL approval, or writes a deployment endpoint by starting a process. */
export const evalApprovesDeployment = (code: string): boolean =>
  GRAPHQL_APPROVE.test(code) ||
  (DEPLOYMENT.test(code) &&
    SPAWNS.test(code) &&
    GH_API.test(code) &&
    EVAL_WRITE.test(code));
