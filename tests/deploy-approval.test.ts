import { describe, expect, test } from "bun:test";

import { deploymentApprovalRuns } from "../templates/.omp/scripts/deploy-approval";
import { gitRuns } from "../templates/.omp/scripts/git-rules";

const blocked = (command: string): boolean =>
  deploymentApprovalRuns(gitRuns(command).argvs);

describe("agents never approve, reject or reconfigure the production gate", () => {
  // Allowed on main today: no rule covers the GitHub deployment API. This is the repro.
  test("a gh api approval of a pending deployment is blocked", () => {
    expect(
      blocked(
        "gh api -X POST repos/o/r/actions/runs/1/pending_deployments -f state=approved -f comment=ok"
      )
    ).toBe(true);
  });

  test.each([
    "gh api -X POST repos/o/r/actions/runs/1/pending_deployments",
    "gh api repos/o/r/actions/runs/1/pending_deployments -X PUT",
    "gh api -XPOST repos/o/r/environments/production/deployment_protection_rule",
    "gh api -X PUT repos/o/r/environments/production --input -",
    "gh api --method DELETE repos/o/r/environments/production",
    "gh api repos/o/r/environments/production -f wait_timer=0",
    "gh api graphql -f query='mutation { approveDeployments(input: {}) { clientMutationId } }'",
    "gh api graphql -f query='mutation { rejectDeployments(input: {}) { clientMutationId } }'",
    "gh run approve 123",
    "gh workflow reject 123",
    "gh variable set AUTONOMY_LEVEL --body L3",
    "gh variable delete AUTONOMY_LEVEL",
    "cd /repo && gh api -X POST repos/o/r/actions/runs/1/pending_deployments",
  ])("blocks %s", (command) => {
    expect(blocked(command)).toBe(true);
  });

  test.each([
    "gh api repos/o/r/actions/runs/1/pending_deployments",
    "gh api repos/o/r/actions/runs/1/pending_deployments -X GET",
    "gh api repos/o/r/environments/production",
    "gh api repos/o/r/environments/production/deployment_protection_rule",
    "gh api repos/o/r/actions/runs",
    "gh run list --workflow approve",
    "gh run view 123",
    "gh variable list",
    "gh variable set OTHER_NAME --body x",
    "git status",
    "gh api repos/o/r/pulls/7/comments -f body='Use ENV here' -f commit_id=abc123 -f path=config/environments/production.rb -F line=12",
    "gh api repos/o/r/pulls/7/comments -f body='Use ENV here' -f commit_id=abc123 -f path=src/environments/environment.prod.ts -F line=3",
  ])("allows %s", (command) => {
    expect(blocked(command)).toBe(false);
  });
});
