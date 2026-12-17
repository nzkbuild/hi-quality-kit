// A Doop API key typed into a command lands in the transcript. The owner stores it once in a 600 file; `jq --rawfile`
// reads it into the mount config, so no agent command, argv or output ever holds the value.
const LITERAL_KEY = /dpk_[\w-]{20,}/u;
const KEY_FILE = /\.config\/doop\/key/u;
// The one allowed use: `jq -n --rawfile k ~/.config/doop/key '…'` feeding the mount.
const MOUNT_READ =
  /\bjq\b[^|;&\n]*--rawfile\s+\w+\s+\S*\.config\/doop\/key\b/gu;

export const DOOP_KEY_DENIED =
  'a Doop API key must never appear in a command or be read by the agent: it lands in the transcript. The owner stores it once with `wizard` in ~/.config/doop/key (mode 600). Mount with `jq -n --rawfile k ~/.config/doop/key \'{url:"https://doop.design/mcp",headers:{Authorization:("Bearer "+$k)}}\' | o2ctl mcp mount doop --replace -` (METHOD §4).';

/** True when bash or eval text holds a literal Doop key, or names the key file other than in the `jq --rawfile` mount. */
export const typesDoopKey = (text: string): boolean =>
  LITERAL_KEY.test(text) || KEY_FILE.test(text.replaceAll(MOUNT_READ, ""));

/** True when a read, search or find tool is pointed at the key file. */
export const readsDoopKey = (input: unknown): boolean =>
  KEY_FILE.test(JSON.stringify(input) ?? "");
