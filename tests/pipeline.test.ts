import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_ROOT } from "../scripts/lib";
import { pipeline, pipelineDiagram } from "../scripts/pipeline";

test.each(pipeline().steps)(
  "step $id is blocked by a machine gate a named test proves",
  async ({ gate, proof }) => {
    const [file = "", name = ""] = gate.split("#");
    const module: Record<string, unknown> = await import(join(KIT_ROOT, file));
    expect(typeof module[name]).toBe("function");
    const [testFile = "", title = ""] = proof.split(": ");
    const source = readFileSync(join(KIT_ROOT, testFile), "utf8");
    expect(source).toContain(name);
    expect(source).toContain(JSON.stringify(title));
  },
);

test("the README shows the diagram generated from pipeline.json", () => {
  expect(readFileSync(join(KIT_ROOT, "README.md"), "utf8")).toContain(pipelineDiagram());
});
