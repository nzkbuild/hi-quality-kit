// dependency-cruiser 18.9.0. Every rule is an error (warnings fail, LINT.md).
// The kit's folder convention (ARCHITECTURE §4) is enforced below. The project's own module-boundary rules
// (ARCHITECTURE §3) live in .dependency-cruiser.project.mjs, which init never overwrites.
// .omp/scripts/depcruise.ts runs one cruise per workspace with `--ts-config <workspace>/tsconfig.json`.

import projectRules from "./.dependency-cruiser.project.mjs";

/** @type {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Modules must load in a fixed order (ARCHITECTURE rule: no cycles).",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      severity: "error",
      comment: "A file nothing imports is dead code; delete it or wire it in.",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)[.][^/]+[.](?:js|cjs|mjs|ts|cts|mts|json)$",
          "[.]d[.]ts$",
          "(^|/)tsconfig[.]json$",
          "[.]config[.](?:js|cjs|mjs|ts|cts|mts)$",
          "[.]test[.]tsx?$",
        ],
      },
      to: {},
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment: "An import that resolves to nothing breaks at runtime.",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-non-package-json",
      severity: "error",
      comment: "Depend only on packages listed in package.json.",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },
    {
      name: "not-to-dev-dep",
      severity: "error",
      comment:
        "Shipped code must not import devDependencies (build configs and tests may).",
      from: {
        path: "^(src|app|pages|apps|packages)/",
        pathNot: ["[.]test[.]tsx?$", "[.]config[.](?:js|cjs|mjs|ts|cts|mts)$"],
      },
      to: { dependencyTypes: ["npm-dev"], dependencyTypesNot: ["type-only"] },
    },
    {
      name: "not-to-test",
      severity: "error",
      comment: "Shipped code must not import tests.",
      from: { pathNot: "[.]test[.]tsx?$" },
      to: { path: "[.]test[.]tsx?$" },
    },
    {
      name: "module-front-door",
      severity: "error",
      comment:
        "Another module is imported only through its index.ts (ARCHITECTURE rule 2); deep imports couple to internals.",
      from: { path: "(^|/)src/modules/([^/]+)/" },
      to: {
        path: "(^|/)src/modules/[^/]+/",
        pathNot: [
          "(^|/)src/modules/$2/",
          "(^|/)src/modules/[^/]+/index[.]tsx?$",
        ],
      },
    },
    {
      name: "app-through-front-door",
      severity: "error",
      comment:
        "src/app reaches a module only through its index.ts (ARCHITECTURE rule 2).",
      from: { path: "(^|/)src/app/" },
      to: {
        path: "(^|/)src/modules/[^/]+/",
        pathNot: "(^|/)src/modules/[^/]+/index[.]tsx?$",
      },
    },
    {
      name: "shared-is-a-leaf",
      severity: "error",
      comment:
        "src/shared holds code every module may use, so it imports no module and no app code.",
      from: { path: "(^|/)src/shared/" },
      to: { path: "(^|/)src/(modules|app)/" },
    },
    {
      name: "modules-not-to-app",
      severity: "error",
      comment:
        "src/app composes modules (routes, entry points); modules never import it.",
      from: { path: "(^|/)src/modules/" },
      to: { path: "(^|/)src/app/" },
    },
    ...projectRules,
  ],
  options: {
    doNotFollow: { path: ["node_modules"] },
    // Build output and generated route trees are not source.
    exclude: {
      path: [
        "(^|/)(dist|build|coverage|[.]output|[.]tanstack|[.]turbo)/",
        "[.]gen[.]tsx?$",
      ],
    },
    // swc parses TypeScript 7 sources; dependency-cruiser cannot use the TypeScript 7.0 API.
    parser: "swc",
    tsPreCompilationDeps: true,
    // Default tsconfig; .omp/scripts/depcruise.ts passes each workspace's own (its `paths`, e.g. `@/*`).
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      extensions: [
        ".ts",
        ".tsx",
        ".mts",
        ".cts",
        ".js",
        ".jsx",
        ".mjs",
        ".cjs",
        ".d.ts",
      ],
      mainFields: ["module", "main", "types", "typings"],
    },
    skipAnalysisNotInRules: true,
  },
};

export default config;
