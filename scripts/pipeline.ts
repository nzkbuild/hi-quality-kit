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
