// A Doop API key typed into a command lands in the transcript. The owner stores it once in a 600 file; the agent
// reads it with `$(cat …)` and never sees the value.
const LITERAL_KEY =
  /dpk_[\w-]{8,}|DOOP_API_KEY\s*=\s*["']?(?![$<"'])[\w.-]{8,}/u;

export const DOOP_KEY_DENIED =
  'a Doop API key must never be typed in a command: it lands in the transcript. The owner stores it once with `wizard` in ~/.config/doop/key (mode 600). Mount with `o2ctl mcp mount doop --replace --url https://doop.design/mcp --token "$(cat ~/.config/doop/key)"`.';

/** True when the text holds a literal Doop key (`dpk_…`, or `DOOP_API_KEY=<value>` where the value is not a `$` expansion). */
export const typesDoopKey = (text: string): boolean => LITERAL_KEY.test(text);
