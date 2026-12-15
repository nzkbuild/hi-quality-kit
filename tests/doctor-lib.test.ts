import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { mustRunAsync, runAsync, stdoutOrThrow } from "../scripts/doctor-lib";

test("stdoutOrThrow returns stdout on success and the error template on failure", () => {
  expect(stdoutOrThrow(["x"], { code: 0, stdout: "ok", stderr: "" })).toBe(
    "ok"
  );
  expect(() =>
    stdoutOrThrow(["x", "y"], { code: 4, stdout: "o", stderr: "e" })
  ).toThrow("x y failed (4):\no\ne");
});

test("runs at most one process per core at once", async () => {
  const dir = mkdtempSync(nodePath.join(tmpdir(), "pool-"));
  const log = nodePath.join(dir, "log");
  try {
    const jobs = Array.from({ length: navigator.hardwareConcurrency * 3 }, () =>
      runAsync(["sh", "-c", `echo + >> ${log}; sleep 0.1; echo - >> ${log}`])
    );
    await Promise.all(jobs);
    let live = 0;
    let peak = 0;
    for (const sign of readFileSync(log, "utf-8").trim().split("\n")) {
      live += sign === "+" ? 1 : -1;
      peak = Math.max(peak, live);
    }
    expect(peak).toBeLessThanOrEqual(navigator.hardwareConcurrency);
    expect(live).toBe(0);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a missing binary rejects and later calls still run", async () => {
  const bad = Array.from({ length: navigator.hardwareConcurrency + 1 }, () =>
    runAsync(["definitely-not-a-binary-xyz"])
  );
  const settled = await Promise.allSettled(bad);
  expect(settled.map((r) => r.status)).toEqual(bad.map(() => "rejected"));
  const ok = await runAsync(["echo", "ok"]);
  expect(ok.stdout).toBe("ok\n");
});

test("each result matches its own command", async () => {
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      runAsync(["sh", "-c", `echo ${i}; exit ${i % 3}`])
    )
  );
  for (const [i, r] of results.entries()) {
    expect(r.stdout).toBe(`${i}\n`);
    expect(r.code).toBe(i % 3);
  }
});

test("mustRunAsync throws exit code and stderr", async () => {
  const [outcome] = await Promise.allSettled([
    mustRunAsync(["sh", "-c", "echo bad >&2; exit 1"]),
  ]);
  expect(outcome?.status).toBe("rejected");
  expect(outcome?.status === "rejected" ? String(outcome.reason) : "").toBe(
    "Error: sh -c echo bad >&2; exit 1 failed (1):\n\nbad\n"
  );
});
