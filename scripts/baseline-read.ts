// Finds and loads OMP session transcripts for scripts/baseline.ts.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import nodePath from "node:path";

export type Rec = Record<string, unknown>;
/** One transcript file, loaded in full. */
export type Trace = {
  file: string;
  subagent: boolean;
  records: Rec[];
  badLines: number;
};
/** A top-level session and its subagent transcripts. Paths only; `loadTraces` reads them. */
export type Session = {
  id: string;
  project: string;
  main: string;
  subagents: string[];
};

const isRec = (v: unknown): v is Rec =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const asRec = (v: unknown): Rec => (isRec(v) ? v : {});
export const text = (v: unknown): string => (typeof v === "string" ? v : "");

const jsonlFiles = (dir: string): string[] => {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = nodePath.join(dir, e.name);
    if (e.isDirectory()) {
      return jsonlFiles(p);
    }
    return e.name.endsWith(".jsonl") ? [p] : [];
  });
};

/** Lists sessions under every project directory of `root`. Reads no transcript. */
export const readSessions = (root: string): Session[] => {
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root)
    .toSorted()
    .flatMap((project) => {
      const dir = nodePath.join(root, project);
      if (!statSync(dir).isDirectory()) {
        return [];
      }
      return readdirSync(dir)
        .filter((name) => name.endsWith(".jsonl"))
        .toSorted()
        .map((name) => {
          const id = name.slice(0, -".jsonl".length);
          const sub = nodePath.join(dir, id);
          const subagents =
            existsSync(sub) && statSync(sub).isDirectory()
              ? jsonlFiles(sub)
              : [];
          return { id, project, main: nodePath.join(dir, name), subagents };
        });
    });
};

const readTrace = (file: string, subagent: boolean): Trace => {
  const records: Rec[] = [];
  let badLines = 0;
  for (const line of readFileSync(file, "utf-8").split("\n")) {
    if (line.trim() === "") {
      continue;
    }
    try {
      records.push(asRec(JSON.parse(line)));
    } catch {
      badLines += 1;
    }
  }
  return { file, subagent, records, badLines };
};

/** Keeps records whose id no earlier session already counted: a continued session replays its parent's history. */
export const freshRecords = (records: Rec[], seen: Set<string>): Rec[] => {
  const fresh: Rec[] = [];
  for (const rec of records) {
    const id = typeof rec["id"] === "string" ? rec["id"] : "";
    if (id === "") {
      fresh.push(rec);
    } else if (!seen.has(id)) {
      seen.add(id);
      fresh.push(rec);
    }
  }
  return fresh;
};

export const loadTraces = (s: Session): Trace[] => {
  return [
    readTrace(s.main, false),
    ...s.subagents.map((f) => readTrace(f, true)),
  ];
};
