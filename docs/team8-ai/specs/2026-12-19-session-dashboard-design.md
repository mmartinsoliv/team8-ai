# Session dashboard and a switch that moves the tab — design

Two things, one branch. The session switch is fixed: clicking a session moves the tab that
clicked. And the console gains `/sessions`, a page listing every session on the machine, live
ones first and ended ones below, where a click switches to any of them. Brainstormed
2026-12-19.

## The bug

Reproduced 2026-12-19 at `678b023`, with two fake sessions and the built bundle in Chromium. A
tab on `/s/A` picks B: `POST /api/select-session/B` answers 200, the server watches B, the URL
becomes `/s/B`, and the tab still shows A ten seconds later.

Every console tab opens on `/s/<id>`, so its stream is tagged with that session for life
(`useTeamState`'s `initial.sessionRoute`). After a switch, `rehome` releases every client tagged
with another session to a read-only secondary view. The tab that clicked is one of them.
`index.wiring.test.ts`, "moves the tab that switched", is the failing test.

Read in the same code, not yet under test:

- A tab on a secondary view that picks the session already on the main hub gets
  `changed: false` and does not move.
- A secondary's frame carries the main console's `watching` and the main rows' `current` flags,
  so its URL is rewritten to the wrong session and its picker marks the wrong row.
- `rehome` compares tags with `config.leadSessionId`. For a re-keyed team that is not the id the
  tab asked for, so the tab is released.

## Decisions

- **The tab that clicks moves; other tabs stay.** Two tabs on two sessions remain a supported
  layout. The one on the main hub has controls, the others are read-only, as today.
- **A tab names itself.** A per-load id travels on the stream and on the switch. No reconnect.
- **Ended sessions are fetched, not streamed.** The frame keeps carrying live rows only.
- **The console starts no process.** Resuming is a copied command.
- **The `⌘K` picker stays live-only**, as decided on 2026-10-15.

## Switch

### Wire

- `GET /stream?session=<id>&tab=<tab>`. Both optional. `tab` must match the existing
  `SAFE_SEGMENT` and is ignored when it does not.
- `POST /api/select-session/<id>` with body `{ "tab": "<tab>" }`, optional. Same gates and
  answers as today: 200, 400, 404 for no such session, 409 for a switch in progress.

### Server

- A `StreamHub` client is `{ session?: string; tab?: string }` instead of a bare tag.
  `release(keep)` receives that record, `adopt` takes it back.
- `selectSession(sessionId, tab?)`, once the target is known to exist:
  1. moves the console when it does not already show the target;
  2. finds the client with that `tab` on the main hub or any secondary, sets its `session` to
     `sessionId`, and puts it on the main hub if it was elsewhere.

  Step 2 also runs when step 1 had nothing to do. The retag happens before `rehome` releases
  clients, so no secondary view is built for a tab that is about to leave it.
- `rehome` keeps clients with no `session`, with the target's lead id, or with the id that was
  asked for.
- `showing(id)` is also true for the watched session id, so a tab that reconnects on a re-keyed
  team's session gets the main hub.
- A failed or refused switch retags nothing.
- A secondary's frame sets `watching` to its own session, and `current` only on its own row:
  the row whose `id` is the session, or whose `team` is the team it drives.
- A select with no `tab` (`/team8-ai:console`, the bare-open auto-resume) moves the console and
  the untagged tabs, as today.

### Client

- `useTeamState` creates the tab id once per page load and keeps the session its stream should
  ask for in a ref: the `/s/<id>` it loaded on, then whatever it last switched to. A reconnect
  reads the ref, so a dropped connection returns to the session on screen.
- One `switchTo(id): Promise<'ok' | 'gone' | 'failed'>` does the POST, updates the ref on 200
  and pushes `/s/<id>`. `TeamSelect`, `NoSessions`, `LeftSession` and the dashboard all use it.
- `popstate` to `/s/<id>` calls the same switch without pushing. A failed one restores the URL
  of the session still on screen.

## Dashboard

### `GET /api/sessions`

Answers `{ sessions: PastSession[] }`, newest first. It only reads, so it works in `--read-only`
and passes the same local-host check as every route.

```ts
export interface PastSession {
  id: string;
  title: string;
  folder: string;       // where it last worked, as on SessionRow
  resumeFrom: string;   // where it started: the folder `claude --resume` finds it from
  branch?: string;
  mode?: DecidedMode;
  subagents?: number;   // absent, never zero
  endedAt: number;      // the transcript's mtime
}
```

- One entry per `projects/<slug>/<uuid>.jsonl`. Skipped: live sessions, `sdk-cli` runs, and
  transcripts with no user message.
- `title` is the custom title, else the AI title, else the first prompt on one line cut at 80
  characters, else the first slash command typed, else `session-<8>`. Measured here: 143 of 279
  transcripts have no title; 128 of those have a prompt and 13 a command in the first 64 KB,
  and the other 2 have no user message.
- `resumeFrom` is a recorded cwd that slugs to the project directory's name, looked for in the
  tail window, then in the head window. 22 sessions here need the head. With none, `folder`.
- `transcriptMeta` gains the first-prompt and head-cwd facts and stays incremental. Listing all
  279 took 359 ms the first time and 4 ms after, so there is no server paging.
- An unreadable transcript loses its row, never the list.

### Page

- `/sessions` is client-routed; the server already serves the bundle there. While it is open,
  `writeUrlState` leaves the URL alone and the bare-open auto-resume does not run.
- Reached from the header logo, which becomes a button, from an `all sessions` link in the
  picker's footer, or by URL. The page has its own header: logo, `sessions`, search, folder
  filter, settings and build.
- **LIVE** comes from the frame's `sessions`: needs-you first, then busy, then title. Columns are
  title, folder, branch, state. The session this tab shows reads `on screen`.
- **ENDED** comes from the fetch, newest first, 50 rows and `show 50 more`. Columns are title,
  folder, branch, relative time, `copy resume`. An id that is also live is dropped here. The
  list is fetched on opening the page and again when the set of live ids changes.
- Search matches title, folder and branch, ignoring case, over every row and not only the ones
  drawn. The folder filter lists every folder with a row and defaults to all. Both apply to both
  sections and neither is remembered.
- A click or `⏎` calls `switchTo`, then shows `/s/<id>` once the frame names the session. The row
  reads `switching…` meanwhile, then `gone` or `switch failed` on a refusal. Back returns to
  `/sessions`.
- `⌘⏎` opens `/s/<id>` in a new tab. `/` focuses the search, `↑` and `↓` move across both
  sections, `Esc` clears the search, then leaves the page. The console's own keys (interrupt,
  stop, view numbers) are unbound here.
- `copy resume` copies `cd '<resumeFrom>' && claude --resume <id>`, the path quoted for a POSIX
  shell, and reads `copied` for two seconds. If the clipboard refuses, the command is shown
  selected in the row.

### States

- Fetch pending: LIVE is drawn, ENDED reads `reading sessions…`.
- Fetch failed: LIVE stays, ENDED reads `could not read ended sessions` with `retry`.
- No match: `nothing matches "<query>"`. Nothing live: the LIVE section says so in one line.

## Testing

`npx vitest run` and `npx tsc --noEmit` gate the work.

- `stream.test.ts`: retag, release and adopt carry the client record.
- `index.wiring.test.ts`: the failing test sends its `tab` and passes; a second tab on A stays on
  A, read-only; a tab on a secondary moves to the session already on the main hub; a re-keyed
  team's tab stays on the main hub; a secondary's frame names itself in `watching` and
  `current`; a 404 leaves the tab where it was.
- `index.test.ts`: the listing against temporary transcripts, covering each title fallback,
  `resumeFrom` from the head, live and `sdk-cli` and empty transcripts skipped, order, and an
  unreadable file.
- `http.test.ts`, `http.security.test.ts`: the new route, its host check, read-only, and `tab`
  parsing with a hostile value.
- `useTeamState.test.tsx`: the ref across a switch and a reconnect, and `popstate`.
- `Sessions.test.tsx`, `TeamSelect.test.tsx`, `App.test.tsx`: sections, search, filter, keys,
  copy and quoting, the states above, and navigation in and out.
- Browser, last: the repro script passes, then dashboard to a live session, back, and into an
  ended one, on fake sessions and a spare port. `plugin/dist` is rebuilt first.
- The README's switcher paragraph describes the new behaviour and the page.

## Out of scope

- Starting `claude --resume` from the browser; deleting or renaming sessions; searching message
  text.
- With a tab loaded directly on `/sessions`, `/team8-ai:console` opens no second tab, because
  one already counts as open. It prints the session's link.
