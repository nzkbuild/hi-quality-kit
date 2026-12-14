import type { Exec } from "./gates";

/** `git diff --numstat` rows without the files the base's .gitattributes marks `linguist-generated`. */
export const withoutGenerated = async (
  run: Exec,
  base: string,
  numstat: string,
): Promise<string> => {
  const rows = numstat.split("\n").filter((row) => row !== "");
  const files = rows.map((row) => row.split("\t")[2] ?? "");
  if (files.length === 0) {
    return numstat;
  }
  const { stdout } = await run("git", [
    `--attr-source=${base}`,
    "check-attr",
    "linguist-generated",
    "--",
    ...files,
  ]);
  const generated = new Set(
    stdout
      .split("\n")
      .flatMap((line) => /^(.*): linguist-generated: (?:set|true)$/u.exec(line)?.[1] ?? []),
  );
  return rows.filter((_row, at) => !generated.has(files[at] ?? "")).join("\n");
};
