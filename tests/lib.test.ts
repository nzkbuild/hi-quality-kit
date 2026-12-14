import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fetchVerified, SETTINGS, sha256 } from "../scripts/lib";

const bytes = new TextEncoder().encode("pinned release bytes");
const key = `${process.platform}-${process.arch}`;
const dir = mkdtempSync(join(tmpdir(), "hqk-lib-"));
const server = { port: 0, stop: (): void => undefined };

beforeAll(() => {
  const real = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(bytes) });
  server.port = real.port ?? 0;
  server.stop = () => void real.stop(true);
});
afterAll(() => {
  server.stop();
  rmSync(dir, { recursive: true, force: true });
});

const binary = (digest: string) => ({
  version: "1.0.0",
  url: `http://127.0.0.1:${server.port}/{asset}`,
  assets: { [key]: { file: "tool.tar.gz", sha256: digest } },
});

test("fetchVerified refuses bytes whose sha256 differs and writes nothing", async () => {
  const dest = join(dir, "bad", "tool");
  const error = await fetchVerified(binary("0".repeat(64)), dest).catch(
    (caught: unknown) => caught,
  );
  expect(String(error)).toContain("checksum mismatch");
  expect(existsSync(dest)).toBe(false);
});

test("SETTINGS caps subagent concurrency at half the cores, at least 1", () => {
  const cap = Number(SETTINGS["task.maxConcurrency"]);
  expect(Number.isInteger(cap)).toBe(true);
  expect(cap).toBeGreaterThanOrEqual(1);
  expect(cap).toBeLessThanOrEqual(Math.max(1, availableParallelism() / 2));
});

test("fetchVerified writes the file when the sha256 matches", async () => {
  const dest = join(dir, "good", "tool");
  await fetchVerified(binary(sha256(bytes)), dest);
  expect(readFileSync(dest)).toEqual(Buffer.from(bytes));
});
