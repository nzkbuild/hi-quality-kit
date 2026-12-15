// Owner-only settings: a budget's models and the session cost warning. Kit install never writes them; `install --budget --apply` (kit-setup) does.
import type { KIT_ROLES } from "./lib";
import { modelRoles } from "./lib";

// Shared CLI flag reader for install and doctor.
export const argValue = (flag: string): string | undefined => {
  const at = process.argv.indexOf(flag);
  if (at === -1) {
    return undefined;
  }
  const value = process.argv[at + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} needs a value`);
  }
  return value;
};

export const numberArg = (flag: string, fallback: number): number => {
  const raw = argValue(flag);
  if (raw === undefined) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${flag} must be a positive number`);
  }
  return value;
};

/** Session cost notice before the first owner choice (P0a's measured P90). Notice only: OMP's cost gate warns once and never stops a session (src/session/cost-gate.ts). */
export const DEFAULT_WARN_COST = 8;

/** Owner-chosen models per budget (`kit-setup` asks for it). Only the roles listed change. */
export const BUDGETS = {
  small: {
    default: "anthropic/claude-sonnet-5-5:high",
    task: "anthropic/claude-sonnet-5-5:low",
    slow: "anthropic/claude-sonnet-5-5:high",
    smol: "anthropic/claude-haiku-5-5:low",
  },
  medium: {
    default: "anthropic/claude-opus-5-5:high",
    task: "anthropic/claude-sonnet-5-5:medium",
    slow: "anthropic/claude-opus-5-5:high",
    smol: "anthropic/claude-haiku-5-5:low",
    commit: "anthropic/claude-haiku-5-5:low",
    vision: "anthropic/claude-sonnet-5-5:low",
    plan: "anthropic/claude-opus-5-5:high",
  },
  large: {
    default: "anthropic/claude-opus-5-5:xhigh",
    task: "anthropic/claude-opus-5-5:xhigh",
    slow: "anthropic/claude-opus-5-5:high",
    smol: "anthropic/claude-opus-5-5:high",
  },
} satisfies Record<string, Partial<Record<(typeof KIT_ROLES)[number], string>>>;

export type Budget = keyof typeof BUDGETS;

export const isBudget = (name: string): name is Budget =>
  Object.hasOwn(BUDGETS, name);

export type Change = {
  key: string;
  from: string;
  to: string;
};

/** Each `modelRoles` entry as its own key, so a diff names the role that changes. */
const flatValues = (values: Map<string, string>): Map<string, string> => {
  const flat = new Map<string, string>();
  for (const [key, value] of values) {
    if (key === "modelRoles") {
      for (const [role, model] of Object.entries(modelRoles(value))) {
        flat.set(`modelRoles.${role}`, model);
      }
    } else {
      flat.set(key, value);
    }
  }
  return flat;
};

/** Keys whose value in `wanted` differs from `current`; the diff `install` prints before it writes. */
export const changesFor = (
  wanted: Record<string, string>,
  current: Map<string, string>
): Change[] => {
  const now = flatValues(current);
  const want = flatValues(new Map(Object.entries(wanted)));
  return [...want]
    .filter(([key, to]) => now.get(key) !== to)
    .map(([key, to]) => ({ key, from: now.get(key) ?? "(not set)", to }));
};

/** The owner-only values for a budget: roles merged over the current ones, then the warn cost. */
export const ownerValues = (
  budget: Budget,
  warnCost: number,
  current: Map<string, string>
): Record<string, string> => ({
  modelRoles: JSON.stringify({
    ...modelRoles(current.get("modelRoles") ?? "{}"),
    ...BUDGETS[budget],
  }),
  "session.warnCost": String(warnCost),
});

export type ProbeRow = {
  role: string;
  model: string;
  ok: boolean;
  ms: number;
  detail: string;
};

/** One call per configured role, in parallel; `call` returns an error text or undefined on success. */
export const probeRoles = async (
  roles: Record<string, string>,
  call: (model: string) => Promise<string | undefined>
): Promise<ProbeRow[]> =>
  Promise.all(
    Object.entries(roles).map(async ([role, model]) => {
      const start = performance.now();
      const error = await call(model);
      return {
        role,
        model,
        ok: error === undefined,
        ms: Math.round(performance.now() - start),
        detail: error ?? "ok",
      };
    })
  );

/** Real probe: a one-word `omp -p` call on the cheapest thinking level. Costs money; doctor runs it only on `--probe`. */
export const ompProbe = async (model: string): Promise<string | undefined> => {
  const proc = Bun.spawn(
    [
      "omp",
      "-p",
      "--model",
      model,
      "--thinking",
      "off",
      "Reply with the word ok.",
    ],
    { stdout: "pipe", stderr: "pipe" }
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return code === 0
    ? undefined
    : (err || out).trim().slice(0, 200) || `exit ${code}`;
};
