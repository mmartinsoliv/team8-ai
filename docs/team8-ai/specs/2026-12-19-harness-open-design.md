# Open and follow a session through the harness adapter

Issue: #4. Parent: #2. Builds on `2026-12-19-harness-sessions-design.md`, which put listing behind a contract.

## Problem

Sessions are listed through a harness contract, but opening one still runs through Claude Code's own rules in
`src/server/index.ts`. The server reads team configs, knows that a team's config can name a lead that does not
exist, follows `/branch` forks, and starts the file reader with Claude Code's folders. Codex and Cursor have none of
this, so neither can be opened without changing the server.

## Goal

The server opens any session by asking its adapter what the session opens as, and by handing the adapter a place to
write events. Codex and Cursor then need an adapter and nothing in the server. The operator sees no difference.

## The contract

Every session id that crosses the contract is a session key: the bare id for Claude Code, `<harness>__<id>` for the
others.

### Target

What a session opens as.

- `key`: names the log and the saved resume marker. It is the team's name, or the session key when there is no team.
- `team`: the team's name, when there is one.
- `session`: the lead's session key. For a team whose config was re-keyed it can name a session that has no files,
  and it is empty when nothing names a lead yet.
- `about`: the session whose own files give the name, branch and mode on a read-only tab. It is the session driving
  the team when that one has files, and otherwise the session that was asked for.
- `members`: the size of the team's roster, 1 without a team.
- `known`: false when nothing on disk belongs to the session.

### Look

One read of the harness's files, answering several questions without reading the folders again.

- `resolve(key)`: the target a session opens as. The evidence is what it is today: the config's lead, or the session
  a teammate's sidecar ties the team to, for the session itself or any session it was forked from. A team matched
  only by folder is never opened.
- `resolveTeam(name)`: the target of a team picked by name, or the message that says why it cannot be opened: no such
  team, or a config that is missing or unreadable.
- `preferred(current)`: the team `auto` should show now, which is the current one while it still counts. Nothing when
  there is none.
- `facts(session, members)`: session name, branch, observed mode and planned mode.

`look()` takes a fresh one. `listLive` also returns the look it was made from, so a follower tick still reads the
folders once. `lastWalk()` goes away.

### Open

`open(target, sink, options)` starts following a target and returns a feed. `sink` takes the store's
events, and gives back what the target's log already holds, which is how a deleted task is noticed.

- With no target, it waits for the first team formed after it started, as a console started before any team does now.
- `load()`: reads the history, and resolves when it is in the sink.
- `activity(agent)`: reads that agent now. A hook is proof it just did something.
- `close()`: stops, and returns a resume marker. The server keeps it by `key`, never looks inside, and passes it back
  in `options` the next time the same target is opened. Nothing already in the log is read again.
- `options.onTarget({ team?, session })`: called when the target turns out to be another one: a team formed after the
  start, or the real lead of a re-keyed team. A call without `team` changes the session only.

### Two more questions

- `initial({ team?, session? })`: what a console shows at start, or nothing. An explicit team comes first, as today.
- `workflowScript(session, runId, known)`: a run's script, or nothing. Optional: only a harness with workflows has it.

### Events

The store's event kinds and payloads do not change, so the logs on disk stay valid. They are what an adapter has to
produce. Codex and Cursor will translate their records into them.

## What moves

To `src/server/harness/claude/`, with their tests:

- the file reader, `ingest/files.ts`, and the reader of workflow agents, `ingest/workflow-agents.ts`;
- the rules that tie a session to a team and choose one for `auto`, `watch.ts`;
- the parsers of a workflow's two files, out of `workflow.ts`. Folding runs and choosing the screen stay there.

The readers of append-only and JSON files in `src/server/watch/` stay: they know no harness, and Codex will use them.
The hook code stays in `ingest/`, with the reader it uses to find the context of a question. That is #5.

## The server

- `src/server/index.ts` keeps the switch, its guards against overlapping moves, the store, the read-only tabs, the
  resume markers and the rule that stops an idle console. The order of operations in a switch does not change.
- It no longer reads a team config, a sidecar, a transcript or a fork link. It builds the Claude adapter from the
  Claude home. It also still tells the mailbox where the teams folder is, until messaging moves (#6).
- The registry finds the adapter for a key. A key whose harness has no adapter is "no such session", as today.
- `auto` asks each adapter in order and takes the first answer.
- `main` accepts extra adapters, after Claude Code's. Only tests pass any.
- An event from a feed that was closed or replaced is dropped. The guard exists today and stays in the server, so it
  holds for every adapter.

## Failures

- A listing that fails gives no look for that adapter: the follower stays where it is and tries on the next tick.
- A session with nothing on disk resolves as not known. Picking it answers 404. A console started on it keeps waiting
  for its files.
- Facts that cannot be read leave the fields empty, and the session still opens.
- A record of an unknown kind is ignored. A half-written one waits until it is whole. Neither stops the feed.

## Testing

- The contract suite gains: opening a session loads its history; appended records arrive once; an unknown record
  changes nothing; a half-written record arrives once, when complete; reopening with the marker emits only what is
  new; nothing is emitted after closing; a session with nothing on disk is not known. It runs on Claude Code and on
  the fake adapter.
- A server test opens a session of the fake adapter by its key, gets its history and what is appended, switches to a
  Claude Code session and back, and gets no record twice.
- Existing tests pass with only import changes, except those that call a function whose signature is gone. They keep
  the same cases and expectations against the new one.
- At the end, the whole suite and a real-browser check on made-up sessions: switch to another session and back,
  restart the console, and see the same transcript, roster, tasks, subagents, mail and usage each time.

## Out of scope

- Hooks and approvals (#5). Sending messages, the brief, the resume command, and the automated check for Claude
  Code's folders outside the adapter (#6).
- The `measure` command, which reads Claude Code's files on its own, and setup.
- The residual cases in the run log of the previous batch. They behave as they do now.
