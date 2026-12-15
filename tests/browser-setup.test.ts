import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  browserConfig,
  cd4aConfigFile,
  CHROMIUM_ADVICE,
  findChromium,
  writeBrowserConfig,
} from "../scripts/browser-setup";
import { KIT_ROOT, versions } from "../scripts/lib";
import { tree } from "./helpers";

const cache = (home: string, rel: string): string => {
  const file = join(home, ".cache", "ms-playwright", rel);
  mkdirSync(join(file, ".."), { recursive: true });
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
    const file = join(home, "cd4a", "config.json");
    mkdirSync(join(home, "cd4a"));
    writeFileSync(
      file,
      '{"viewport":"1280x720","allowUnrestrictedPaths":true}'
    );
    writeBrowserConfig(file, "/usr/bin/chromium", false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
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
      readFileSync(join(KIT_ROOT, "templates", "knip.json"), "utf8")
    ).toContain("chrome-devtools-mcp");
  });
});

describe("agents/browser.md", () => {
  const text = readFileSync(join(KIT_ROOT, "agents", "browser.md"), "utf8");
  const head = text.split("\n---\n")[0] ?? "";
  test("is read-only for code: no edit, write or ast_edit tool; never writes evidence markers", () => {
    const tools = /^tools:(.*(?:\n {2}- .*)*)/mu.exec(head)?.[1] ?? "";
    expect(tools).toContain("eval");
    expect(tools).not.toMatch(/\b(?:edit|write|ast_edit)\b/u);
    expect(text).toContain("Do not write `.omp/evidence/`");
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
  test("exists on disk", () => {
    expect(existsSync(join(KIT_ROOT, "agents", "browser.md"))).toBe(true);
  });
});
