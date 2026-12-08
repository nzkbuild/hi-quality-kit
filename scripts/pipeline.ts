// The method's steps from pipeline.json as the README's mermaid diagram. Usage: bun scripts/pipeline.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { KIT_ROOT } from "./lib";

export const Pipeline = z.object({
  steps: z.array(
    z.object({
      id: z.string().regex(/^[a-z]+$/u),
      step: z.string(),
      lead: z.string(),
      gate: z.string().regex(/^[\w./-]+\.ts#\w+$/u),
      proof: z.string().regex(/^tests\/[\w.-]+\.test\.ts: .+$/u),
      evidence: z.string(),
    }),
  ),
});

export const pipeline = (): z.infer<typeof Pipeline> =>
  Pipeline.parse(JSON.parse(readFileSync(join(KIT_ROOT, "pipeline.json"), "utf8")));

export const pipelineDiagram = (): string => {
  const { steps } = pipeline();
  const nodes = steps.map(
    ({ id, step, lead, gate }, index) =>
      `  ${id}["${index + 1}. ${step}<br/>${lead}<br/>gate: ${gate.split("#")[1] ?? ""}"]`,
  );
  const edges = steps.slice(1).map((next, index) => `  ${steps[index]?.id ?? ""} --> ${next.id}`);
  return ["```mermaid", "flowchart TD", ...nodes, ...edges, "```"].join("\n");
};

if (import.meta.main) {
  console.log(pipelineDiagram());
}
