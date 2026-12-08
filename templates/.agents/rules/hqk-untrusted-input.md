---
description: Input from users, requests, files or the environment is validated before it reaches a dangerous sink
question: "Does this change pass a value that comes from a user, a request (body, query, params, headers, cookies), a URL, an uploaded file or an environment variable into SQL text, a shell command, raw HTML (innerHTML, dangerouslySetInnerHTML, v-html), a file path, eval or new Function, or a redirect URL, without first parsing it with a schema, escaping it or passing it as a bound parameter?"
scope: tool
globs: ["src/**", "apps/**", "packages/**"]
repeatMode: always
---
Untrusted input reaches a dangerous sink unchecked. Parse it at the boundary with a schema (zod, valibot or the stack's own), use bound parameters for SQL, an argument array for commands, text nodes or a sanitizer for HTML, an allow-list for paths and redirects, and never eval it. `skill://security-audit` has the checklist.
