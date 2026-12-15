import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import {
  browserConfig,
  cd4aConfigFile,
  CHROMIUM_ADVICE,
  findChromium,
  writeBrowserConfig,
} from "../scripts/browser-setup";
import { KIT_ROOT, versions } from "../scripts/lib";
import { stackDevDependencies } from "../scripts/project-setup";
import { tree } from "./helpers";

const cache = (home: string, rel: string): string => {
  const file = nodePath.join(home, ".cache", "ms-playwright", rel);
  mkdirSync(nodePath.join(file, ".."), { recursive: true });
  writeFileSync(file, "");
  return file;
};

const none = (): undefined => undefined;

describe("findChromium: the VPS's own Chromium, never an owner's browser", () => {
  test("CHROME_PATH wins, then PATH, then the Playwright cache (newest build)", () => {
    const home = tree();
    const old = cache(home, "chromium-1100/chrome-linux/chrome");
    const newest = cache(home, "chromium-1259/chrome-linux64/chrome");
    expect(findChromium({}, home, none)).toBe(newest);
    expect(old).not.toBe(newest);
    expect(
      findChromium({}, home, (name) =>
        name === "chromium" ? "/usr/bin/chromium" : undefined
      )
    ).toBe("/usr/bin/chromium");
    expect(
      findChromium({ CHROME_PATH: newest }, home, () => "/usr/bin/chromium")
    ).toBe(newest);
  });
  test("nothing installed is undefined; a CHROME_PATH that is not a file is ignored", () => {
    expect(
      findChromium({ CHROME_PATH: "/nope/chrome" }, tree(), none)
    ).toBeUndefined();
  });
  test("the advice is one command that installs Chromium with its system libraries", () => {
    expect(CHROMIUM_ADVICE).toContain(
      "playwright install --with-deps chromium"
    );
  });
});

describe("browserConfig: headless, isolated, files only under the OS temp folder", () => {
  test("a headless isolated Chromium with no path outside /tmp", () => {
    expect(browserConfig("/usr/bin/chromium", false)).toEqual({
      headless: true,
      isolated: true,
      allowUnrestrictedPaths: false,
      executablePath: "/usr/bin/chromium",
    });
  });
  test("root needs --no-sandbox; no Chromium found leaves executablePath out", () => {
    expect(browserConfig(undefined, true)).toEqual({
      headless: true,
      isolated: true,
      allowUnrestrictedPaths: false,
      chromeArg: ["--no-sandbox"],
    });
  });
  test("the file lives in $XDG_CONFIG_HOME/cd4a, else ~/.config/cd4a", () => {
    expect(cd4aConfigFile({ XDG_CONFIG_HOME: "/x" }, "/h")).toBe(
      "/x/cd4a/config.json"
    );
    expect(cd4aConfigFile({}, "/h")).toBe("/h/.config/cd4a/config.json");
  });
  test("writing keeps the owner's other keys and replaces the kit's", () => {
    const home = tree();
    const file = nodePath.join(home, "cd4a", "config.json");
    mkdirSync(nodePath.join(home, "cd4a"));
    writeFileSync(
      file,
      '{"viewport":"1280x720","allowUnrestrictedPaths":true}'
    );
    writeBrowserConfig(file, "/usr/bin/chromium", false);
    expect(JSON.parse(readFileSync(file, "utf-8"))).toMatchObject({
      viewport: "1280x720",
      allowUnrestrictedPaths: false,
      executablePath: "/usr/bin/chromium",
    });
  });
});

describe("the pin", () => {
  test("chrome-devtools-mcp is exact in devDependencies, and its skill is pinned to the same version's tag", () => {
    expect(versions.devDependencies["chrome-devtools-mcp"]).toBe("1.16.0");
    const skill = versions.plugins["chrome-devtools-cli"];
    expect(skill?.version).toBe("1.16.0");
    expect(skill?.ref).toBe("chrome-devtools-mcp-v1.16.0");
    expect(skill?.path).toBe("skills/chrome-devtools-cli");
  });
  test("a project's knip does not flag the CLI, which only the browser agent runs", () => {
    expect(
      readFileSync(nodePath.join(KIT_ROOT, "templates", "knip.json"), "utf-8")
    ).toContain("chrome-devtools-mcp");
  });
});

describe("the accessibility gate keeps axe and adds Lighthouse", () => {
  test("axe-core is an exact devDependency (init-project copies every one) that knip leaves alone", () => {
    expect(versions.devDependencies["axe-core"]).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(
      readFileSync(nodePath.join(KIT_ROOT, "templates", "knip.json"), "utf-8")
    ).toContain("axe-core");
    expect(
      readFileSync(
        nodePath.join(KIT_ROOT, "scripts", "init-project.ts"),
        "utf-8"
      )
    ).toContain("...versions.devDependencies");
  });
  test("METHOD §5 lists better-interface, axe, Lighthouse 100 and keyboard-only together", () => {
    const row = readFileSync(nodePath.join(KIT_ROOT, "METHOD.md"), "utf-8")
      .split("\n")
      .find((line) => line.startsWith("| Accessibility |"));
    for (const part of [
      "`better-interface` reports no blocker",
      "axe scan finds zero serious or critical issues",
      "Lighthouse accessibility score is 100",
      "keyboard-only",
    ]) {
      expect(row).toContain(part);
    }
  });
});

describe("agents/browser.md", () => {
  const text = readFileSync(
    nodePath.join(KIT_ROOT, "agents", "browser.md"),
    "utf-8"
  );
  const head = text.split("\n---\n")[0] ?? "";
  test("is read-only for code: no edit, write or ast_edit tool; never writes evidence markers", () => {
    const tools =
      /^tools:(?<list>.*(?:\n {2}- .*)*)/mu.exec(head)?.groups?.["list"] ?? "";
    expect(tools).toContain("eval");
    expect(tools).not.toMatch(/\b(?:edit|write|ast_edit)\b/u);
    expect(text).toContain("Never write `.omp/evidence/`");
  });
  test("asks for both viewports and the numbers the gates read", () => {
    for (const word of [
      "390",
      "1440",
      "LCP",
      "CLS",
      "INP",
      "TBT",
      "console",
      "chrome-devtools",
    ]) {
      expect(text).toContain(word);
    }
  });
  test("runs axe, reads the budgets from the TRD, and keeps evidence in the project's evidence/", () => {
    expect(text).toContain("axe-core");
    expect(text).toContain("evaluate_script");
    expect(text).toContain("docs/TRD.md");
    expect(text).toMatch(/no budget/u);
    expect(text).toContain("evidence/<gate>-<short sha>/");
    expect(text).not.toMatch(/LCP ≤ 2\.5 s, CLS ≤ 0\.1, INP ≤ 200 ms/u);
  });
  test("exists on disk", () => {
    expect(existsSync(nodePath.join(KIT_ROOT, "agents", "browser.md"))).toBe(
      true
    );
  });
});

const read = (...path: string[]): string =>
  readFileSync(nodePath.join(KIT_ROOT, ...path), "utf-8");

describe("React Grab: the owner points at a component from their laptop", () => {
  test("react-grab is pinned exactly and only for a React + Vite project", () => {
    expect(versions.stackDevDependencies["react+vite"]).toEqual({
      "react-grab": "0.2.0",
    });
    expect(stackDevDependencies(["react", "vite"])).toEqual({
      "react-grab": "0.2.0",
    });
    expect(stackDevDependencies(["vite", "hono", "react"])).toEqual({
      "react-grab": "0.2.0",
    });
    expect(stackDevDependencies(["react"])).toEqual({});
    expect(stackDevDependencies(["vite"])).toEqual({});
    expect(stackDevDependencies([])).toEqual({});
  });
  test("the scaffold task carries the dev-only import and never `grab init`", () => {
    const ipd = read("templates", "docs", "IPD.md");
    expect(ipd).toContain(
      'if (import.meta.env.DEV) { await import("react-grab"); }'
    );
    expect(ipd).toContain("never run `npx grab init`");
  });
  test("the README guide tunnels the dev server; kit-mode says to open the pasted file and line", () => {
    expect(read("README.md")).toContain("ssh -L 5173:localhost:5173");
    expect(read("skills", "kit-mode", "SKILL.md")).toContain(
      "(at <path>:<line>:<col>)"
    );
  });
});
