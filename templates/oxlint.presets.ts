// Kit-managed (see oxlint.config.ts). Every framework preset Ultracite ships; oxlint.project.json "frameworks" picks which apply.
import type { OxlintConfig } from "oxlint";
import angular from "ultracite/oxlint/angular";
import astro from "ultracite/oxlint/astro";
import cypress from "ultracite/oxlint/cypress";
import drizzle from "ultracite/oxlint/drizzle";
import jest from "ultracite/oxlint/jest";
import nestjs from "ultracite/oxlint/nestjs";
import next from "ultracite/oxlint/next";
import playwright from "ultracite/oxlint/playwright";
import qwik from "ultracite/oxlint/qwik";
import react from "ultracite/oxlint/react";
import reactNative from "ultracite/oxlint/react-native";
import remix from "ultracite/oxlint/remix";
import solid from "ultracite/oxlint/solid";
import storybook from "ultracite/oxlint/storybook";
import svelte from "ultracite/oxlint/svelte";
import tanstack from "ultracite/oxlint/tanstack";
import vitest from "ultracite/oxlint/vitest";
import vue from "ultracite/oxlint/vue";

const all = {
  angular,
  astro,
  cypress,
  drizzle,
  jest,
  nestjs,
  next,
  playwright,
  qwik,
  react,
  "react-native": reactNative,
  remix,
  solid,
  storybook,
  svelte,
  tanstack,
  vitest,
  vue,
} satisfies Record<string, OxlintConfig>;

const byName = new Map<string, OxlintConfig>(Object.entries(all));

/** The preset for a framework name, or undefined when Ultracite ships none. */
export const presetFor = (name: string): OxlintConfig | undefined =>
  byName.get(name);
