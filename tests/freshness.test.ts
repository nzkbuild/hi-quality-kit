import { expect, test } from "bun:test";
import type { Gap, Row } from "../scripts/freshness";
import { gap, lookedUp, reportBody } from "../scripts/freshness";

const row = (name: string, gapKind: Gap): Row => ({
  name,
  pinned: "1.0.0",
  latest: "2.0.0",
  gap: gapKind,
});

test("the freshness report lists only pins behind, and is empty when none are", () => {
  expect(reportBody([row("a", "none"), row("b", "ahead")], "2026-12-08")).toBeUndefined();
  const body = reportBody(
    [row("a", "none"), row("oxlint", "minor"), row("omp", "major")],
    "2026-12-08",
  );
  expect(body).toContain("note oxlint: pinned 1.0.0, latest 2.0.0 (minor)");
  expect(body).toContain("OLD  omp: pinned 1.0.0, latest 2.0.0 (major)");
  expect(body).not.toContain(" a: ");
});

test.each<[string, string, Gap]>([
  ["1.2.3", "1.2.3", "none"],
  ["1.2.3", "1.2.4", "patch"],
  ["1.2.3", "1.3.0", "minor"],
  ["1.2.3", "2.0.0", "major"],
  ["v5.3.3", "5.3.3", "none"],
  ["2.0.0", "1.9.9", "ahead"],
  ["main.c1c8a8c", "main.c1c8a8c", "none"],
  ["4.13.2", "engine-v0.1.38", "unknown"],
])("%s vs %s -> %s", (pinned, latest, want) => {
  expect(gap(pinned, latest)).toBe(want);
});

test("a failed lookup stops the run and names the pin, instead of reading as an unknown gap", () => {
  expect(() =>
    lookedUp("plugin ponytail", { code: 1, stdout: "", stderr: "HTTP 404: Not Found\n" }),
  ).toThrow("plugin ponytail: lookup failed (exit 1): HTTP 404: Not Found");
  expect(lookedUp("omp", { code: 0, stdout: "19.4.8\n", stderr: "" })).toBe("19.4.8");
});
