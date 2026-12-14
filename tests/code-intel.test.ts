import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { KIT_ROOT } from "../scripts/lib";
import { CODEGRAPH_MCP, indexStates, mergeMcpServers, toolVersion } from "../scripts/code-intel";
import { formatCheck } from "../scripts/doctor-lib";
import { buildIndexes } from "../scripts/project-setup";
import { gitRepo, tree } from "./helpers";

const template = (name: string): string => readFileSync(join(KIT_ROOT, "templates", name), "utf8");

test("the project .gitignore template ignores both graph stores", () => {
  const lines = template(".gitignore").split("\n");
  expect(lines).toContain(".codegraph/");
  expect(lines).toContain("graphify-out/");
});

const stub = (body: string): string => {
  const dir = tree();
  writeFileSync(join(dir, "graphify"), `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, "graphify"), 0o755);
  return dir;
};

describe("lefthook graphify jobs never block or fail a git command", () => {
  const hooks = z
    .record(z.string(), z.looseObject({ jobs: z.array(z.looseObject({ run: z.string() })) }))
    .parse(Bun.YAML.parse(template("lefthook.yml")));
  // `wait` joins the background job so a test can read its effect; timing tests skip it.
  const runHook = (
    hook: string,
    path: string,
    waitForJob = false,
  ): { code: number; ms: number } => {
    const job = hooks[hook]?.jobs[0]?.run ?? "exit 99";
    const start = performance.now();
    const proc = Bun.spawnSync(["sh", "-c", waitForJob ? `${job}\nwait` : job], {
      env: { PATH: path, HOME: "/nonexistent" },
      cwd: tree(),
    });
    return { code: proc.exitCode, ms: performance.now() - start };
  };

  test.each(["post-commit", "post-checkout", "post-merge"])(
    "%s exits 0 at once with graphify missing, failing or hanging",
    (hook) => {
      const system = "/usr/bin:/bin";
      const missing = runHook(hook, system);
      const failing = runHook(hook, `${stub("exit 7")}:${system}`);
      const hanging = runHook(hook, `${stub("sleep 2")}:${system}`);
      for (const result of [missing, failing, hanging]) {
        expect(result.code).toBe(0);
        expect(result.ms).toBeLessThan(1500);
      }
    },
  );

  test("graphify runs as `update .` with no LLM backend", () => {
    const out = join(tree(), "seen");
    const dir = stub(`echo "$GRAPHIFY_BACKEND $*" > ${out}`);
    expect(runHook("post-commit", `${dir}:/usr/bin:/bin`, true).code).toBe(0);
    expect(readFileSync(out, "utf8").trim()).toBe("none update .");
  });
});

describe("the codegraph entry written into mcp.json", () => {
  test("registers the stdio server with telemetry off and no tool override", () => {
    expect(CODEGRAPH_MCP).toMatchObject({
      type: "stdio",
      command: "codegraph",
      args: ["serve", "--mcp"],
      env: { CODEGRAPH_TELEMETRY: "0" },
    });
    expect(JSON.stringify(CODEGRAPH_MCP)).not.toContain("CODEGRAPH_MCP_TOOLS");
  });

  test("an owner's enabled:false survives a re-run, an owner's enabled:true is not copied", () => {
    const wanted = { codegraph: CODEGRAPH_MCP, other: { url: "u" } };
    const merged = mergeMcpServers(
      { codegraph: { enabled: false, command: "mine" }, other: { enabled: true }, keep: { a: 1 } },
      wanted,
    );
    expect(merged["codegraph"]).toEqual({ ...CODEGRAPH_MCP, enabled: false });
    expect(merged["other"]).toEqual({ url: "u" });
    expect(merged["keep"]).toEqual({ a: 1 });
    expect(mergeMcpServers(undefined, wanted)["codegraph"]).toEqual(CODEGRAPH_MCP);
  });
});

describe("toolVersion", () => {
  test("finds a tool in ~/.local/bin although PATH does not list it", () => {
    const home = tree();
    const bin = join(home, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "codegraph"), "#!/bin/sh\necho codegraph 1.2.3\n", { mode: 0o755 });
    const before = Bun.env["HOME"];
    Bun.env["HOME"] = home;
    try {
      expect(toolVersion("codegraph")).toBe("1.2.3");
    } finally {
      Bun.env["HOME"] = before;
    }
  });
});

describe("indexStates against the last commit", () => {
  const stores = { ".codegraph/codegraph.db": "x", "graphify-out/graph.json": "{}" };

  test("no store is missing", () => {
    const root = gitRepo({ "a.ts": "export {};\n" });
    expect(indexStates(root)).toEqual({ codegraph: "missing", graphify: "missing" });
  });

  test("a store written after the commit is fresh, one from before it is stale", () => {
    const root = gitRepo({ "a.ts": "export {};\n" });
    for (const [path, body] of Object.entries(stores)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), body);
    }
    expect(indexStates(root)).toEqual({ codegraph: "fresh", graphify: "fresh" });
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(join(root, "graphify-out", "graph.json"), old, old);
    expect(indexStates(root)).toEqual({ codegraph: "fresh", graphify: "stale" });
  });

  test("a subdirectory of an indexed repo resolves to the repo root", () => {
    const root = gitRepo({ "sub/a.ts": "export {};\n" });
    for (const [path, body] of Object.entries(stores)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), body);
    }
    expect(indexStates(join(root, "sub"))).toEqual({ codegraph: "fresh", graphify: "fresh" });
  });

  test("a directory with no last commit reports nothing", () => {
    expect(indexStates(tree({ "a.ts": "x" }))).toBeUndefined();
  });
});

describe("buildIndexes (project setup after the template walk)", () => {
  test("missing tools are skipped with the installer as fix, never an error", () => {
    const lines = buildIndexes(tree(), { PATH: "/usr/bin:/bin" });
    expect(lines[0]).toMatch(/^skip codegraph index .*; fix: bun .*install\.ts$/u);
    expect(lines[1]).toMatch(/^skip graphify index .*; fix: bun /u);
  });

  test("a failing tool is reported with a re-run command and the rest still runs", () => {
    const dir = stub("echo boom >&2; exit 3");
    const lines = buildIndexes(tree(), { PATH: `${dir}:/usr/bin:/bin` });
    expect(lines[1]).toMatch(
      /^FAILED graphify index: boom; fix: cd .* && GRAPHIFY_BACKEND=none graphify update \.$/u,
    );
  });
});

describe("doctor lines end with the command that fixes them", () => {
  test("a passing check has no fix", () => {
    expect(formatCheck({ name: "bun", ok: true, detail: "1.4.5" })).toBe("ok   bun: 1.4.5");
  });

  test("failing and warning lines end with `fix: <command>`, defaulting to the installer", () => {
    expect(
      formatCheck({
        name: "graphify",
        ok: false,
        detail: "missing",
        fix: "bun scripts/install.ts",
      }),
    ).toBe("FAIL graphify: missing; fix: bun scripts/install.ts");
    expect(formatCheck({ name: "x", ok: false, detail: "off" })).toMatch(/; fix: \S.*$/u);
    expect(
      formatCheck({ name: "idx", ok: false, warn: true, detail: "stale", fix: "codegraph sync" }),
    ).toBe("warn idx: stale; fix: codegraph sync");
  });
});
