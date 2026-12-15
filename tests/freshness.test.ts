import { expect, test } from "bun:test";

import type { Gap, Row } from "../scripts/freshness";
import { gap, pinRow, reportBody } from "../scripts/freshness";

const row = (name: string, gapKind: Gap): Row => ({
  name,
  pinned: "1.0.0",
  latest: "2.0.0",
  gap: gapKind,
});

test("the freshness report lists only pins behind, and is empty when none are", () => {
  expect(
    reportBody([row("a", "none"), row("b", "ahead")], "2026-12-08")
  ).toBeUndefined();
  const body = reportBody(
    [row("a", "none"), row("oxlint", "minor"), row("omp", "major")],
    "2026-12-08"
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

test("a failed lookup gives a FAIL row in the report instead of stopping the run or reading as unknown", () => {
  const failed = pinRow("plugin ponytail", "5.3.3", () => {
    throw new Error(
      "gh api repos/x/releases failed (1):\n\nHTTP 404: Not Found\n"
    );
  });
  expect(failed).toEqual({
    name: "plugin ponytail",
    pinned: "5.3.3",
    latest:
      "lookup failed: gh api repos/x/releases failed (1): HTTP 404: Not Found",
    gap: "failed",
  });
  expect(reportBody([failed], "2026-12-08")).toContain(
    "FAIL plugin ponytail: pinned 5.3.3"
  );
  expect(pinRow("omp", "19.4.3", () => "19.4.8").gap).toBe("patch");
});
