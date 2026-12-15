import { describe, expect, test } from "bun:test";
import { deploymentApprovalRuns } from "../templates/.omp/scripts/deploy-approval";
import { gitRuns } from "../templates/.omp/scripts/git-rules";

const blocked = (command: string): boolean => deploymentApprovalRuns(gitRuns(command).argvs);

describe("agents never approve or reject a deployment", () => {
  // Allowed on main today: no rule covers the GitHub deployment API.
  test("a gh api approval of a pending deployment is blocked", () => {
    expect(
      blocked(
        "gh api -X POST repos/o/r/actions/runs/1/pending_deployments -f state=approved -f comment=ok",
      ),
    ).toBe(true);
  });

  test.each([
    "gh api repos/o/r/environments/production/deployment_protection_rule",
    "gh api repos/o/r/actions/runs/1/pending_deployments",
    "cd /repo && gh api repos/o/r/actions/runs/1/pending_deployments",
    "gh run approve 123",
    "gh workflow reject 123",
  ])("blocks %s", (command) => {
    expect(blocked(command)).toBe(true);
  });

  test.each(["gh api repos/o/r/actions/runs", "gh run view 123", "git status"])(
    "allows %s",
    (command) => {
      expect(blocked(command)).toBe(false);
    },
  );
});
