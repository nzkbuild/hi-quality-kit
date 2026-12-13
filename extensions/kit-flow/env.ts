/** Motion and colour switches, read from the environment in one place. */
export type Motion = { animate: boolean; plain: boolean };

/** Width of the terminal, or 120 when stdout is not one. */
export const terminalColumns = (columns: number = process.stdout.columns): number =>
  columns > 0 ? columns : 120;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Static (no spinner, fade or pulse; the clocks repaint once a second) when stdout is not a TTY, or NO_COLOR, CI, NO_MOTION or
 * REDUCED_MOTION is set non-empty, or TERM=dumb, or HQK_FLOW_STATIC=1. `plain` (glyphs carry the state,
 * no colour) follows NO_COLOR alone.
 */
export const motion = (env: Env = process.env, tty: boolean = process.stdout.isTTY): Motion => {
  const set = (name: string): boolean => (env[name] ?? "") !== "";
  const plain = set("NO_COLOR");
  const still = ["CI", "NO_MOTION", "REDUCED_MOTION"].some((name) => set(name));
  return {
    plain,
    animate: tty && !plain && !still && env["TERM"] !== "dumb" && env["HQK_FLOW_STATIC"] !== "1",
  };
};
