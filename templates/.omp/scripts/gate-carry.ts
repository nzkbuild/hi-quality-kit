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

// Files no visitor gets: kit and CI config, gate reports, design drafts, and docs other than the specs the
// gates judge against (PRD flows, TRD budgets, DBD looks). Anything else, data and config included, counts.
const BEHIND_THE_SCENES =
  /^(?:\.omp|\.github|evidence|design)\/|^docs\/(?!(?:PRD|TRD|DBD)\.md$).*\.(?:md|mdx|txt)$|^[^/]+\.md$/u;

/**
 * Whether a `carried` row for `gate` citing `path` counts: there is an earlier release, every file changed
 * since it is a test or behind the scenes, and the cited report is a gate report still in the tree.
 */
export const carryRule =
  (opts: {
    tagged: boolean;
    changed: string[];
    atHead: Set<string>;
    test: (file: string) => boolean;
    gateEvidence: (path: string) => boolean;
  }) =>
  (gate: string, path: string): boolean =>
    opts.tagged &&
    CARRYABLE.has(gate) &&
    opts.gateEvidence(path) &&
    opts.atHead.has(path) &&
    opts.changed.every(
      (file) => opts.test(file) || BEHIND_THE_SCENES.test(file)
    );
