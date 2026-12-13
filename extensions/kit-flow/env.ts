/** Motion and colour switches, read from the environment in one place. */
export type Motion = { animate: boolean; plain: boolean };

/** Static (no timer, spinner, fade or pulse) when NO_COLOR is set, stdout is not a TTY, or HQK_FLOW_STATIC=1. */
export const motion = (): Motion => {
  const plain = (process.env["NO_COLOR"] ?? "") !== "";
  return {
    plain,
    animate: process.stdout.isTTY && !plain && process.env["HQK_FLOW_STATIC"] !== "1",
  };
};
