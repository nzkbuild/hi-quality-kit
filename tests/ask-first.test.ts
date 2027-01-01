import { expect, test } from "bun:test";
import { homedir } from "node:os";

import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { BashTool } from "@oh-my-pi/pi-coding-agent/tools/bash";
import { checkToolInterception } from "@oh-my-pi/pi-coding-agent/tools/tool-interceptor";

import { SEND_TO_BASH } from "../scripts/ask-first";
import { kitSettings } from "../scripts/lib";

// OMP's own bash tool judges the commands, with the exact value install.ts writes.
const settings = Settings.isolated({
  "bash.patterns": JSON.parse(kitSettings(4)["bash.patterns"] ?? "[]"),
});
const tool: BashTool = Reflect.construct(BashTool, [{ settings, cwd: "/tmp" }]);
const asks = (command: string): boolean => {
  const decision = tool.approval({ command });
  return typeof decision === "object" && decision.policy === "prompt";
};

test.each([
  "git push",
  "git push -u origin feat/x",
  "cd app && git add . && git push",
  "git -C /root/app push origin main",
  "timeout 60 git push",
  "rtk git push origin feat",
  "cd app && rtk git add . && rtk git push",
  "timeout 60 rtk git push",
  "rtk gh pr merge 12 --squash",
  "gh pr merge 12 --squash",
  "gh release create v1",
  "gh repo delete me/app --yes",
  "npm publish",
  "bun run deploy",
  "bunx vercel --prod",
  "vercel deploy --prod --yes",
  "bun x wrangler deploy",
  "git reset --hard HEAD~1",
  "git clean -fd",
  "git branch -D old",
  "git worktree remove ../old --force",
  "git stash drop",
  `rm -rf ${homedir()}/app`,
  "rm -rf ~/app",
  'rm -rf "$HOME/app"',
  "rm -r ../other",
  "rm -rf .git",
  "rm -rf .",
  "rm -fr ./",
  "rm --recursive ../other",
  "bun test && rm -rf ~/app",
  "git -c user.name=x push",
  "git --no-pager push",
  "sudo git push",
  "nohup git push",
  "git -C app push upstream main",
  "git --no-pager push fork HEAD",
  "env CI=1 git push",
  "git checkout -- .",
  "git checkout .",
  "git checkout -f main",
  "git restore .",
  "git switch --discard-changes main",
  "git reset -q --hard HEAD",
  "git reset HEAD~1 --hard",
  "git branch --delete --force x",
  "git branch -q -D x",
  "rm -rf .git/",
  "rm -rf ./.git/",
  "gh -R a/b pr merge 3",
  "gh release upload v1 a.zip",
  "gh release edit v1 --draft=false",
  "gh repo create x --source . --push",
  "wrangler pages deploy dist",
  "wrangler versions deploy",
  "wrangler --env prod deploy",
  "bunx wrangler@4 deploy",
  "npx -y wrangler deploy",
  "pnpm exec wrangler deploy",
  "npx vercel@latest --prod",
  "npx --yes vercel --prod",
  "yarn dlx vercel --prod",
  "vercel deploy --target=production",
  "vercel promote x",
  "vercel rollback",
  "netlify deploy --prod",
  "pnpm publish",
  "pnpm -r publish",
  "npm -w a publish",
  "yarn npm publish",
  "yarn deploy",
  "pnpm --filter web deploy",
  "bun run --cwd app deploy",
  "bun --cwd app run deploy",
  "npm --prefix web run deploy",
  "CI=1 bun run deploy",
  "flyctl deploy",
  "docker push a/b",
  "supabase db push",
  "bun run wrangler deploy",
  "npm exec -- vercel --prod",
])("asks the owner before: %s", (command) => {
  expect(asks(command)).toBe(true);
});

const sentToBash = async (name: string, args: unknown): Promise<boolean> => {
  const result = await checkToolInterception(name, args, {
    rules: SEND_TO_BASH,
  });
  return result.block;
};

test.each([
  "print(sh('git push origin feat'))",
  "await sh`git push`",
  "import subprocess\nsubprocess.run(['git', 'push', 'origin', 'feat'])",
  "subprocess.run(['git', '-C', '/root/app', 'push'])",
  "await Bun.$`cd app && git push`",
  'Bun.spawnSync(["gh", "pr", "merge", "12"])',
  "sh('rm -rf ~/app')",
  "sh('rm -rf ../app')",
  "sh('bunx vercel --prod')",
  "sh('bunx wrangler deploy')",
  "!npm publish",
  "x = 1\n!git push",
  "out = !git push",
  "%%bash\nnpm publish",
  "await tool.bash({ command: 'git push' })",
  "sh('bunx wrangler pages deploy dist')",
  "sh('bunx vercel@latest --prod')",
  "sh('pnpm publish')",
  "sh('git reset HEAD~1 --hard')",
  "sh('git checkout -- .')",
  "sh('rm -rf *')",
  "sh('rm --recursive ../app')",
])("an eval cell cannot run: %s", async (code) => {
  expect(await sentToBash("eval", { language: "py", code })).toBe(true);
});

test.each([
  "print('git push')",
  "sh('git status')",
  "sh('git log --oneline')",
  "sh('rm -rf /tmp/work')",
  "sh('rm -rf .cache dist')",
  "sh('bun test'); stack.push(1)",
  "subprocess.run(['rg', 'deploy', 'docs'])",
])("an eval cell may run: %s", async (code) => {
  expect(await sentToBash("eval", { language: "py", code })).toBe(false);
});

test("the eval rule stays fast on compact lists and blank lines", async () => {
  const names = Array.from({ length: 50 }, (_, index) => `item${index}`);
  const deps = Object.fromEntries(names.map((name) => [name, "^1.0.0"]));
  const start = performance.now();
  for (const code of [
    `Bun.spawnSync(${JSON.stringify(["git", "add", ...names])})`,
    `sh('ls')\nconst x = ${JSON.stringify(["bun", ...names])}`,
    `subprocess.run(${JSON.stringify(["rm", "-rf", ...names])})`,
    `sh('ls')\nconst x = ${JSON.stringify({ name: "bun", dependencies: deps })}`,
    `sh('ls')${"\n".repeat(20_000)}`,
    `sh('ls')\nconst x = [${'"rm","-rf",'.repeat(5000)}]`,
  ]) {
    expect(await sentToBash("eval", { code })).toBe(false);
  }
  expect(performance.now() - start).toBeLessThan(200);
});

test("the eval rule stays fast on a large cell", async () => {
  const plain = "const value = rows.map((row) => row.total);\n".repeat(500);
  const start = performance.now();
  expect(await sentToBash("eval", { code: `sh('ls')\n${plain}` })).toBe(false);
  expect(
    await sentToBash("eval", { code: `sh('x ${"vercel ".repeat(3000)}')` })
  ).toBe(false);
  expect(performance.now() - start).toBeLessThan(200);
});

test("bash refuses to delete everything in a folder by wildcard", async () => {
  for (const command of ["rm -rf *", "rm -rf ./*", "cd x && rm -r -f * ; ls"]) {
    expect(await sentToBash("bash", { command })).toBe(true);
  }
  for (const command of ["rm -rf dist/*", "rm *.log", "rm -rf dist"]) {
    expect(await sentToBash("bash", { command })).toBe(false);
  }
});

test("the GitHub tool cannot push but may read and open a PR", async () => {
  expect(await sentToBash("github", { op: "pr_push" })).toBe(true);
  expect(await sentToBash("github", { op: "pr_create" })).toBe(false);
  expect(await sentToBash("github", { op: "repo_view" })).toBe(false);
});

test.each([
  "git status",
  "git restore a.ts",
  "git --no-pager log --grep push-rules",
  "bun --cwd app test deploy.test.ts",
  "pnpm --filter deploy-tools test",
  "git checkout main",
  "git checkout -b feat/x",
  "git stash push",
  "git branch -a",
  "git push-notes",
  "wrangler deployments list",
  "gh release view v1",
  "gh run watch 1",
  "bun run dev",
  "bunx vercel",
  "pnpm --filter web test",
  "npm run build",
  "git commit -m 'stop git push and rm -rf ~ by accident'",
  "git branch -d merged",
  "git clean -n",
  "git worktree remove-old-notes.txt",
  "git reset HEAD a.ts",
  "git fetch origin",
  "gh pr create --fill",
  "gh pr checks --watch",
  "vercel deploy",
  "wrangler dev",
  "bun run check",
  "rm -rf node_modules dist",
  "rm -rf /tmp/work",
  "rm notes.txt",
  "rg 'vercel --prod' docs",
  "echo git push",
])("never asks before: %s", (command) => {
  expect(asks(command)).toBe(false);
});
