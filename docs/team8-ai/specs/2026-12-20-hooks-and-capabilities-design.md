# Hooks and capabilities behind the adapter — design

Issues: #5 (route hooks and approvals through the Claude adapter), #6 (draw views and controls from the session's capabilities). Parent: PRD #2. Both are refactors: a Claude Code session looks and behaves exactly as today.

## Goal

After this batch no code outside the Claude adapter reads Claude Code's payload fields or session files, except a short named list of Claude-only tools. A second harness (Codex, Cursor) then needs only an adapter: a hook translator, and the capabilities it declares.

## Part 1 — hooks through the adapter (#5)

### Contract

`Harness` gains `hooks`, with two sides:

- `translate(route, payload)` turns what a hook POSTs into a normalised event, or `undefined` when the payload is not this harness's (the caller answers `{}`). Routes are `hook`, `statusline` and `substatus`. A normalised event carries its kind (tool use, prompt, session end, permission request, other), the harness's own event name, the agent, the session id, the tool name and input, the text, the transcript path and the timeout the hook asked for. Statusline and substatus translate into the same event shapes the store already holds.
- `answer(request, outcome)` turns the operator's outcome (allow with an optional changed input, deny with a reason, withdrawn, or a progress reminder as added context) into the body the harness expects. For Claude Code that is today's `hookSpecificOutput`.

### Server

`src/server/ingest/hooks.ts` keeps everything that is not about a harness: holding a permission request until the operator decides or the hold expires, withdrawing it on a new prompt, a session end or a completed tool, the card for a session the console is not showing, read-only mode answering with no decision, the stalled-task reminder, and "a hook that finds no console still exits 0". It reads normalised events only. Which translator runs comes from the route's `harness` query value; no value means Claude Code, so hooks installed before this change keep working.

### Installed hooks

The plugin's `hooks.json` and the manual setup both post to `/hook?harness=claude` (likewise `statusline` and `substatus`). The existing test that keeps the plugin hooks and the manual setup in step stays, and is extended to the new URL.

### Foreign payloads

Cursor can load hooks written for Claude Code, so one event may reach the console by two routes. The Claude translator declares markers that show a payload belongs to another harness and returns `undefined` for such a payload. The marker list starts with the contract's own `harness` field and gains Cursor's real markers in the Cursor hooks issue, after the investigation (#12) records them. Until then the test uses a fake foreign payload.

### Tests

- The contract suite gains hook translation in both directions, run against the Claude adapter and the fake adapter.
- The existing hook, permission and `index.wiring` tests pass unchanged except for the URL; they are the proof that holding, allowing, denying, withdrawing and timing out behave as before, including for a session not on screen.
- New: the read-only console hands the prompt back; a hook payload with no `harness` is treated as Claude; a payload marked foreign is dropped; a translate that throws answers `{}` with status 200.

## Part 2 — views and controls from capabilities (#6)

### Frame and browser

The frame already carries every harness's capabilities (`harnesses`) and the harness of the session on screen (`harness`), so no new field is needed: the browser derives the capabilities of the session shown from those two, through one hook (`useCapabilities`), and never compares a harness name. The rules:

- No `messaging`: no composer and no comms view (the tab, the route and the "chat about this" focus).
- No `approvals`: no allow or deny buttons on a card; the card still shows.
- No `tokenUsage`: token figures read "not reported", never zero. `cost` the same.
- No `brief`: no brief panel, and the server starts no process to write one.
- `teams`, `workflows` and `tasks` decide the team, workflow and tasks views the same way.

A frame with no `harness` (nothing on screen yet) or one whose harness is not listed reads as the full Claude Code set, so the browser draws what it drew before.

### Through the adapter

Three things move behind the adapter: sending a message to a teammate (`messaging.send`, tied to the `messaging` capability), the resume command of an ended session (`resume(row)`, which fills `PastSession.resume`, so the browser never spells `claude --resume`), and the gate on the overview brief (the server writes none when the session's harness lacks `brief`). The mailbox leaves `src/server/control` for `src/server/harness/claude`, and so does the reader of the transcript behind an AskUserQuestion hold (`ingest/ask-context.ts`), reached through the hook translator.

### Boundary

An automated test fails when a file outside `src/server/harness/**` names Claude Code's directories or payload fields. A named allowlist holds what stays Claude-only by the PRD's decision: `measure/` (time measurement for Codex and Cursor is out of scope), `setup.ts` (writes Claude's settings), the server's `--claude-home` option and `build-info`. A new entry in the list is a visible, reviewed change.

### Tests

- UI tests run a full and a minimal capability set (the fake adapter) over the composer, the comms tab, the approval buttons, the usage figures and the brief.
- A comparison test fixes the Claude Code set: the tabs and controls it shows today.
- The boundary test above.

## Out of scope

The Codex and Cursor adapters (#16 to #24), the Cursor hook markers (#22), measurement for other harnesses, and any visible change for Claude Code users.
