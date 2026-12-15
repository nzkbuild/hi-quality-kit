import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import {
  buildMirrorSkills,
  customDirsOf,
  ensureMirror,
  mirrorDir,
  mirrorHead,
  mirrorDetail,
  mirrorSkills,
  pinnedSkillNames,
  withMirror,
} from "../scripts/pstack-mirror";

const identity = [
  "-c",
  "user.name=t",
  "-c",
  "user.email=t@example.com",
  "-c",
  "commit.gpgsign=false",
];

const git = (args: string[], cwd?: string): string => {
  const proc = Bun.spawnSync(
    ["git", ...identity, ...args],
    cwd === undefined ? {} : { cwd }
  );
  if (proc.exitCode !== 0) {
    throw new Error(proc.stderr.toString());
  }
  return proc.stdout.toString().trim();
};

// A local bare repo with two commits: the first skill alone, then a second one. No network.
const fixture = (): { remote: string; first: string; second: string } => {
  const work = mkdtempSync(nodePath.join(tmpdir(), "mirror-work-"));
  git(["init", "-q", work]);
  const skill = (name: string): void => {
    mkdirSync(nodePath.join(work, "skills", name), { recursive: true });
    writeFileSync(
      nodePath.join(work, "skills", name, "SKILL.md"),
      `---\nname: ${name}\n---\n`
    );
  };
  skill("alpha");
  git(["add", "-A"], work);
  git(["commit", "-q", "-m", "one"], work);
  const first = git(["rev-parse", "HEAD"], work);
  skill("beta");
  git(["add", "-A"], work);
  git(["commit", "-q", "-m", "two"], work);
  const second = git(["rev-parse", "HEAD"], work);
  const remote = nodePath.join(
    mkdtempSync(nodePath.join(tmpdir(), "mirror-remote-")),
    "pstack.git"
  );
  git(["clone", "-q", "--bare", work, remote]);
  return { remote, first, second };
};

test("clones the pinned commit and keeps the checkout on a re-run without the remote", () => {
  const { remote, first } = fixture();
  const root = mkdtempSync(nodePath.join(tmpdir(), "mirror-root-"));
  const dir = ensureMirror(
    root,
    "pstack",
    { repo: "x/pstack", sha: first },
    remote
  );
  expect(mirrorHead(dir)).toBe(first);
  expect(existsSync(nodePath.join(dir, "skills", "alpha", "SKILL.md"))).toBe(
    true
  );
  expect(existsSync(nodePath.join(dir, "skills", "beta"))).toBe(false);

  // Moving the remote away proves the second run makes no network call.
  renameSync(remote, `${remote}.gone`);
  expect(
    ensureMirror(root, "pstack", { repo: "x/pstack", sha: first }, remote)
  ).toBe(dir);
});

test("a new pin gets its own folder and the old folder stays on disk", () => {
  const { remote, first, second } = fixture();
  const root = mkdtempSync(nodePath.join(tmpdir(), "mirror-root-"));
  const oldDir = ensureMirror(
    root,
    "pstack",
    { repo: "x/pstack", sha: first },
    remote
  );
  const newDir = ensureMirror(
    root,
    "pstack",
    { repo: "x/pstack", sha: second },
    remote
  );
  expect(newDir).not.toBe(oldDir);
  expect(mirrorHead(newDir)).toBe(second);
  expect(mirrorHead(oldDir)).toBe(first);
});

test("a folder at the wrong commit is renamed aside, not deleted", () => {
  const { remote, first, second } = fixture();
  const root = mkdtempSync(nodePath.join(tmpdir(), "mirror-root-"));
  const dir = mirrorDir(root, "pstack", second);
  git(["clone", "-q", remote, dir]);
  git(["checkout", "-q", first], dir);
  const dir2 = ensureMirror(
    root,
    "pstack",
    { repo: "x/pstack", sha: second },
    remote
  );
  expect(mirrorHead(dir2)).toBe(second);
  const aside = Bun.spawnSync(["ls", root]).stdout.toString();
  expect(aside).toContain(".replaced-");
});

test("withMirror keeps the owner's entries and swaps out an older pin of the mirror", () => {
  const root = "/home/u/.omp/agent/kit";
  const owner = "/home/u/my-skills";
  const older = mirrorSkills(root, "pstack", "1111111aaaa");
  const current = JSON.stringify([owner, older]);
  const next = customDirsOf(withMirror(current, root, "pstack", "2222222bbbb"));
  expect(next).toEqual([owner, mirrorSkills(root, "pstack", "2222222bbbb")]);
});

test("a skill in a pinned mirror counts as pinned, so a loose copy of it is a duplicate", () => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "hqk-mirror-names-"));
  const sha = "58ed5ba6de650f1388de151375a9ba0b98ffba94";
  const skill = nodePath.join(mirrorSkills(root, "pstack", sha), "verify-x");
  mkdirSync(skill, { recursive: true });
  writeFileSync(
    nodePath.join(skill, "SKILL.md"),
    "---\nname: verify-x\ndescription: d\n---\n"
  );
  expect(pinnedSkillNames(root).has("verify-x")).toBe(true);
});

test("the mirror copy leaves out the kit-owned tdd and teach, keeps other skills", () => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "hqk-mirror-build-"));
  const sha = "58ed5ba6de650f1388de151375a9ba0b98ffba94";
  for (const name of ["tdd", "teach", "verify-x"]) {
    const dir = nodePath.join(mirrorDir(root, "pstack", sha), "skills", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      nodePath.join(dir, "SKILL.md"),
      `---\nname: ${name}\ndescription: d\n---\n`
    );
  }
  const built = buildMirrorSkills(root, "pstack", sha);
  expect(existsSync(nodePath.join(built, "verify-x", "SKILL.md"))).toBe(true);
  expect(existsSync(nodePath.join(built, "tdd"))).toBe(false);
  expect(existsSync(nodePath.join(built, "teach"))).toBe(false);
});

test("the mirror check names the missing built folder, and says what passes", () => {
  const base = {
    path: "/m/p",
    head: "abc",
    sha: "abc",
    skills: "/m/p-skills",
    listed: true,
  };
  expect(mirrorDetail({ ...base, built: false })).toBe("/m/p-skills missing");
  expect(mirrorDetail({ ...base, built: true })).toBe("/m/p at abc, listed");
  expect(mirrorDetail({ ...base, built: true, listed: false })).toBe(
    "skills.customDirectories does not list /m/p-skills"
  );
});

test("a built mirror copy is not rebuilt, so a later source change does not leak in", () => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "hqk-mirror-skip-"));
  const sha = "58ed5ba6de650f1388de151375a9ba0b98ffba94";
  const src = nodePath.join(mirrorDir(root, "pstack", sha), "skills");
  mkdirSync(nodePath.join(src, "verify-x"), { recursive: true });
  writeFileSync(
    nodePath.join(src, "verify-x", "SKILL.md"),
    "---\nname: verify-x\ndescription: d\n---\n"
  );
  buildMirrorSkills(root, "pstack", sha);
  mkdirSync(nodePath.join(src, "late"), { recursive: true });
  writeFileSync(
    nodePath.join(src, "late", "SKILL.md"),
    "---\nname: late\ndescription: d\n---\n"
  );
  const built = buildMirrorSkills(root, "pstack", sha);
  expect(existsSync(nodePath.join(built, "late"))).toBe(false);
});

test("a failed clone leaves no staging folder behind", () => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "hqk-mirror-fail-"));
  const sha = "58ed5ba6de650f1388de151375a9ba0b98ffba94";
  expect(() =>
    ensureMirror(
      root,
      "pstack",
      { repo: "x", sha },
      nodePath.join(root, "no-such-repo")
    )
  ).toThrow();
  expect(
    readdirSync(root).filter((entry) => entry.includes("pstack-clone-"))
  ).toEqual([]);
});

test("withMirror removes only kit-built folders, not owner entries that share the prefix", () => {
  const root = "/home/u/.omp/agent/kit";
  const kept = [
    "/home/u/.omp/agent/kit/pstack-myfork",
    "/elsewhere/pstack-1111111-skills",
  ];
  const older = mirrorSkills(root, "pstack", "1111111aaaa");
  const next = customDirsOf(
    withMirror(JSON.stringify([...kept, older]), root, "pstack", "2222222bbbb")
  );
  expect(next).toEqual([...kept, mirrorSkills(root, "pstack", "2222222bbbb")]);
});
