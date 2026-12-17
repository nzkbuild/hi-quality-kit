// A Doop API key typed into a command lands in the transcript. The owner stores it once in a 600 file; `jq --rawfile`
// reads it into the mount config, so no agent command, argv or output ever holds the value.
const LITERAL_KEY = /dpk_[\w-]{20,}/u;
// The Doop folder, not just the key file: nothing else in it is the agent's to read.
const DOOP_DIR = /\.config\/doop/u;
// A search for the key prefix aimed at a home or config folder hunts for the stored key.
const HOME_HUNT =
  /dpk_[\s\S]*(?:~|\$HOME|\.config|\/root|\/home)|(?:~|\$HOME|\.config|\/root|\/home)[\s\S]*dpk_/u;
// The one allowed use, as the whole command: `jq` reads the key file into the mount config, which only `o2ctl` receives.
const MOUNT =
  /^\s*jq -n --rawfile \w+ ~\/\.config\/doop\/key '[^']*' \| o2ctl mcp mount doop --replace -\s*$/u;

export const DOOP_KEY_DENIED =
  'a Doop API key must never appear in a command or be read by the agent: it lands in the transcript. The owner stores it once with `wizard` in ~/.config/doop/key (mode 600). Mount with `jq -n --rawfile k ~/.config/doop/key \'{url:"https://doop.design/mcp",headers:{Authorization:("Bearer "+$k)}}\' | o2ctl mcp mount doop --replace -` (METHOD §4).';

/** True when bash or eval text holds a literal Doop key, names the Doop folder, or hunts for `dpk_` in a home folder, unless it is exactly the mount command. */
export const typesDoopKey = (text: string): boolean =>
  LITERAL_KEY.test(text) ||
  (!MOUNT.test(text) && (DOOP_DIR.test(text) || HOME_HUNT.test(text)));

/** True when a read, search or find tool is pointed at the Doop folder or searches home for a key. */
export const readsDoopKey = (input: unknown): boolean => {
  const text = JSON.stringify(input) ?? "";
  return DOOP_DIR.test(text) || HOME_HUNT.test(text);
};
