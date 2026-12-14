// The CLI tool table. No imports: the OMP kit-health extension reads it from an installed copy without node_modules.
export type Tool = {
  name: string;
  /** Executable names, first match wins (Debian ships fd as fdfind, bat as batcat). */
  bins: string[];
  apt: string;
  brew: string;
  optional?: boolean;
};

export const TOOLS: Tool[] = [
  { name: "rg", bins: ["rg"], apt: "ripgrep", brew: "ripgrep" },
  { name: "fd", bins: ["fd", "fdfind"], apt: "fd-find", brew: "fd" },
  { name: "bat", bins: ["bat", "batcat"], apt: "bat", brew: "bat" },
  { name: "eza", bins: ["eza"], apt: "eza", brew: "eza" },
  { name: "fzf", bins: ["fzf"], apt: "fzf", brew: "fzf" },
  { name: "zoxide", bins: ["zoxide"], apt: "zoxide", brew: "zoxide" },
  { name: "jq", bins: ["jq"], apt: "jq", brew: "jq" },
  { name: "btop", bins: ["btop"], apt: "btop", brew: "btop" },
  { name: "delta", bins: ["delta"], apt: "git-delta", brew: "git-delta" },
  { name: "sd", bins: ["sd"], apt: "sd", brew: "sd", optional: true },
];
