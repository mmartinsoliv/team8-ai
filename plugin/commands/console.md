---
description: Open the team8-ai console on this session, starting or upgrading it only when needed
allowed-tools: ["Bash"]
---

# team8-ai

Run this, then report its last line as the console URL in one line. Do not read
source files.

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/console-open.sh" "${CLAUDE_SESSION_ID}"
```

It opens the console on the session running this command:

- a console already running the same or a newer build switches to this session;
  tabs open on another session stay on it, read-only;
- a missing console, or one running an older build, is replaced by this
  session's build, started on this session;
- with no tab left on the console, it opens one in the browser.

If `${CLAUDE_PLUGIN_ROOT}` or `${CLAUDE_SESSION_ID}` came through
unsubstituted, say so rather than guessing a path or an id. If the script exits
non-zero, show its stderr and stop.

Report:

> Console on this session: <URL>

The console never shuts itself down. It stays on this session until you pick
something else in its picker or run `/team8-ai:console` from another session.
