// Headless browser setup for a VPS: the kit runs `chrome-devtools` (measurement) against the machine's own Chromium.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

import { readJsonFile, writeJson } from "./lib";

/** The owner runs this once when no Chromium is found; the kit never installs system packages itself. */
export const CHROMIUM_ADVICE = "bunx playwright install --with-deps chromium";

const NAMES = [
  "chromium",
  "chromium-browser",
  "google-chrome-stable",
  "google-chrome",
];

/** The Chromium or Chrome on this machine: CHROME_PATH, then PATH, then the newest Playwright download. */
export const findChromium = (
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
  which: (name: string) => string | null | undefined = Bun.which
): string | undefined => {
  const given = env["CHROME_PATH"];
  if (given !== undefined && existsSync(given)) {
    return given;
  }
  const onPath = NAMES.map((name) => which(name)).find(
    (path) => typeof path === "string"
  );
  if (onPath !== undefined && onPath !== null) {
    return onPath;
  }
  const root =
    env["PLAYWRIGHT_BROWSERS_PATH"] ??
    nodePath.join(home, ".cache", "ms-playwright");
  if (!existsSync(root)) {
    return undefined;
  }
  const builds = readdirSync(root)
    .filter((name) => /^chromium-\d+$/u.test(name))
    .toSorted((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
  return builds
    .flatMap((build) =>
      ["chrome-linux64", "chrome-linux"].map((dir) =>
        nodePath.join(root, build, dir, "chrome")
      )
    )
    .find((path) => existsSync(path));
};

/** Where chrome-devtools discovers its config (docs/configuration.md): only the global file, never a project folder. */
export const cd4aConfigFile = (
  env: Record<string, string | undefined> = process.env,
  home: string = homedir()
): string =>
  nodePath.join(
    env["XDG_CONFIG_HOME"] ?? nodePath.join(home, ".config"),
    "cd4a",
    "config.json"
  );

/** Kit-owned keys: no display, a throwaway profile, file tools limited to the OS temp folder. Chrome refuses to run as root without --no-sandbox. */
export const browserConfig = (
  chromium: string | undefined,
  root: boolean
): Record<string, unknown> => ({
  headless: true,
  isolated: true,
  allowUnrestrictedPaths: false,
  ...(chromium === undefined ? {} : { executablePath: chromium }),
  ...(root ? { chromeArg: ["--no-sandbox"] } : {}),
});

/** Writes the kit's keys into the file and keeps the owner's other keys. */
export const writeBrowserConfig = (
  file: string,
  chromium: string | undefined,
  root: boolean
): void => {
  writeJson(file, {
    ...readJsonFile(file, z.looseObject({})),
    ...browserConfig(chromium, root),
  });
};
