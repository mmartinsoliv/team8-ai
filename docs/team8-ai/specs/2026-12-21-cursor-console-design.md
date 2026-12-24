# Cursor in the console — design

Issues: #21 (list and open Cursor sessions), #22 (observe hooks, never approve), #23 (install without Claude Code,
catalog, setup). Findings of #12 are recorded below. Parent: #2. Out of scope: #24 (skills in Cursor), which waits on
the portable task list (#19) and the Codex skills (#20).

## Goal

A Cursor user sees every live and ended Cursor CLI session in the console beside Claude Code's, follows its transcript,
its subagents and its token usage, and can install team8-ai without Claude Code. The console never answers a Cursor
permission and never prices a Cursor session.

## What the installed CLI does (#12)

Tested on Cursor CLI 2026.09.10-fd3934a (headless, `-p`) and 2026.12.15-99da7c2 (interactive), in a throwaway project
with project-level hooks; the user's `~/.cursor/hooks.json` was not touched.

| Hook event | Interactive | Headless | Fields beyond the common ones |
|---|---|---|---|
| sessionStart | yes | yes | is_background_agent |
| sessionEnd | yes (on `/quit`) | yes | duration_ms, final_status, reason |
| beforeSubmitPrompt | yes | no | prompt, attachments |
| preToolUse | yes | yes | tool_name, tool_input, tool_use_id, cwd |
| postToolUse | yes | yes | tool_output, duration, tool_use_id |
| postToolUseFailure | yes | yes | error_message, failure_type, is_interrupt, duration |
| beforeShellExecution / afterShellExecution | yes | yes | command, cwd, sandbox; after: output, duration |
| beforeReadFile | yes | yes | file_path, content |
| afterFileEdit | yes | yes | file_path, edits |
| afterAgentThought | yes | yes | text, duration_ms, model_id |
| afterAgentResponse | yes | no | text, input/output/cache_read/cache_write tokens |
| stop | yes | no | status, loop_count, input/output/cache_read/cache_write tokens |
| subagentStart / subagentStop | no | no | — |
| beforeMCPExecution / afterMCPExecution, preCompact | not exercised | not exercised | — |

Common fields: conversation_id (= session_id), generation_id, model, cursor_version, hook_event_name,
transcript_path, workspace_roots, user_email.

- `transcript_path` is null on the first events of a session, before the file exists, and null throughout a headless
  2026.09 run.
- A subagent runs under its own conversation_id. No hook payload names its parent. On 2026.12 its `transcript_path` is
  `<parent dir>/subagents/<subId>.jsonl`, which is the link. Its events arrive between the parent's Task pre and post.
- The subagent's working folder is not reported apart from the session's.
- Session files: `~/.cursor/projects/<slug>/agent-transcripts/<id>/<id>.jsonl`, one JSON object per line:
  `{role, message:{content:[{type:'text',text}|{type:'tool_use',name,input}]}}` and a turn-ended marker
  `{type, status}`. No timestamp, model, usage, tool result or tool call id. Subagents sit in `<id>/subagents/`.
- Cursor also keeps `~/.cursor/chats/<md5(cwd)>/<id>/store.db` (SQLite plus protobuf, with tool results, the subagent
  link with times, and context occupancy). This batch does not read it: it is undocumented and carries an encryption
  key field.
- Hook `tool_input` differs from the file's `input` (`file_path` against `path`, `content` against `contents`; the
  file wraps Task as `CallDynamicTool{toolName:'Task', arguments}`).
- The CLI loads `~/.claude/settings.json` hooks and enabled Claude Code plugins (seen in its bundle; no such hook fired
  in the probes). A Cursor event can therefore reach the Claude route.
- Project-level `.claude/settings.json` hooks did not fire.

Rows of the PRD's capability table that change for Cursor: tokens are reported (from hooks, while the console runs);
subagent start and stop come from the files, not hooks; tool results stay hook-only.

## Part 1 — sessions (#21)

A new adapter, `src/server/harness/cursor/`, implements `Harness`. The server registers each adapter only when its
home folder exists: Claude Code's (`--claude-home`) and Cursor's (`--cursor-home`, default `~/.cursor`). A machine with
only one of them runs with that one.

**Sessions.** Every `projects/*/agent-transcripts/<id>/<id>.jsonl` is a session keyed `cursor__<id>`.

- Folder: `workspace_roots[0]` or `cwd` from a hook when one was seen, else the first absolute path in the session's
  tool inputs, else unknown. The slug is not reversed.
- Title: the first user text, shortened.
- Live: a `sessionStart` seen with no `sessionEnd`, and a hook or a file write in the last 15 minutes; or a file
  written in the last 15 minutes. Anything else is ended.
- Mode: `subagents` once a subagent file exists, else `solo`.
- Resume: `cd '<folder>' && cursor-agent --resume <id>`.

**Records.** Each line becomes the transcript record the store already holds.

- `uuid`: `cursor:<session>:<line>:<block>`, so a re-read writes nothing new.
- `timestamp`: when the adapter first read the line, unless the journal (Part 2) holds a better one.
- Tool calls get the id `cursor:<session>:<line>:<block>`; `CallDynamicTool{toolName:X}` is drawn as tool X.
- Unknown and half-written lines are skipped and the read resumes at the last complete line.

**Subagents.** Each `subagents/<subId>.jsonl` is an agent of its session. Its type and description come from the
parent's Task calls, matched in order. It is running until its file ends with the turn-ended marker.

**Capabilities.** teams, workflows, messaging, approvals, tasks, cost, exactTimestamps and brief are false;
tokenUsage is true. Views already draw from capabilities.

## Part 2 — hooks (#22)

**Route.** Cursor's hooks POST to `/hook?harness=cursor`. The Cursor translator maps:

| Cursor event | Kind |
|---|---|
| beforeSubmitPrompt | prompt |
| sessionEnd | session-end |
| postToolUse, postToolUseFailure | tool-done |
| everything else | other |

It never returns `permission`; `answer()` is always `{}`. No approve or deny control is drawn, and the action always
proceeds as Cursor's own settings decide.

**Journal.** `translate()` also records, per session key, what the files lack, in memory inside the adapter. The server
already calls `feed.activity(agent)` after each hook, and the feed merges the journal on that read:

- model: from any payload;
- time: a row is stamped when it is read, but never later than the end of its turn (stop) or of its session
  (sessionEnd), and a subagent's rows never later than its Task call's return; a subagent's first row takes its first
  hook's time when that is earlier, and a call read after its result's hook takes that hook's time. A prompt or a tool
  hook after an end reopens the session. A session that ends with no stop (headless, a /quit mid-turn) still idles
  its lead;
- tool results: `tool_output` and `duration` from postToolUse, `error_message` from postToolUseFailure. A result joins
  the first JSONL tool call of the same session that has none and the same key: the tool name and its main argument
  (Shell: command; Read, Write, Edit: path or file_path; Grep: pattern; Task: description). Any other tool joins by
  name, in order. A result with no matching call waits until the next read and is dropped when the session ends;
- tokens: from stop and afterAgentResponse (one entry per `generation_id`, since both report the same turn), as an
  assistant record of their own carrying `message.usage` and the session's model, since records already in the store
  cannot change;
- a payload whose `transcript_path` is under `subagents/` is filed under the parent session, as that subagent.

Tool results and tokens exist only for what happened while the console ran. The usage view says so for Cursor.

**Two routes.** The Claude translator returns `undefined` for a payload carrying `cursor_version`, so a Cursor event
that arrives through a Claude Code hook or plugin is neither listed nor counted.

**Version.** 2026.09.10 is the minimum supported Cursor CLI. A hook with an older `cursor_version` logs one warning
per version.

## Part 3 — install, setup, catalog (#23)

**Package.** `npm install -g github:mmartinsoliv/team8-ai` builds through the existing `prepare` script. `package.json`
gains a `team8-ai` bin:

- `team8-ai setup --harness cursor [--yes]`: checks that `cursor-agent` is on the PATH, prints what it will add to
  `~/.cursor/hooks.json`, and with `--yes` writes it after copying the file to `~/.cursor/team8-ai.backup.json`. Its
  entries are those whose command holds `?harness=cursor`. A rerun replaces them. Every other entry and key is kept
  exactly.
- `team8-ai uninstall --harness cursor [--yes]`: removes only those entries.
- `team8-ai console`: opens the console in the browser, starting it if it is not running.
- `setup` and `uninstall` with no `--harness`, or with `--harness claude`, behave as today.

**Hooks written.** sessionStart, sessionEnd, beforeSubmitPrompt, preToolUse, postToolUse, postToolUseFailure,
afterAgentResponse, stop. Each runs a curl POST with a 2 second limit that always exits 0 and prints `{}`. A refused
connection runs the installed package's `console-restart.sh`, as Claude Code's hooks do. No `before*Execution` or
`beforeReadFile` hook is written. The manual pass confirms that `preToolUse` answering `{}` still prompts the user
when Cursor would have, outside Run Everything mode.

**Catalog.** An unknown model that is not a Claude model gets the fallback window and no price: its tokens show, its
cost does not. A total that mixes priced and unpriced work is marked partial. Cursor's cost capability is off.

**Brief.** Off for Cursor in this batch. A follow-up issue covers a runner through `cursor-agent -p`.

## Tests

- The shared contract suite runs against the Cursor adapter over scrubbed fixtures recorded from the probes: a session
  file, a subagent file, and the hook payloads, with paths, emails, ids and text replaced.
- Adapter: listing, liveness after 15 quiet minutes, folder from hooks and from tool inputs, records stable across
  re-reads, half-written lines, CallDynamicTool, subagent state, resume command.
- Hooks: each event's kind, `answer()` is `{}` for every event, journal merge of model, times, results (key match,
  name fallback, unmatched) and tokens, subagent payloads filed under the parent, version warning.
- Claude translator drops a payload with `cursor_version`.
- Registry: Cursor only, Claude only, both.
- Setup: install, rerun, uninstall against a temporary home whose `hooks.json` holds another tool's entries, which stay
  byte-identical; backup written; nothing written without `--yes`; Claude setup unchanged.
- Cost: unknown non-Claude model shows tokens and no price; mixed total is partial.
- UI: a Cursor capability set draws no approve control and no cost.
- Manual pass before closing: a real Cursor CLI session with a tool call, a subagent and `/quit`, followed live.

## Out of scope

Skills in Cursor (#24); answering Cursor approvals; reading `store.db`; the Cursor brief runner; time measurement for
Cursor; the editor's own agent beyond what the CLI's files and hooks show.
