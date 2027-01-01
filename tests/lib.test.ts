import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { fetchVerified, kitSettings, sha256 } from "../scripts/lib";

const bytes = new TextEncoder().encode("pinned release bytes");
const key = `${process.platform}-${process.arch}`;
const dir = mkdtempSync(nodePath.join(tmpdir(), "hqk-lib-"));
const server = { port: 0, stop: (): Promise<void> => Promise.resolve() };

beforeAll(() => {
  const real = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(bytes),
  });
  server.port = real.port ?? 0;
  server.stop = () => real.stop(true);
});
afterAll(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

const binary = (digest: string) => ({
  version: "1.0.0",
  url: `http://127.0.0.1:${server.port}/{asset}`,
  assets: { [key]: { file: "tool.tar.gz", sha256: digest } },
});

test("fetchVerified refuses bytes whose sha256 differs and writes nothing", async () => {
  const dest = nodePath.join(dir, "bad", "tool");
  const error = await fetchVerified(binary("0".repeat(64)), dest).catch(
    (error_: unknown) => error_
  );
  expect(String(error)).toContain("checksum mismatch");
  expect(existsSync(dest)).toBe(false);
});

test("kit settings run half the cores' subagents, at least one", () => {
  expect(kitSettings(8)["task.maxConcurrency"]).toBe("4");
  expect(kitSettings(3)["task.maxConcurrency"]).toBe("2");
  expect(kitSettings(1)["task.maxConcurrency"]).toBe("1");
});

test("fetchVerified writes the file when the sha256 matches", async () => {
  const dest = nodePath.join(dir, "good", "tool");
  await fetchVerified(binary(sha256(bytes)), dest);
  expect(readFileSync(dest)).toEqual(Buffer.from(bytes));
});
