import { commandIndex, SPAWNS } from "./approve-run";

// GitHub's deployment approval endpoints and the `gh run`/`gh workflow` words that approve or reject.
const DEPLOYMENT = /pending_deployments|deployment_protection_rule/u;
const APPROVAL_WORD = /^(?:approve|reject)$/u;

/** True when a gh command in the argvs reads or answers a deployment approval. The owner's login is the reviewer; agents never answer for it. */
export const deploymentApprovalRuns = (argvs: string[][]): boolean =>
  argvs.some((argv) => {
    const at = commandIndex(argv);
    if ((argv[at] ?? "").split("/").at(-1) !== "gh") {
      return false;
    }
    const args = argv.slice(at + 1);
    const approvesRun =
      ["run", "workflow"].includes(args[0] ?? "") && args.some((word) => APPROVAL_WORD.test(word));
    return approvesRun || args.some((word) => DEPLOYMENT.test(word));
  });

/** True when an eval cell names a deployment approval endpoint and starts a process. */
export const evalApprovesDeployment = (code: string): boolean =>
  DEPLOYMENT.test(code) && SPAWNS.test(code);
