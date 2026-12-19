# Sessions by harness and mode

Issues: #3, #7, #8. Parent: #2 (PRD: multi-harness support).

## Goal

Every session on the console says which harness runs it and which mode it is in, live or ended. Sessions are
found and listed through a harness contract, with Claude Code as its first adapter, so that Codex and Cursor
can be added later without changing the views.

Opening and following a session (#4), hooks and approvals (#5) and drawing controls from capabilities (#6)
keep their current code.

## Today

- `src/server/index.ts` holds about 1,100 lines that find and list Claude Code sessions, beside the server's
  own wiring.
- Nothing on screen names the harness.
- The picker's kind is worked out in the browser. The mode the tasks skill decided hides what is actually
  running, a bare session gets no pill, the header works its mode out separately, and the sessions page shows
  no mode at all.
- A session's subagent count includes teammates, whose transcripts sit in the same folder.

## Design

### Harness contract

An adapter provides:

- `info`: its id, its label, and its capabilities.
- `listLive(current)`: the rows of sessions running now, and how many sessions are running. The two differ:
  headless runs count as running and have no row.
- `running(except)`: how many sessions are running, leaving one out. A session that is ending still looks alive
  while its last hook runs.
- `listPast()`: the rows of ended sessions, newest first.

The ids are `claude`, `codex` and `cursor`. Only `claude` has an adapter in this batch, labelled `claude`.

Capabilities are booleans: teams, workflows, messaging, approvals, tasks, token usage, cost, exact timestamps
and brief. Claude Code has all of them. Nothing in the browser acts on them until #6.

The Claude adapter takes over the discovery and listing code from `index.ts`: live-process sidecars,
transcript facts, project folders, fork chains, team walking and the two listings. The code moves without
changes in behaviour. Choosing which team to open still needs the walk over `teams/`, so the adapter exposes
its last walk to the server's follower, outside the contract. #4 removes that.

### Registry

The registry holds the adapters and merges their listings. Ended rows are sorted newest first across
adapters; live rows keep adapter order, since the views sort them.

When an adapter fails:

- The error is logged, and the other adapters' rows are returned.
- A failed live listing keeps that adapter's last good live rows, so one bad read doesn't empty the picker.
- A failed ended listing contributes nothing to that answer. The page reads it again on its next load.
  If every adapter fails, the route answers with an error, so the page offers its existing retry.
- The running count is marked incomplete. The console stops itself when no session is running, and an
  incomplete count never counts toward that. The same holds for the check made when a session ends.

### Session keys

A Claude Code session's key is its bare id, as today. Any other harness's key is `<harness>__<id>`, such as
`codex__0199…`. This passes the existing allowlist for route segments, which stays as strict as it is. A key
whose prefix isn't a known harness id is read as a Claude Code id.

A row's `id` is its key: what `/s/<id>` and the select route take. Selecting a key whose harness has no
adapter answers "no such session", the same 404 as an unknown id.

### Data sent to the browser

- Every live and ended row carries `harness`, the adapter's id.
- The frame carries `harness` for the session on screen, and `harnesses`, the `info` of every registered
  adapter. Labels and capabilities travel once per frame and are not repeated on each row. This replaces the
  wording in #3 that puts capabilities on every row.
- Live rows, ended rows and the frame carry `observedMode`, and `plannedMode` when a batch decided one.
  These replace `mode` on the rows and `decidedMode` on the frame. The frame's `mode`, which chooses between
  the team and workflow screens, is unchanged.

### Observed mode

One shared function derives it from three facts, taking the first that holds:

1. `teammates`: the team has two or more members, or at least one teammate transcript exists.
2. `workflow`: the session has a workflow run, live or finished.
3. `subagents`: the session has dispatched at least one subagent.
4. `solo`: none of these.

This is the order that already decides which screen opens, so the label and the screen agree. It puts
teammates above a running workflow, which reverses the order written in #8 and the PRD. A session that ran a
workflow and then dispatched subagents stays `workflow`, because that is the screen it opens.

The mode only moves up. Each fact is something that has happened, so finishing the work doesn't undo it, and
after a restart the mode is derived again from the files on disk.

A teammate is told from a subagent by the sidecar file beside its transcript. A transcript with no sidecar
counts as a subagent. The answer is remembered per sidecar, because the sessions page covers every ended
session on the machine. A sidecar that was missing or unreadable is read again on the next listing. The subagent count on a row stops including teammates.

For the session on screen, the frame sees an event before the next listing does. The frame's mode is the
higher of what its events show and what the listing found, and its own row in the picker takes the same value.
Header, picker and sessions page therefore agree. A read-only tab on another session follows the same rule for
its own session.

### Planned mode

The mode decided by the tasks skill, read from the transcript as today. It is sent whenever one was decided
and drawn only when it differs from the observed mode.

### Screens

One component draws the harness label and the mode, as `claude · subagents`. The harness is in a quiet
neutral and the mode keeps the colour it has today. `solo` is always written out. The text carries the
meaning, so nothing depends on colour.

- **Header.** The component replaces the mode pill inside the session trigger, and joins the trigger's
  accessible name. A differing plan goes in its tooltip and accessible name, as `planned teammates`. The session name
  keeps its 146px limit, and the metrics on the right keep the order in which they give way.
- **Picker.** The component replaces the kind pill on every row. A differing plan is written after the title.
- **Sessions page.** A new column shows the component on live and ended rows. A differing plan is written
  after the title. Long titles still shorten first.
- **Workflow screen.** Its header takes the session's observed mode instead of the fixed word `workflow`.

A harness id missing from `harnesses` is drawn as the id itself. When no session is selected, the header shows
no label.

## Edge cases

- A console started before any team or session exists shows `solo` once a session is on screen, and no label
  before that.
- A team directory that Claude Code creates for a lone lead has one member, and is `solo` until it has more
  evidence.
- A team whose members have left the config stays `teammates` through their transcripts.
- A frame with no `observedMode` or `harness` is drawn without a label. The browser doesn't work one out.

## Testing

Tests check what a caller or a user sees, using temporary Claude Code folders as the current ones do.

- **Contract suite.** Runs against the Claude adapter and a fake one: rows carry the harness and a usable key,
  ended rows exclude live ones, and an empty machine gives empty lists.
- **Existing listing tests.** Pass with changes to imports only when the code moves. Expectations change only
  where this spec changes a field: `mode`, and the subagent count.
- **Registry.** Merging and order; one adapter failing on each listing; last good rows kept; an incomplete
  count never stopping the console.
- **Keys.** Bare Claude ids, prefixed ids, unknown prefixes, and the route allowlist.
- **Mode.** Each of the four; every pair of facts together; each step up; after a restart; teammates told from
  subagents; a missing sidecar; frame and listing disagreeing.
- **Component and screens.** Each mode, with and without a differing plan; the same value in all three places;
  a fake harness drawn with its own label; accessible names.
- **In a real browser.** The header at 1180px with the longest label and a long session name, since the test
  environment has no layout.

## Out of scope

- Codex and Cursor adapters.
- Filtering by harness. It has no use while there is one, and comes with Codex.
- What each agent is working on, and in which repository (#9, #10, #11).
- The resume command, which #6 moves behind the adapter.
