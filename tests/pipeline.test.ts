import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { pipeline, pipelineDiagram } from "../scripts/pipeline";

const testSources = readdirSync(join(KIT_ROOT, "tests"))
  .filter((file) => file.endsWith(".test.ts") && file !== "pipeline.test.ts")
  .map((file) => readFileSync(join(KIT_ROOT, "tests", file), "utf8"));

test.each(pipeline().steps)(
  "step $id is held by a machine gate a test exercises",
  async ({ gate }) => {
    const [file = "", name = ""] = gate.split("#");
    const module: Record<string, unknown> = await import(join(KIT_ROOT, file));
    expect(typeof module[name]).toBe("function");
    expect(testSources.some((source) => source.includes(name))).toBe(true);
  },
);

test("the README shows the diagram generated from pipeline.json", () => {
  expect(readFileSync(join(KIT_ROOT, "README.md"), "utf8")).toContain(pipelineDiagram());
});
