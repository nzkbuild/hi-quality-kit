import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const TEMPLATES = ["templates/.omp", "templates/commitlint.config.ts"];

const steps = [
  {
    name: "oxlint kit",
    cmd: [
      "oxlint",
      "-c",
      ".oxlintrc.json",
      "--type-aware",
      "scripts",
      "tests",
      "extensions",
      ...TEMPLATES,
    ],
  },
  {
    name: "oxlint templates",
    cmd: [
      "oxlint",
      "-c",
      "templates/.oxlintrc.json",
      "--type-aware",
      "--type-check",
      ...TEMPLATES,
      "templates/.dependency-cruiser.mjs",
    ],
  },
  { name: "oxfmt", cmd: ["oxfmt", "--check", "scripts", "tests", "extensions", ...TEMPLATES] },
  { name: "tsc", cmd: ["tsc", "-p", "tsconfig.json"] },
  {
    name: "jscpd",
    cmd: ["jscpd", "scripts", "extensions", "templates/.omp", "--fail-on-empty"],
  },
];

const runStep = async ({ name, cmd }: (typeof steps)[number]) => {
  const started = performance.now();
  const proc = Bun.spawn(cmd, { cwd: ROOT, stdout: "pipe", stderr: "pipe", env: process.env });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  return {
    name,
    code,
    output: `${stdout}${stderr}`.trimEnd(),
    seconds: (performance.now() - started) / 1000,
  };
};

const results = await Promise.all(steps.map(async (step) => runStep(step)));
const failed = results.filter(({ code }) => code !== 0);
for (const { name, code, output, seconds } of results) {
  console.log(`${code === 0 ? "ok" : "FAIL"} ${seconds.toFixed(1)}s ${name}`);
  if (code !== 0) {
    console.log(output);
  }
}
if (failed.length > 0) {
  console.error(`check: ${failed.map(({ name }) => name).join(", ")} failed`);
  process.exitCode = 1;
}
