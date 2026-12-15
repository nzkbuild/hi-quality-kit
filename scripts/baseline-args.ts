import { homedir } from "node:os";
import nodePath from "node:path";

export const parseArgs = (
  argv: string[]
): {
  days: number;
  json: boolean;
  root: string;
} => {
  const out = {
    days: 14,
    json: false,
    root: nodePath.join(homedir(), ".omp", "agent", "sessions"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = (): string => {
      i += 1;
      const v = argv[i];
      if (v === undefined) {
        throw new Error(`${flag} needs a value`);
      }
      return v;
    };
    if (flag === "--days") {
      out.days = Number(value());
    } else if (flag === "--json") {
      out.json = true;
    } else if (flag === "--root") {
      out.root = value();
    } else {
      throw new Error(`unknown flag ${String(flag)}`);
    }
  }
  if (!Number.isFinite(out.days) || out.days <= 0) {
    throw new Error("--days must be a positive number");
  }
  return out;
};
