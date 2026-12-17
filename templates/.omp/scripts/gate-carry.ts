// Which phase gates a release may record as `carried`: the browser and content gates, when the release
// ships nothing a visitor gets. The docs audit and the phase exit always run: they judge the release
// itself, not the screens.
const CARRYABLE = new Set([
  "persona usability",
  "accessibility",
  "performance",
  "copy",
  "visual judge",
  "honesty and trust",
]);

// Static assets, content and the dependencies that build them; shipped code is the caller's predicate.
const VISITOR_FACING =
  /(?:^|\/)(?:public|static|assets|content)\/|^(?:package\.json|bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/u;

/**
 * Whether a `carried` row for `gate` citing `path` counts: there is an earlier release, nothing a visitor
 * gets changed since it, and the cited report is a gate report still in the tree at the release head.
 */
export const carryRule =
  (opts: {
    tagged: boolean;
    changed: string[];
    atHead: Set<string>;
    shipped: (file: string) => boolean;
    gateEvidence: (path: string) => boolean;
  }) =>
  (gate: string, path: string): boolean =>
    opts.tagged &&
    CARRYABLE.has(gate) &&
    opts.gateEvidence(path) &&
    opts.atHead.has(path) &&
    !opts.changed.some(
      (file) => opts.shipped(file) || VISITOR_FACING.test(file)
    );
