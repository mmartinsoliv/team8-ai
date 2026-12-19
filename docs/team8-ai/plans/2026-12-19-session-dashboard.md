# Session Dashboard Implementation Plan

> **For agentic workers:** this plan is executed by agents that `team8-ai:run` dispatches from the shared task list. Read your own task section. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Picking a session moves the tab that picked it, and `/sessions` lists every session on the machine, live and ended, with a click to open any of them.

**Architecture:** Each tab sends a per-load id on `/stream` and on the select POST; the server retags that one client and puts it on the main hub, leaving the other tabs alone. Ended sessions come from a new `GET /api/sessions` built on `transcriptMeta`; live ones keep coming from the frame. On the client one `switchTo` in `useTeamState`, shared through a context, serves the picker, the empty states and the new page.

**Tech Stack:** TypeScript, Node 22, React 19, vitest (jsdom and `@testing-library/react` for `src/web`), Playwright for the last check. No new dependencies.

**Spec:** `docs/team8-ai/specs/2026-12-19-session-dashboard-design.md`

## Global Constraints

- Gate for every task: `npx vitest run <your test files>` and `npx tsc --noEmit` clean. The last task runs the whole suite.
- `tab` must match `/^[A-Za-z0-9_-]+$/` and is ignored when it does not.
- The tab that clicks moves; every other tagged tab stays on its session, read-only.
- A failed or refused switch retags nothing.
- The frame carries live rows only. Ended sessions are fetched from `GET /api/sessions`.
- The console starts no process; resuming is a copied command.
- The `⌘K` picker stays live-only.
- Never touch the console on port 4823 or the real `~/.claude`; tests use temporary homes and port 0.
- UI copy is lower-case English, as in the rest of the console. Colours and radii come from the existing CSS variables.
- Do not edit `plugin/dist` by hand, and do not bump the plugin version: CI does.
- `docs/team8-ai/` is git-ignored but tracked: add files there with `git add -f <path>`.
- Commit after every task, by path. End the message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File Structure

- `src/server/stream.ts` — a client is a record (`session`, `tab`), and a tab can be retagged.
- `src/server/http.ts` — parses `tab`; serves `GET /api/sessions`.
- `src/server/index.ts` — the switch claims the tab; a secondary's frame names itself; `transcriptMeta` gains prompt facts; `listPast`.
- `src/shared/domain.ts` — `PastSession`.
- `src/web/state/useSwitch.ts` (new) — `SwitchContext`: `switchTo` and `openSessions`.
- `src/web/state/useTeamState.ts` — tab id, route ref, `switchTo`, the `/sessions` page state, `popstate`.
- `src/web/views/sessions-list.ts` (new) — pure: order, match, folders, resume command, age.
- `src/web/views/Sessions.tsx` (new) — the page.
- `src/web/chrome/TeamSelect.tsx`, `src/web/chrome/Bar.tsx`, `src/web/App.tsx` — the shared switch, the two ways in, and mounting the page.
- `README.md`, `plugin/commands/console.md`, `plugin/bin/console-open.sh`, `plugin/dist` — described and rebuilt last.

---

### Task 1: The switch moves the tab that asked

**Files:**
- Modify: `src/server/stream.ts`
- Modify: `src/server/http.ts` (the `selectSession` dep, the `/stream` route, the select block)
- Modify: `src/server/index.ts` (`openSecondary`, `showing`, `rehome`, `retarget`, `retargetSession`, `moveTo`, `selectSession`, the follower's `moveTo` call)
- Test: `src/server/stream.test.ts`, `src/server/http.test.ts`, `src/server/index.wiring.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `GET /stream?session=<id>&tab=<tab>`; `POST /api/select-session/<id>` with body `{ tab?: string }`, answers unchanged. `StreamClient = { session?: string; tab?: string }` and `StreamHub.retag(tab: string, session: string): boolean` from `src/server/stream.ts`.

`index.wiring.test.ts` already holds one uncommitted test, "moves the tab that switched: a lone /s/<A> tab shows B once B is selected". Step 1 replaces it.

- [ ] **Step 1: Write the failing tests**

In `src/server/index.wiring.test.ts`, replace the `selectSession` helper and add `openTab` below it:

```ts
function selectSession(url: string, sessionId: string, tab?: string): Promise<Response> {
  return fetch(`${url}/api/select-session/${sessionId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(tab ? { tab } : {}),
  });
}

/** A browser tab: one open stream, read frame by frame. */
async function openTab(url: string, session: string, tab: string) {
  const abort = new AbortController();
  const res = await fetch(`${url}/stream?session=${session}&tab=${tab}`, { signal: abort.signal });
  const reader = res.body!.getReader();
  const carry = { buf: '' };
  let last = (await nextFrame(reader, carry)).state;
  return {
    first: last,
    close: () => abort.abort(),
    /** The first frame `want` accepts, or the last one seen when none comes in time. */
    async until(want: (s: TeamState) => boolean, timeoutMs = 5000): Promise<TeamState> {
      const deadline = Date.now() + timeoutMs;
      while (!want(last)) {
        const left = deadline - Date.now();
        const next = left > 0
          ? await Promise.race([nextFrame(reader, carry), new Promise<null>((r) => setTimeout(() => r(null), left))])
          : null;
        if (!next) return last;
        last = next.state;
      }
      return last;
    },
  };
}
```

Replace the uncommitted test with these, in the same place:

```ts
  it(
    'moves the tab that switched, and leaves the other tab on its session, read-only',
    async () => {
      home = await layout();
      const url = await boot(home);
      const one = await openTab(url, LEAD_SESSION, 'tab-one');
      const two = await openTab(url, LEAD_SESSION, 'tab-two');
      try {
        expect(one.first.teamName).toBe(TEAM);
        expect((await selectSession(url, LEAD_SESSION_B, 'tab-one')).status).toBe(200);

        const moved = await one.until((s) => s.teamName === TEAM_B && s.switching === false);
        expect(moved.teamName).toBe(TEAM_B);
        expect(moved.readOnly).toBe(false);

        const stayed = await two.until((s) => s.readOnly);
        expect(stayed.readOnly).toBe(true);
        expect(stayed.teamName).toBe(TEAM);
        expect(stayed.watching).toEqual({ kind: 'session', id: LEAD_SESSION });
      } finally {
        one.close();
        two.close();
      }
    },
    20_000,
  );

  it(
    'moves a read-only tab to the session the console already shows',
    async () => {
      home = await layout();
      await writeLiveSidecars(home, process.cwd());
      const url = await boot(home);
      await sessionsOf(url);
      const main = await openTab(url, LEAD_SESSION, 'tab-main');
      const side = await openTab(url, LEAD_SESSION_B, 'tab-side');
      try {
        expect(side.first.readOnly).toBe(true);
        // Its own row is the current one, not the main console's.
        expect(side.first.sessions?.filter((r) => r.current).map((r) => r.id)).toEqual([LEAD_SESSION_B]);

        const res = await selectSession(url, LEAD_SESSION, 'tab-side');
        expect(await res.json()).toMatchObject({ ok: true, changed: false });
        const moved = await side.until((s) => !s.readOnly);
        expect(moved.readOnly).toBe(false);
        expect(moved.teamName).toBe(TEAM);
      } finally {
        main.close();
        side.close();
      }
    },
    20_000,
  );

  it(
    'leaves the tab where it was when the session does not exist',
    async () => {
      home = await layout();
      const url = await boot(home);
      const tab = await openTab(url, LEAD_SESSION, 'tab-one');
      try {
        expect((await selectSession(url, 'deadbeef-0000-0000-0000-000000000000', 'tab-one')).status).toBe(404);
        const seen = await tab.until((s) => s.teamName !== TEAM, 800);
        expect(seen.teamName).toBe(TEAM);
        expect(seen.readOnly).toBe(false);
      } finally {
        tab.close();
      }
    },
    20_000,
  );
```

In the describe that holds "opening /s/<session> for the re-keyed team already on screen changes nothing", move that test's fixture (everything from `const dir = await emptyHome();` to the last `writeFile`) into a helper in the same describe, returning `dir`, and call it from the old test:

```ts
  /** A team whose config names a lead id no session carries; only a sidecar ties it to SOLO_SESSION. */
  async function rekeyedHome(): Promise<string> {
    const dir = await emptyHome();
    await writeTeamConfig(dir, 'rekeyed-team', 'fresh-id-nobody-has', 'probe-rk');
    const subagents = path.join(dir, 'projects', SLUG, SOLO_SESSION, 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(
      path.join(subagents, 'agent-aprobe-rk-0123456789abcdef.meta.json'),
      JSON.stringify({
        agentType: 'probe-rk',
        description: 'a re-keyed teammate',
        name: 'probe-rk',
        spawnDepth: 0,
        model: 'claude-opus-5',
        taskKind: 'in_process_teammate',
        teamName: 'rekeyed-team',
        color: 'green',
      } satisfies Sidecar),
    );
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`), '');
    await fs.writeFile(
      path.join(dir, 'sessions', `${process.pid}.json`),
      JSON.stringify({ sessionId: SOLO_SESSION, pid: process.pid, cwd: process.cwd() }),
    );
    return dir;
  }

  it("keeps a tab on a re-keyed team's session on the main stream through a switch to it", async () => {
    const dir = await rekeyedHome();
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', OTHER], null);
    const tab = await openTab(url, OTHER, 'tab-one');
    try {
      expect((await selectSession(url, SOLO_SESSION, 'tab-one')).status).toBe(200);
      const moved = await tab.until((s) => s.teamName === 'rekeyed-team' && s.switching === false);
      expect(moved.teamName).toBe('rekeyed-team');
      expect(moved.readOnly).toBe(false);

      // A dropped tab asks for the session id, not the config's lead id.
      const again = await openTab(url, SOLO_SESSION, 'tab-two');
      expect(again.first.readOnly).toBe(false);
      again.close();
    } finally {
      tab.close();
    }
  }, 20_000);
```

In `src/server/stream.test.ts`, update the existing test to the client record and add a retag test:

```ts
  a.subscribe(tagged.as, { session: 'other-session', tab: 't1' });
  a.subscribe(bare.as);
  expect(a.clients).toBe(2);

  const released = a.release((who) => who.session === undefined);
  expect(released.map((r) => r.who)).toEqual([{ session: 'other-session', tab: 't1' }]);
  expect(a.clients).toBe(1);

  b.adopt(released[0].res, released[0].who);
```

```ts
it('retags the one client a tab id names, and says when there is none', () => {
  const hub = createStream(() => state('alpha'), 10);
  const one = client();
  const two = client();
  hub.subscribe(one.as, { session: 'a', tab: 't1' });
  hub.subscribe(two.as, { session: 'a', tab: 't2' });
  expect(hub.retag('t1', 'b')).toBe(true);
  expect(hub.retag('nobody', 'b')).toBe(false);
  expect(hub.release((who) => who.session === 'b').map((r) => r.who)).toEqual([{ session: 'a', tab: 't2' }]);
  hub.close();
});
```

In `src/server/http.test.ts`, add `let sessionTabs: (string | undefined)[];`, reset it with the other recorders in `boot`, record the second argument in the `selectSession` stub, and add beside "acks a session select":

```ts
  it('hands the tab id over with a session select, and drops one that is not a safe segment', async () => {
    const { server, url } = await boot(false);
    try {
      const id = 'b5129c7b-1f0a-4a2e-9b3c-6d5e4f3a2b1c';
      await post(`${url}/api/select-session/${id}`, { tab: 'tab-1' });
      await post(`${url}/api/select-session/${id}`, { tab: '../../etc' });
      await post(`${url}/api/select-session/${id}`, { tab: 7 });
      await post(`${url}/api/select-session/${id}`);
      expect(sessionTabs).toEqual(['tab-1', undefined, undefined, undefined]);
    } finally {
      await shutdown(server);
    }
  });
```

The stub becomes:

```ts
    selectSession: (sessionId: string, tab?: string) => {
      sessionCalls.push(sessionId);
      sessionTabs.push(tab);
      return Promise.resolve(sessionOutcome(sessionId));
    },
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/server/stream.test.ts src/server/http.test.ts src/server/index.wiring.test.ts`
Expected: FAIL. `hub.retag is not a function`; `sessionTabs` is all `undefined`; "moves the tab that switched" receives `session-98b0b4a7`; "moves a read-only tab" stays `readOnly: true`.

- [ ] **Step 3: Give the stream a client record**

In `src/server/stream.ts`, replace the interface and the four uses of the tag:

```ts
/** Who is on the other end: the session a `/s/<id>` tab asked for, and the id the tab gave itself. */
export interface StreamClient {
  session?: string;
  tab?: string;
}

export interface StreamHub {
  subscribe(res: ServerResponse, who?: StreamClient): void;
  /** Hands back the clients `keep` refuses, still open, for another hub to adopt. */
  release(keep: (who: StreamClient) => boolean): { res: ServerResponse; who: StreamClient }[];
  /** Takes over a client whose headers another hub already sent. */
  adopt(res: ServerResponse, who?: StreamClient): void;
  /** Points the tab's client at another session. False when the tab is not on this hub. */
  retag(tab: string, session: string): boolean;
  publish(): void;
  close(): void;
  readonly clients: number;
}
```

`clients` becomes `new Map<ServerResponse, StreamClient>()`; `subscribe(res, who = {})` and `adopt(res, who = {})` end with `clients.set(res, who)`; and:

```ts
    release(keep) {
      const out: { res: ServerResponse; who: StreamClient }[] = [];
      for (const [res, who] of clients) {
        if (keep(who)) continue;
        clients.delete(res);
        out.push({ res, who });
      }
      return out;
    },

    retag(tab, session) {
      for (const [res, who] of clients) {
        if (who.tab !== tab) continue;
        clients.set(res, { ...who, session });
        return true;
      }
      return false;
    },
```

- [ ] **Step 4: Parse the tab id**

In `src/server/http.ts`, change the dep to `selectSession?: (sessionId: string, tab?: string) => Promise<SelectTeamOutcome>;` and add below `decodeSegment`:

```ts
/** The id a tab gave itself. Anything else is no id at all, never an error. */
const tabId = (raw: unknown): string | undefined =>
  typeof raw === 'string' && SAFE_SEGMENT.test(raw) ? raw : undefined;
```

In `GET /stream`, replace `target.subscribe(res, session ?? undefined);` with:

```ts
          const tab = tabId(url.searchParams.get('tab'));
          target.subscribe(res, { ...(session ? { session } : {}), ...(tab ? { tab } : {}) });
```

In the select block, read the body only for a session select:

```ts
        const selectSession = deps.selectSession;
        const select =
          selectMatch && deps.selectTeam
            ? { raw: selectMatch[1], key: 'team', run: deps.selectTeam }
            : sessionMatch && selectSession
              ? {
                  raw: sessionMatch[1],
                  key: 'session',
                  run: async (id: string) => selectSession(id, tabId((await readBody(req)).tab)),
                }
              : null;
```

- [ ] **Step 5: Claim the tab when the switch lands**

In `src/server/index.ts`, in `openSecondary`'s `snapshot`, replace `watching,` and the `sessions` line:

```ts
        // Its own session, not the main console's: the tab writes its URL and
        // marks its picker row from these.
        watching: { kind: 'session', id: sessionId },
        leadReachable: false,
        ...(liveRows
          ? { sessions: liveRows.map((r) => ({ ...r, current: r.id === sessionId || (team !== undefined && r.team === team.name) })) }
          : {}),
```

`team` there is what `teamOfSession` returns; if its empty value is `null`, test `!!team` instead.

Replace `showing` and `rehome`:

```ts
  const showing = (sessionId: string): boolean =>
    sessionId === leadSessionId ||
    sessionId === currentSession ||
    // A re-keyed team's config names a lead id no tab ever asks for.
    (watching.kind === 'session' && watching.id === sessionId);
```

```ts
  /** Puts the tab that asked for `sessionId` on the main hub, wherever it was reading from. */
  const claimTab = async (tab: string, sessionId: string): Promise<void> => {
    if (hub.retag(tab, sessionId)) return;
    for (const pending of [...secondaries.values()]) {
      const sec = await pending.catch(() => null);
      const [mine] = sec?.hub.release((who) => who.tab !== tab) ?? [];
      if (!mine) continue;
      hub.adopt(mine.res, { session: sessionId, tab });
      return;
    }
  };
  /**
   * After the console moved to `target`: the tab that asked comes along, the
   * tabs on another session leave the main hub for a secondary of their own,
   * and the tabs that were reading `target` as a secondary join the main hub,
   * controls and all. Clients are handed over on their open sockets, so no tab
   * reconnects and none can race the move by asking for the console back.
   * `asked` is the id the operator picked, which for a re-keyed team is not the
   * lead id its config carries.
   */
  const rehome = async (target: string, asked = target, tab?: string): Promise<void> => {
    // First, or the tab that asked is released with the ones that did not.
    if (tab) await claimTab(tab, asked);
    const strays = hub.release((who) => who.session === undefined || who.session === target || who.session === asked);
    for (const id of new Set([target, asked])) {
      const promoted = secondaries.get(id);
      if (!promoted) continue;
      secondaries.delete(id);
      const sec = await promoted.catch(() => null);
      if (!sec) continue;
      for (const { res, who } of sec.hub.release(() => false)) hub.adopt(res, who);
      sec.close();
    }
    for (const { res, who } of strays) {
      const sec = who.session === undefined ? null : await secondaryFor(who.session).catch(() => null);
      if (sec) sec.hub.adopt(res, who);
      else res.end();
    }
  };
```

Thread the two values through:

- `retarget(team: string, lead: string, asked?: string, tab?: string)`, ending in `await rehome(lead, asked, tab);`
- `retargetSession(sessionId: string, tab?: string)`, ending in `await rehome(sessionId, sessionId, tab);`
- `moveTo`:

```ts
  const moveTo = (target: Target, asked?: string, tab?: string): Promise<void> =>
    'team' in target ? retarget(target.team, target.lead, asked, tab) : retargetSession(target.session, tab);
```

- `selectSession = async (sessionId: string, tab?: string)`, whose last lines before `finally` become:

```ts
      // Rebuilding what is already on screen would blank it for a whole sweep,
      // but the tab that asked may still be reading another session.
      if (shows(target)) {
        if (tab) await claimTab(tab, sessionId);
        return { ok: true, changed: false };
      }
      await moveTo(target, sessionId, tab);
      return { ok: true, changed: true };
```

- in `followRealTeam`: `await moveTo(target, asked.kind === 'session' ? asked.id : undefined);`

- [ ] **Step 6: Run the tests and the type check**

Run: `npx vitest run src/server/stream.test.ts src/server/http.test.ts src/server/http.security.test.ts src/server/index.wiring.test.ts src/server/console-scripts.test.ts && npx tsc --noEmit`
Expected: PASS, including the existing "gives a second tab its own read-only stream".

- [ ] **Step 7: Commit**

```bash
git add src/server/stream.ts src/server/stream.test.ts src/server/http.ts src/server/http.test.ts src/server/index.ts src/server/index.wiring.test.ts
git commit -m "fix(server): move the tab that switched sessions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: List ended sessions

**Files:**
- Modify: `src/shared/domain.ts` (after `SessionRow`)
- Modify: `src/server/index.ts` (`TranscriptFacts`, `transcriptMeta`, new `listPast` after `listLive`, the handler deps)
- Modify: `src/server/http.ts` (`listPast` dep, `GET /api/sessions`)
- Test: `src/server/index.test.ts`, `src/server/http.test.ts`, `src/server/http.security.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `GET /api/sessions` → `{ sessions: PastSession[] }`; `PastSession` from `src/shared/domain.ts`; `listPast(projectsRoot: string, sessionsRoot: string): Promise<PastSession[]>`.

- [ ] **Step 1: Write the failing tests**

In `src/server/index.test.ts`, import `listPast` from `./index` and add:

```ts
describe('listPast', () => {
  const CWD = '/Users/x/code/app';
  const SLUG = '-Users-x-code-app';
  const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const line = (o: object) => `${JSON.stringify({ cwd: CWD, entrypoint: 'cli', ...o })}\n`;
  const user = (content: unknown, extra: object = {}) => line({ type: 'user', message: { role: 'user', content }, ...extra });
  const projects = () => path.join(dir, 'projects');
  const sessions = () => path.join(dir, 'sessions');

  async function transcript(n: number, body: string, minutesAgo = n): Promise<string> {
    const file = path.join(projects(), SLUG, `${id(n)}.jsonl`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
    const at = new Date(1_800_000_000_000 - minutesAgo * 60_000);
    await fs.utimes(file, at, at);
    return file;
  }

  it('names a session by its title, else its first prompt, else its first command, else its id', async () => {
    await transcript(1, user('do the thing') + line({ type: 'custom-title', customTitle: 'renamed' }));
    await transcript(2, user('<local-command-caveat>x</local-command-caveat>', { isMeta: true }) + user(`fix   the\nswitch ${'y'.repeat(100)}`));
    await transcript(3, user([{ type: 'text', text: '<command-name>/usage</command-name>' }]));
    await transcript(4, user([{ type: 'image' }]));

    const rows = await listPast(projects(), sessions());
    expect(rows.map((r) => r.id)).toEqual([id(1), id(2), id(3), id(4)]);
    expect(rows[0].title).toBe('renamed');
    expect(rows[1].title).toMatch(/^fix the switch y+…$/);
    expect(rows[1].title).toHaveLength(80);
    expect(rows[2].title).toBe('/usage');
    expect(rows[3].title).toBe('session-aaaaaaaa');
    expect(rows[0]).toMatchObject({ folder: CWD, resumeFrom: CWD, endedAt: 1_800_000_000_000 - 60_000 });
    expect(rows[0]).not.toHaveProperty('subagents');
  });

  it('leaves out live sessions, sdk runs and transcripts nobody spoke in', async () => {
    await transcript(1, user('still running'));
    await transcript(2, user('a brief').replaceAll('"entrypoint":"cli"', '"entrypoint":"sdk-cli"'));
    await transcript(3, line({ type: 'system' }));
    await transcript(4, user('ended'));
    await fs.writeFile(path.join(projects(), SLUG, 'notes.jsonl'), user('not a session'));
    await fs.mkdir(sessions(), { recursive: true });
    await fs.writeFile(
      path.join(sessions(), `${process.pid}.json`),
      JSON.stringify({ sessionId: id(1), pid: process.pid, cwd: CWD }),
    );
    expect((await listPast(projects(), sessions())).map((r) => r.id)).toEqual([id(4)]);
  });

  it('resumes from where the session started, read off the head when the tail has moved away', async () => {
    let body = user('start here');
    const moved = JSON.stringify({ type: 'assistant', cwd: '/Users/x/code/other', gitBranch: 'feat/y', pad: 'x'.repeat(300) });
    while (Buffer.byteLength(body) < TAIL_WINDOW * 2) body += `${moved}\n`;
    await transcript(1, body);
    const [row] = await listPast(projects(), sessions());
    expect(row).toMatchObject({ title: 'start here', folder: '/Users/x/code/other', resumeFrom: CWD, branch: 'feat/y' });
  });

  it('counts subagents, and drops an unreadable transcript without dropping the list', async () => {
    await transcript(1, user('with helpers'));
    const subagents = path.join(projects(), SLUG, id(1), 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(path.join(subagents, 'agent-a1.jsonl'), '');
    await fs.mkdir(path.join(projects(), SLUG, `${id(2)}.jsonl`)); // a directory where a file should be
    const rows = await listPast(projects(), sessions());
    expect(rows).toHaveLength(1);
    expect(rows[0].subagents).toBe(1);
  });

  it('is empty when there is no projects directory', async () => {
    expect(await listPast(path.join(dir, 'nope'), sessions())).toEqual([]);
  });
});
```

In `src/server/http.test.ts`, add `let pastSessions: () => Promise<PastSession[]>;` (type from `../shared/domain`), set it to `() => Promise.resolve([])` in `boot`, pass `listPast: () => pastSessions()` to `createHttpServer`, and add:

```ts
describe('GET /api/sessions', () => {
  const row: PastSession = {
    id: 'b5129c7b-1f0a-4a2e-9b3c-6d5e4f3a2b1c',
    title: 'ended',
    folder: '/repo',
    resumeFrom: '/repo',
    endedAt: 1,
  };

  it('serves the ended sessions, read-only included', async () => {
    const { server, url } = await boot(true);
    pastSessions = () => Promise.resolve([row]);
    try {
      const res = await fetch(`${url}/api/sessions`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ sessions: [row] });
    } finally {
      await shutdown(server);
    }
  });

  it('answers 500 when the listing throws', async () => {
    const { server, url } = await boot(false);
    pastSessions = () => Promise.reject(new Error('boom'));
    try {
      expect((await fetch(`${url}/api/sessions`)).status).toBe(500);
    } finally {
      await shutdown(server);
    }
  });
});
```

In `src/server/http.security.test.ts`, pass `listPast: () => Promise.resolve([])` in `boot` and add, using `http.request` because `fetch` will not send a foreign `Host`:

```ts
  it('refuses the session listing to a foreign Host', async () => {
    const { server, url } = await boot();
    try {
      const status = await new Promise<number | undefined>((resolve, reject) => {
        http
          .get(`${url}/api/sessions`, { headers: { host: 'evil.example' } }, (res) => {
            res.resume();
            resolve(res.statusCode);
          })
          .on('error', reject);
      });
      expect(status).toBe(403);
    } finally {
      await shutdown(server);
    }
  });
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/server/index.test.ts src/server/http.test.ts src/server/http.security.test.ts`
Expected: FAIL. `listPast is not a function`; `GET /api/sessions` answers 404. The foreign-Host case passes already, since that check runs before routing.

- [ ] **Step 3: Add the type**

In `src/shared/domain.ts`, after `SessionRow`:

```ts
/**
 * A session whose process is gone, read off its transcript for `/sessions`.
 * Fetched from `GET /api/sessions`, never carried on the frame.
 */
export interface PastSession {
  id: string;
  /** Custom title, else AI title, else the first prompt, else the first command, else `session-<8>`. */
  title: string;
  /** Where it last worked, as on {@link SessionRow}. */
  folder: string;
  /** Where it started: `claude --resume` looks a session up by this folder. */
  resumeFrom: string;
  branch?: string;
  mode?: DecidedMode;
  /** Absent, never zero. */
  subagents?: number;
  /** The transcript's last write, in ms. */
  endedAt: number;
}
```

- [ ] **Step 4: Read the first prompt with the rest of the transcript's facts**

In `src/server/index.ts`, add `prompt?: string; command?: string; spoke?: boolean;` to `TranscriptFacts` and the same three to `transcriptMeta`'s return type and return value. Above `TAIL_WINDOW` add:

```ts
const PROMPT_LENGTH = 80;

/**
 * What the operator first asked, for a session nothing ever titled, the way
 * /resume names it. Claude Code's own wrappers (`<command-name>`, caveats) all
 * open with a tag, so those are not prompts; the first command is kept for a
 * session that was only ever commands. `spoke` is the marker alone, so one
 * record too big for the window still counts as somebody having spoken.
 */
function firstAsk(buf: Buffer): { prompt?: string; command?: string; spoke: boolean } {
  const marker = '"type":"user"';
  let command: string | undefined;
  let spoke = false;
  for (const line of buf.toString('utf8').split('\n')) {
    if (!line.includes(marker)) continue;
    spoke = true;
    let record: { type?: unknown; isMeta?: unknown; toolUseResult?: unknown; message?: { content?: unknown } };
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.type !== 'user' || record.isMeta || record.toolUseResult !== undefined) continue;
    const content = record.message?.content;
    const text = Array.isArray(content)
      ? (content as { type?: unknown; text?: unknown }[]).find((b) => b?.type === 'text')?.text
      : content;
    if (typeof text !== 'string' || text.trim() === '') continue;
    if (!text.trimStart().startsWith('<')) {
      const flat = text.replace(/\s+/g, ' ').trim();
      return { prompt: flat.length > PROMPT_LENGTH ? `${flat.slice(0, PROMPT_LENGTH - 1)}…` : flat, command, spoke };
    }
    command ??= /<command-name>([^<]+)</.exec(text)?.[1].trim();
  }
  return { command, spoke };
}
```

In `transcriptMeta`, declare this beside `facts`:

```ts
  // Once a prompt is found nothing later can change it, so a live session's
  // appends are never searched again.
  const learnAsk = (buf: Buffer) => {
    if (facts.prompt) return;
    const ask = firstAsk(buf);
    facts.prompt = ask.prompt;
    facts.command ??= ask.command;
    facts.spoke = facts.spoke || ask.spoke;
  };
```

In the branch that reads `head`, after `facts.entrypoint = firstEntrypoint(head);`:

```ts
        learnAsk(head);
        // The tail of a session that moved never names the folder it is filed
        // under; its first records do. A newer match below still wins.
        facts.cwd = lastCwds(head, path.basename(path.dirname(file))).filedUnder;
```

After `whole` is computed, add `if (!first || offset === 0) learnAsk(whole);` and, so a file whose only user record sits in the tail still counts, `facts.spoke = facts.spoke || whole.includes('"type":"user"');`.

`offset` is advanced past the partial record when the window landed mid-file, so `offset === 0` still means "read from the top" here.

- [ ] **Step 5: List the ended sessions**

In `src/server/index.ts`, after `listLive` (add `PastSession` to the domain type import):

```ts
const TRANSCRIPT_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

/**
 * Every session on the machine whose process is gone, newest first, for
 * `/sessions`. Asked for by a page, never by the follower: it stats every
 * transcript there is. Their facts are remembered by `transcriptMeta`, so only
 * the first call reads them.
 */
export async function listPast(projectsRoot: string, sessionsRoot: string): Promise<PastSession[]> {
  const { live } = await readSessions(sessionsRoot);
  const entriesOf = async (dir: string): Promise<string[]> => {
    try {
      return await fs.readdir(dir);
    } catch {
      return [];
    }
  };
  const rows: PastSession[] = [];
  for (const slug of await entriesOf(projectsRoot)) {
    for (const entry of await entriesOf(path.join(projectsRoot, slug))) {
      const id = TRANSCRIPT_FILE.exec(entry)?.[1];
      if (!id || live.has(id)) continue;
      const file = path.join(projectsRoot, slug, entry);
      try {
        const st = await fs.stat(file);
        if (!st.isFile()) continue;
        const meta = await transcriptMeta(file);
        const folder = meta.lastCwd ?? meta.cwd;
        // `claude -p` and SDK runs are left out by /resume too, and a window
        // opened and closed without a word has nothing to go back to.
        if (meta.entrypoint === 'sdk-cli' || !meta.spoke || !folder) continue;
        const subagents = await subagentCountOf(path.join(projectsRoot, slug, id));
        rows.push({
          id,
          title: meta.title ?? meta.prompt ?? meta.command ?? `session-${id.slice(0, 8)}`,
          folder,
          resumeFrom: meta.cwd ?? folder,
          endedAt: st.mtimeMs,
          ...(meta.branch ? { branch: meta.branch } : {}),
          ...(meta.mode ? { mode: meta.mode } : {}),
          ...(subagents > 0 ? { subagents } : {}),
        });
      } catch (err) {
        // Deleted or locked under us: one row less, never an empty page.
        logError(`list ${id}`, err);
      }
    }
  }
  return rows.sort((a, b) => b.endedAt - a.endedAt);
}
```

In the handler deps, beside `selectSession,` add `listPast: () => listPast(projectsRoot, sessionsRoot),`.

- [ ] **Step 6: Serve it**

In `src/server/http.ts`, add to `HttpDeps` (with the type import):

```ts
  /** Every ended session on the machine, newest first, for the `/sessions` page. */
  listPast?: () => Promise<PastSession[]>;
```

and directly above the "Every other non-API GET is the built web bundle" block:

```ts
        if (method === 'GET' && route === '/api/sessions' && deps.listPast) {
          json(res, 200, { sessions: await deps.listPast() });
          return;
        }
```

A throw reaches the handler's existing catch, which answers 500.

- [ ] **Step 7: Run the tests and the type check**

Run: `npx vitest run src/server/index.test.ts src/server/http.test.ts src/server/http.security.test.ts src/server/index.wiring.test.ts && npx tsc --noEmit`
Expected: PASS, including the existing `transcriptMeta` cases.

- [ ] **Step 8: Commit**

```bash
git add src/shared/domain.ts src/server/index.ts src/server/index.test.ts src/server/http.ts src/server/http.test.ts src/server/http.security.test.ts
git commit -m "feat(server): list ended sessions at GET /api/sessions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: One switch on the client

**Files:**
- Create: `src/web/state/useSwitch.ts`
- Modify: `src/web/state/useTeamState.ts`
- Modify: `src/web/chrome/TeamSelect.tsx` (`select`)
- Modify: `src/web/App.tsx` (provider, the two `onSwitchTo`)
- Test: `src/web/state/useTeamState.test.tsx`, `src/web/chrome/TeamSelect.test.tsx`, `src/web/App.test.tsx`

**Interfaces:**
- Consumes: Task 1's `tab` on the stream and on the POST.
- Produces: `SwitchOutcome = 'ok' | 'gone' | 'failed'`, `SwitchContext`, `useSwitch(): { switchTo(id: string): Promise<SwitchOutcome>; openSessions(): void }` from `src/web/state/useSwitch.ts`; `TeamStateStore` gains `page: 'console' | 'sessions'`, `switchTo`, `openSessions(): void`, `closeSessions(): void`.

- [ ] **Step 1: Write the failing tests**

In `src/web/state/useTeamState.test.tsx`, change the two exact-URL assertions, since the stream URL now always carries a tab id:

```ts
    expect(MockEventSource.last().url).toMatch(/^\/stream\?session=abc12345&tab=[a-z0-9]+$/);
```
```ts
  expect(MockEventSource.last().url).toMatch(/^\/stream\?tab=[a-z0-9]+$/);
```

and add at the end (`waitFor` joins the `@testing-library/react` import):

```ts
describe('switching sessions', () => {
  const streamed = () => new URLSearchParams(MockEventSource.last().url.split('?')[1]);
  const frame = (id: string, extra: Partial<TeamState> = {}): TeamState => ({
    ...sampleTeamState(), switching: false, watching: { kind: 'session', id }, ...extra,
  });
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/s/session-a?view=wall');
  });

  it('names its own tab on the switch, and pushes the new session', async () => {
    const { result } = renderHook(() => useTeamState());
    act(() => MockEventSource.last().emit('snapshot', frame('session-a')));
    const before = window.history.length;

    await act(async () => expect(await result.current.switchTo('session-b')).toBe('ok'));

    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe('/api/select-session/session-b');
    expect(JSON.parse(String(init.body))).toEqual({ tab: streamed().get('tab') });
    expect(window.location.pathname).toBe('/s/session-b');
    expect(window.history.length).toBe(before + 1);
  });

  it('does not touch the URL for a frame that beats the ack, or Back would skip the old session', async () => {
    let ack: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => { ack = r; }));
    window.history.replaceState(null, '', '/');
    const { result } = renderHook(() => useTeamState());
    act(() => MockEventSource.last().emit('snapshot', frame('session-a')));
    expect(window.location.pathname).toBe('/s/session-a');

    let outcome: Promise<unknown> = Promise.resolve();
    act(() => { outcome = result.current.switchTo('session-b'); });
    act(() => MockEventSource.last().emit('state', frame('session-b')));
    expect(window.location.pathname).toBe('/s/session-a');

    await act(async () => { ack(new Response('{}', { status: 200 })); await outcome; });
    expect(window.location.pathname).toBe('/s/session-b');
  });

  it('reports a refusal and stays put', async () => {
    const { result } = renderHook(() => useTeamState());
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }));
    await act(async () => expect(await result.current.switchTo('session-b')).toBe('gone'));
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 409 }));
    await act(async () => expect(await result.current.switchTo('session-b')).toBe('failed'));
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await act(async () => expect(await result.current.switchTo('session-b')).toBe('failed'));
    expect(window.location.pathname).toBe('/s/session-a');
  });

  it('reconnects to the session on screen, not the one the page loaded on', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTeamState());
    expect(streamed().get('session')).toBe('session-a');
    await act(async () => { await result.current.switchTo('session-b'); });
    act(() => MockEventSource.last().emitError());
    act(() => { vi.advanceTimersByTime(500); });
    expect(MockEventSource.instances).toHaveLength(2);
    expect(streamed().get('session')).toBe('session-b');
  });

  it('follows Back to another session, and restores the URL when that one is gone', async () => {
    const { result } = renderHook(() => useTeamState());
    act(() => MockEventSource.last().emit('snapshot', frame('session-a')));
    await act(async () => { await result.current.switchTo('session-b'); });
    fetchMock.mockClear();

    window.history.replaceState(null, '', '/s/session-a');
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/select-session/session-a');
    expect(window.location.pathname).toBe('/s/session-a');

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }));
    window.history.replaceState(null, '', '/s/session-z');
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    await waitFor(() => expect(window.location.pathname).toBe('/s/session-a'));
  });

  it('opens the sessions page, leaves the URL alone there, and returns once the picked session lands', async () => {
    const { result } = renderHook(() => useTeamState());
    act(() => MockEventSource.last().emit('snapshot', frame('session-a')));
    act(() => result.current.openSessions());
    expect(result.current.page).toBe('sessions');
    act(() => MockEventSource.last().emit('state', frame('session-a', { teamName: 'other' })));
    expect(window.location.pathname).toBe('/sessions');

    await act(async () => { await result.current.switchTo('session-b'); });
    expect(result.current.page).toBe('sessions');
    act(() => MockEventSource.last().emit('state', frame('session-b', { switching: true })));
    expect(result.current.page).toBe('sessions');
    act(() => MockEventSource.last().emit('state', frame('session-b')));
    expect(result.current.page).toBe('console');
    expect(window.location.pathname).toBe('/s/session-b');
  });

  it('starts on the sessions page from its URL, and closing it goes back to the session', () => {
    window.history.replaceState(null, '', '/sessions');
    const { result } = renderHook(() => useTeamState());
    expect(result.current.page).toBe('sessions');
    act(() => MockEventSource.last().emit('snapshot', frame('session-a')));
    expect(window.location.pathname).toBe('/sessions');
    act(() => result.current.closeSessions());
    expect(result.current.page).toBe('console');
    expect(window.location.pathname).toBe('/s/session-a');
  });
});
```

In `src/web/chrome/TeamSelect.test.tsx`: delete the `SELECT` constant and the `pushState` spy with their uses; import `SwitchContext`; and give the harness a switch:

```tsx
let switchTo: Mock<(id: string) => Promise<SwitchOutcome>>; // Mock from vitest
const openSessions = vi.fn();
// in beforeEach:
switchTo = vi.fn((_id: string) => Promise.resolve<SwitchOutcome>('ok'));
// in Harness, around WatchContext.Provider:
<SwitchContext.Provider value={{ switchTo, openSessions }}>…</SwitchContext.Provider>
```

Assertions on `fetchMock` + `SELECT(id)` become `expect(switchTo).toHaveBeenCalledWith(id)`. The status-code cases drive the mock's outcome instead: a 404 becomes `switchTo.mockResolvedValueOnce('gone')`, any other failure `mockResolvedValueOnce('failed')`. The "rewrites the URL on 200" case becomes:

```tsx
it('switches any row through the shared switch, marking it meanwhile', () => {
  renderSelect();
  fireEvent.click(screen.getByText('session-b5129c7b'));
  expect(switchTo).toHaveBeenCalledWith(B5);
  const row = screen.getByText('session-b5129c7b').closest('[role="option"]') as HTMLElement;
  expect(within(row).getByTestId('team-mark')).toHaveTextContent('switching…');
});
```

In `src/web/App.test.tsx`, the "lists the other live sessions on the machine and switches to one on click" assertion becomes:

```tsx
  const [path, init] = fetchMock.mock.calls.at(-1)!;
  expect(path).toBe(`/api/select-session/${B5}`);
  expect(JSON.parse(String(init?.body))).toEqual({ tab: expect.any(String) });
```

The auto-resume and announce cases keep `POST` with body `{}`: those name no tab.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/web/state/useTeamState.test.tsx src/web/chrome/TeamSelect.test.tsx src/web/App.test.tsx`
Expected: FAIL. `useSwitch` cannot be resolved; `result.current.switchTo is not a function`.

- [ ] **Step 3: Create the context**

`src/web/state/useSwitch.ts`:

```ts
import { createContext, useContext } from 'react';

/** `gone`: the server knows no such session. `failed`: anything else, a switch already running included. */
export type SwitchOutcome = 'ok' | 'gone' | 'failed';

/**
 * The one way this tab moves to another session, and the way to the page that
 * lists them all. A context for the reason WatchContext is one: the picker and
 * the header sit under two different shells that have no use for either.
 */
export interface SwitchState {
  switchTo(id: string): Promise<SwitchOutcome>;
  openSessions(): void;
}

// Inert outside a Provider, for components rendered standalone in tests.
export const SwitchContext = createContext<SwitchState>({
  switchTo: () => Promise.resolve('failed'),
  openSessions: () => {},
});

export function useSwitch(): SwitchState {
  return useContext(SwitchContext);
}
```

- [ ] **Step 4: Move the switch into `useTeamState`**

In `src/web/state/useTeamState.ts`, import `postJson` from `../api` and `type SwitchOutcome` from `./useSwitch`, and add to `TeamStateStore`:

```ts
  /** `sessions` while `/sessions` is open; the console behind it keeps streaming. */
  page: 'console' | 'sessions';
  /** Moves this tab, and only this tab, to another session. */
  switchTo(id: string): Promise<SwitchOutcome>;
  openSessions(): void;
  closeSessions(): void;
```

Beside `readSessionRoute`:

```ts
export const SESSIONS_PATH = '/sessions';

// Not crypto.randomUUID: it only has to differ between the tabs open on one console.
const newTabId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

function pushPath(path: string): void {
  try {
    window.history.pushState(null, '', path);
  } catch {
    // The switch has landed on the server either way.
  }
}
```

In the hook, after the `initial` state:

```ts
  const [tab] = useState(newTabId);
  // The session this tab's stream asks for: what a reconnect has to return to.
  // Null for a bare tab, which follows the console wherever it goes.
  const route = useRef(initial.sessionRoute);
  const [page, setPage] = useState<'console' | 'sessions'>(() =>
    window.location.pathname === SESSIONS_PATH ? 'sessions' : 'console',
  );
  // The session picked on the sessions page, until a frame shows it.
  const [arriving, setArriving] = useState<string | null>(null);
  // A frame can beat the ack that lets `switchTo` push, and a URL rewritten in
  // between would replace the history entry Back has to return to.
  const inFlight = useRef(false);
  const [urlTick, setUrlTick] = useState(0);
```

In `connect`:

```ts
      const query = new URLSearchParams();
      if (route.current) query.set('session', route.current);
      query.set('tab', tab);
      const es = new EventSource(`${url}?${query.toString()}`);
```

and the effect's dependencies become `[url, tab]`.

Replace the URL effect with:

```ts
  // A watched session is what a reload must land back on: a re-keyed team's
  // lead id belongs to no session, so /s/<lead> would open nothing.
  const lead = (state?.watching?.kind === 'session' ? state.watching.id : state?.leadSessionId) ?? null;
  const leadNow = useRef(lead);
  leadNow.current = lead;
  useEffect(() => {
    if (page === 'sessions' || inFlight.current) return;
    writeUrlState(view, agent, team, run, route.current ?? lead);
  }, [view, agent, team, run, lead, page, urlTick]);

  const move = useCallback(async (id: string, push: boolean): Promise<SwitchOutcome> => {
    inFlight.current = true;
    try {
      const res = await postJson(`/api/select-session/${encodeURIComponent(id)}`, { tab });
      if (!res.ok) return res.status === 404 ? 'gone' : 'failed';
      route.current = id;
      setArriving(id);
      if (push) pushPath(`/s/${encodeURIComponent(id)}${window.location.search}`);
      return 'ok';
    } catch {
      return 'failed';
    } finally {
      inFlight.current = false;
      setUrlTick((n) => n + 1);
    }
  }, [tab]);

  const switchTo = useCallback((id: string) => move(id, true), [move]);

  // The ack comes before the frame, so the sessions page stays up until the
  // console behind it shows what was picked.
  useEffect(() => {
    if (arriving === null || !state || state.switching) return;
    if (state.watching?.kind !== 'session' || state.watching.id !== arriving) return;
    setArriving(null);
    setPage('console');
  }, [arriving, state]);

  const openSessions = useCallback(() => {
    pushPath(SESSIONS_PATH);
    setPage('sessions');
  }, []);

  const closeSessions = useCallback(() => {
    const id = route.current ?? leadNow.current;
    pushPath(id ? `/s/${encodeURIComponent(id)}` : '/');
    setPage('console');
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname === SESSIONS_PATH) {
        setPage('sessions');
        return;
      }
      setPage('console');
      const shown = route.current ?? leadNow.current;
      const id = readSessionRoute(window.location.pathname);
      // `move` ends by rewriting the URL from `route`, which on a refusal still
      // names the session on screen.
      if (id && id !== shown) void move(id, false);
      else setUrlTick((n) => n + 1);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [move]);
```

Return `page`, `switchTo`, `openSessions` and `closeSessions` with the rest.

- [ ] **Step 5: Use it in the picker and in the app**

In `src/web/chrome/TeamSelect.tsx`, drop the `postJson` import, add `const { switchTo } = useSwitch();`, and end `select` with:

```ts
    setMark({ kind: 'switching', id: row.id, ...(row.team ? { team: row.team } : {}) });
    void switchTo(row.id).then((outcome) => {
      if (outcome !== 'ok') setMark({ kind: outcome, id: row.id });
    });
```

In `src/web/App.tsx`, build the context value beside `watchState`:

```ts
  const switchState = useMemo(
    () => ({ switchTo: store.switchTo, openSessions: store.openSessions }),
    [store.switchTo, store.openSessions],
  );
```

Wrap both shells (the workflow one and the team one) in `<SwitchContext.Provider value={switchState}>`, directly inside `WatchContext.Provider`. Both `onSwitchTo` props become `onSwitchTo={(id) => void store.switchTo(id)}`.

- [ ] **Step 6: Run the tests and the type check**

Run: `npx vitest run src/web && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/web/state/useSwitch.ts src/web/state/useTeamState.ts src/web/state/useTeamState.test.tsx src/web/chrome/TeamSelect.tsx src/web/chrome/TeamSelect.test.tsx src/web/App.tsx src/web/App.test.tsx
git commit -m "fix(web): switch the tab through one shared path

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: The sessions page

**Files:**
- Create: `src/web/views/sessions-list.ts`
- Create: `src/web/views/Sessions.tsx`
- Test: `src/web/views/sessions-list.test.ts`, `src/web/views/Sessions.test.tsx`

**Interfaces:**
- Consumes: `PastSession` (Task 2); `SwitchOutcome`, `useSwitch` (Task 3).
- Produces: `Sessions({ live, here, now, appearance, build, onLeave }: SessionsProps)`.

- [ ] **Step 1: Write the failing test for the list helpers**

`src/web/views/sessions-list.test.ts`:

```ts
import { expect, it } from 'vitest';
import type { PastSession, SessionRow } from '../../shared/domain';
import { ago, foldersAcross, liveOrder, matches, resumeCommand } from './sessions-list';

const live = (over: Partial<SessionRow>): SessionRow => ({
  id: 'l1', title: 'live', members: 1, folder: '/code/octo', busy: false, current: false, ...over,
});
const past = (over: Partial<PastSession>): PastSession => ({
  id: 'p1', title: 'past', folder: '/code/octo', resumeFrom: '/code/octo', endedAt: 0, ...over,
});

it('puts the sessions waiting on the operator first, then the busy ones, then by title', () => {
  const rows = [
    live({ id: '1', title: 'b idle' }),
    live({ id: '2', title: 'a idle' }),
    live({ id: '3', title: 'busy', busy: true }),
    live({ id: '4', title: 'waiting', needsYou: true }),
  ];
  expect([...rows].sort(liveOrder).map((r) => r.id)).toEqual(['4', '3', '2', '1']);
});

it('matches title, folder and branch, ignoring case', () => {
  const row = past({ title: 'Fix Switch', folder: '/code/octo', branch: 'feat/Login' });
  expect(matches(row, 'switch')).toBe(true);
  expect(matches(row, 'OCTO')).toBe(true);
  expect(matches(row, 'login')).toBe(true);
  expect(matches(row, '  ')).toBe(true);
  expect(matches(row, 'nope')).toBe(false);
});

it('lists every folder once, by name', () => {
  expect(foldersAcross([live({ folder: '/code/octo' })], [past({ folder: '/code/hatch' }), past({})]))
    .toEqual(['/code/hatch', '/code/octo']);
});

it('quotes the folder for a POSIX shell', () => {
  expect(resumeCommand(past({ id: 'x', resumeFrom: "/code/it's here" })))
    .toBe("cd '/code/it'\\''s here' && claude --resume x");
});

it('says how long ago in one unit', () => {
  const min = 60_000;
  expect(ago(20_000)).toBe('just now');
  expect(ago(5 * min)).toBe('5m ago');
  expect(ago(3 * 60 * min)).toBe('3h ago');
  expect(ago(26 * 60 * min)).toBe('1d ago');
  expect(ago(-5)).toBe('just now');
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run src/web/views/sessions-list.test.ts`
Expected: FAIL, `./sessions-list` cannot be resolved.

- [ ] **Step 3: Write the helpers**

`src/web/views/sessions-list.ts`:

```ts
import type { PastSession, SessionRow } from '../../shared/domain';
import { byRow } from '../chrome/TeamSelect';

/** Waiting on the operator first, then the picker's own order. */
export function liveOrder(a: SessionRow, b: SessionRow): number {
  return Number(b.needsYou ?? false) - Number(a.needsYou ?? false) || byRow(a, b);
}

export function matches(row: { title: string; folder: string; branch?: string }, query: string): boolean {
  const q = query.trim().toLowerCase();
  return [row.title, row.folder, row.branch ?? ''].some((field) => field.toLowerCase().includes(q));
}

export const folderName = (path: string): string => path.split('/').filter(Boolean).pop() ?? path;

export function foldersAcross(live: readonly SessionRow[], past: readonly PastSession[]): string[] {
  return [...new Set([...live, ...past].map((r) => r.folder))].sort(
    (a, b) => folderName(a).localeCompare(folderName(b)) || a.localeCompare(b),
  );
}

/** `claude --resume` finds a session only from the folder it started in. */
export function resumeCommand(row: PastSession): string {
  return `cd '${row.resumeFrom.replaceAll("'", `'\\''`)}' && claude --resume ${row.id}`;
}

export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
```

Run: `npx vitest run src/web/views/sessions-list.test.ts`
Expected: PASS.

- [ ] **Step 4: Write the failing test for the page**

`src/web/views/Sessions.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { PastSession } from '../../shared/domain';
import { useSettings } from '../state/useSettings';
import { SwitchContext, type SwitchOutcome } from '../state/useSwitch';
import { FIXTURE_NOW, sampleSessions } from '../test/state-fixture';
import { Sessions, type SessionsProps } from './Sessions';

const LIVE = sampleSessions();
const past = (n: number, over: Partial<PastSession> = {}): PastSession => ({
  id: `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`,
  title: `ended ${n}`,
  folder: '/Users/dev/code/octo',
  resumeFrom: '/Users/dev/code/octo',
  branch: 'main',
  endedAt: FIXTURE_NOW - n * 3_600_000,
  ...over,
});

let listing: PastSession[];
let fetchMock: Mock<() => Promise<Response>>;
let switchTo: Mock<(id: string) => Promise<SwitchOutcome>>;
let onLeave: Mock<() => void>;

beforeEach(() => {
  localStorage.clear();
  listing = [past(1), past(2, { title: 'hatch work', folder: '/Users/dev/code/hatch' })];
  fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ sessions: listing }), { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  switchTo = vi.fn((_id: string) => Promise.resolve<SwitchOutcome>('ok'));
  onLeave = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(over: Partial<SessionsProps> = {}) {
  const appearance = renderHook(() => useSettings(undefined)).result.current;
  const page = (extra: Partial<SessionsProps>) => (
    <SwitchContext.Provider value={{ switchTo, openSessions: vi.fn() }}>
      <Sessions live={LIVE} here={LIVE[0].id} now={FIXTURE_NOW} appearance={appearance} onLeave={onLeave} {...over} {...extra} />
    </SwitchContext.Provider>
  );
  const view = render(page({}));
  await waitFor(() => expect(screen.queryByText('reading sessions…')).toBeNull());
  return { rerender: (extra: Partial<SessionsProps>) => view.rerender(page(extra)) };
}

const titles = (section: string) =>
  within(screen.getByTestId(section)).queryAllByTestId('session-title').map((el) => el.textContent);

it('lists live sessions above ended ones, and marks the one on screen', async () => {
  await show();
  expect(titles('sessions-live')).toEqual(['agents-team-console-design', 'hatch api', 'session-b5129c7b']);
  expect(titles('sessions-ended')).toEqual(['ended 1', 'hatch work']);
  expect(screen.getAllByText('on screen')).toHaveLength(1);
  expect(within(screen.getByTestId('sessions-ended')).getByText('1h ago')).toBeInTheDocument();
});

it('never lists a live session as ended, and reads again when one ends', async () => {
  listing = [past(1), past(3, { id: LIVE[1].id, title: 'twice' })];
  const { rerender } = await show();
  expect(titles('sessions-ended')).toEqual(['ended 1']);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  rerender({ live: LIVE.map((r) => ({ ...r, busy: !r.busy })) });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  rerender({ live: LIVE.filter((r) => r.id !== LIVE[1].id) });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(titles('sessions-ended')).toEqual(['ended 1', 'twice']));
});

it('draws fifty ended rows at a time and searches all of them', async () => {
  listing = Array.from({ length: 120 }, (_, i) => past(i + 1));
  await show();
  expect(titles('sessions-ended')).toHaveLength(50);
  fireEvent.click(screen.getByRole('button', { name: 'show 50 more' }));
  expect(titles('sessions-ended')).toHaveLength(100);
  fireEvent.click(screen.getByRole('button', { name: 'show 20 more' }));
  expect(titles('sessions-ended')).toHaveLength(120);

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ENDED 117' } });
  expect(titles('sessions-ended')).toEqual(['ended 117']);
  expect(titles('sessions-live')).toEqual([]);
});

it('filters both sections by folder', async () => {
  await show();
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/Users/dev/code/hatch' } });
  expect(titles('sessions-live')).toEqual(['hatch api']);
  expect(titles('sessions-ended')).toEqual(['hatch work']);
});

it('says when nothing matches', async () => {
  await show();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
  expect(screen.getByText('nothing matches "zzz"')).toBeInTheDocument();
});

it('switches on a click, and says why when it cannot', async () => {
  switchTo.mockResolvedValueOnce('gone');
  await show();
  const row = screen.getByText('ended 1').closest('[role="option"]') as HTMLElement;
  fireEvent.click(row);
  expect(switchTo).toHaveBeenCalledWith(listing[0].id);
  expect(row).toHaveTextContent('switching…');
  await waitFor(() => expect(row).toHaveTextContent('gone'));
});

it('walks both sections with the arrows and opens with enter', async () => {
  await show();
  for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: 'ArrowDown' });
  expect(screen.getByText('ended 1').closest('[role="option"]')).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(window, { key: 'Enter' });
  expect(switchTo).toHaveBeenCalledWith(listing[0].id);
});

it('opens a new tab with cmd-enter', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  await show();
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(open).toHaveBeenCalledWith(`/s/${LIVE[0].id}`, '_blank');
  expect(switchTo).not.toHaveBeenCalled();
});

it('focuses the search with slash; escape clears it, then leaves', async () => {
  await show();
  const search = screen.getByRole('searchbox');
  fireEvent.keyDown(window, { key: '/' });
  expect(search).toHaveFocus();
  fireEvent.change(search, { target: { value: 'hatch' } });
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(search).toHaveValue('');
  expect(onLeave).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(onLeave).toHaveBeenCalledTimes(1);
});

it('copies the resume command without opening the session', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  await show();
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'copy resume' })[0]); });
  expect(writeText).toHaveBeenCalledWith(`cd '/Users/dev/code/octo' && claude --resume ${listing[0].id}`);
  expect(screen.getByRole('button', { name: 'copied' })).toBeInTheDocument();
  expect(switchTo).not.toHaveBeenCalled();
});

it('shows the command when the clipboard refuses', async () => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
  await show();
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'copy resume' })[0]); });
  expect(screen.getByRole('textbox', { name: 'resume command' })).toHaveValue(
    `cd '/Users/dev/code/octo' && claude --resume ${listing[0].id}`,
  );
});

it('keeps the live rows when the listing fails, and retries', async () => {
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
  await show();
  expect(titles('sessions-live')).toHaveLength(3);
  expect(screen.getByText('could not read ended sessions')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'retry' }));
  await waitFor(() => expect(titles('sessions-ended')).toHaveLength(2));
});

it('says when nothing is live', async () => {
  await show({ live: [], here: null });
  expect(screen.getByText('nothing live on this machine')).toBeInTheDocument();
});
```

- [ ] **Step 5: Run it and see it fail**

Run: `npx vitest run src/web/views/Sessions.test.tsx`
Expected: FAIL, `./Sessions` cannot be resolved.

- [ ] **Step 6: Write the page**

`src/web/views/Sessions.tsx`:

```tsx
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { BuildInfo, PastSession, SessionRow } from '../../shared/domain';
import { BuildChip } from '../chrome/Bar';
import { ConfigMenu } from '../chrome/ConfigMenu';
import { Logo } from '../chrome/Logo';
import { shortPath } from '../format';
import type { SettingsStore } from '../state/useSettings';
import { useSwitch, type SwitchOutcome } from '../state/useSwitch';
import { ago, folderName, foldersAcross, liveOrder, matches, resumeCommand } from './sessions-list';

const PAGE = 50;
const COPIED_MS = 2000;

const CELL: CSSProperties = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const ROW: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '12px minmax(0, 2.4fr) minmax(0, 1fr) minmax(0, 1.2fr) 88px 96px',
  alignItems: 'baseline',
  columnGap: 12,
  padding: '7px 10px',
  borderRadius: 'var(--radius-sm)',
  cursor: 'pointer',
  fontSize: 11.5,
};
const QUIET: CSSProperties = { color: 'var(--color-neutral-600)', fontSize: 11 };
const CONTROL: CSSProperties = {
  height: 26,
  padding: '0 9px',
  fontSize: 11.5,
  color: 'var(--color-text)',
  background: 'var(--color-bg)',
  border: '1px solid var(--color-neutral-800)',
  borderRadius: 'var(--radius-sm)',
};
const LINK: CSSProperties = { color: 'var(--color-accent-400)', fontSize: 11, cursor: 'pointer' };

type Past = { kind: 'pending' } | { kind: 'failed' } | { kind: 'ready'; rows: PastSession[] };
type Mark = { id: string; text: 'switching…' | 'gone' | 'switch failed' };
const REFUSED: Record<Exclude<SwitchOutcome, 'ok'>, Mark['text']> = { gone: 'gone', failed: 'switch failed' };

export interface SessionsProps {
  /** `state.sessions ?? []`: every live session, from the frame. */
  live: SessionRow[];
  /** The session this tab shows, live or ended. */
  here: string | null;
  now: number;
  appearance: SettingsStore;
  build?: BuildInfo;
  onLeave(): void;
}

/** Every session on the machine: the live ones off the frame, the ended ones fetched. */
export function Sessions({ live, here, now, appearance, build, onLeave }: SessionsProps) {
  const { switchTo } = useSwitch();
  const [past, setPast] = useState<Past>({ kind: 'pending' });
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [cursor, setCursor] = useState(0);
  const [mark, setMark] = useState<Mark | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Only the answer to the latest question counts: two sessions ending close
  // together must not let the older listing land last.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    let next: Past;
    try {
      const res = await fetch('/api/sessions');
      next = res.ok
        ? { kind: 'ready', rows: ((await res.json()) as { sessions: PastSession[] }).sessions }
        : { kind: 'failed' };
    } catch {
      next = { kind: 'failed' };
    }
    if (mine === asked.current) setPast(next);
  }, []);

  // Keyed on WHO is live, not on the rows: a session going busy changes no listing.
  const liveIds = live.map((r) => r.id).sort().join(' ');
  useEffect(() => {
    void load();
  }, [load, liveIds]);
  useEffect(() => () => { asked.current += 1; }, []);

  const ended = useMemo(() => {
    const running = new Set(liveIds.split(' '));
    return past.kind === 'ready' ? past.rows.filter((r) => !running.has(r.id)) : [];
  }, [past, liveIds]);
  const folders = useMemo(() => foldersAcross(live, ended), [live, ended]);
  const wanted = (r: SessionRow | PastSession) => (folder === '' || r.folder === folder) && matches(r, query);
  const liveRows = live.filter(wanted).sort(liveOrder);
  const endedRows = ended.filter(wanted);
  const drawn = endedRows.slice(0, limit);
  const ids = [...liveRows, ...drawn].map((r) => r.id);
  const at = Math.min(cursor, ids.length - 1);

  const open = useCallback(
    (id: string) => {
      if (mark?.text === 'switching…') return;
      setMark({ id, text: 'switching…' });
      // On `ok` the page goes away once the frame shows the session.
      void switchTo(id).then((outcome) => {
        if (outcome !== 'ok') setMark({ id, text: REFUSED[outcome] });
      });
    },
    [mark, switchTo],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.altKey) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      // A button, the folder select and the config menu answer their own keys.
      if (configOpen || target?.closest('button, select, [data-own-keys]')) return;
      if (e.key === 'ArrowDown') setCursor(Math.min(ids.length - 1, at + 1));
      else if (e.key === 'ArrowUp') setCursor(Math.max(0, at - 1));
      else if (e.key === 'Enter') {
        const id = ids[at];
        if (id === undefined) return;
        if (e.metaKey) window.open(`/s/${encodeURIComponent(id)}`, '_blank');
        else open(id);
      } else if (e.key === 'Escape') {
        if (query) setQuery('');
        else onLeave();
      } else if (e.key === '/' && target !== search.current) search.current?.focus();
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  function narrow(change: () => void) {
    change();
    setLimit(PAGE);
    setCursor(0);
  }

  function row(r: SessionRow | PastSession, dot: string, dotColor: string, state: ReactNode, action: ReactNode) {
    const isHere = r.id === here;
    const note = mark?.id === r.id ? mark.text : null;
    const selected = ids[at] === r.id;
    return (
      <div
        key={r.id}
        role="option"
        aria-selected={selected}
        onClick={() => open(r.id)}
        style={{
          ...ROW,
          background: selected ? 'var(--color-accent-900)' : 'transparent',
          boxShadow: selected ? 'inset 0 0 0 1px var(--color-accent-700)' : 'none',
        }}
      >
        <span aria-hidden="true" style={{ color: dotColor, fontSize: 10 }}>{dot}</span>
        <span data-testid="session-title" title={r.title} style={{ ...CELL, color: 'var(--color-text)' }}>{r.title}</span>
        <span title={shortPath(r.folder)} style={{ ...CELL, ...QUIET }}>{folderName(r.folder)}</span>
        <span title={r.branch} style={{ ...CELL, ...QUIET }}>{r.branch ?? ''}</span>
        <span style={{ ...CELL, ...QUIET }}>{state}</span>
        <span style={{ ...CELL, textAlign: 'right', fontSize: 11 }}>
          {note ? (
            <span role="status" style={{ color: note === 'switching…' ? 'var(--color-accent-300)' : 'var(--fail)' }}>{note}</span>
          ) : isHere ? (
            <span style={{ color: 'var(--color-accent-400)' }}>on screen</span>
          ) : action}
        </span>
      </div>
    );
  }

  const nothing = query.trim() !== '' && liveRows.length === 0 && endedRows.length === 0 && past.kind === 'ready';

  return (
    <div data-testid="sessions" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: 14, fontSize: 12.5,
          borderBottom: '1px solid var(--color-neutral-900)',
        }}
      >
        <button type="button" aria-label="back to the session" title="back to the session" onClick={onLeave} style={{ cursor: 'pointer' }}>
          <Logo size={20} />
        </button>
        <h1 style={{ margin: 0, fontSize: 12.5, fontWeight: 500, color: 'var(--color-text)' }}>sessions</h1>
        <span style={{ flex: 1 }} />
        <input
          ref={search}
          type="search"
          aria-label="search sessions"
          placeholder="search title, folder, branch"
          value={query}
          onChange={(e) => narrow(() => setQuery(e.target.value))}
          style={{ ...CONTROL, width: 280 }}
        />
        <select
          aria-label="folder"
          value={folder}
          onChange={(e) => narrow(() => setFolder(e.target.value))}
          style={{ ...CONTROL, maxWidth: 220 }}
        >
          <option value="">all folders</option>
          {folders.map((f) => (
            <option key={f} value={f}>{`${folderName(f)} · ${shortPath(f)}`}</option>
          ))}
        </select>
        {build && <BuildChip build={build} />}
        <ConfigMenu appearance={appearance} open={configOpen} onOpenChange={setConfigOpen} />
      </div>

      <div ref={list} role="listbox" aria-label="sessions" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 4px 24px' }}>
        {nothing && <p style={{ ...QUIET, padding: '0 10px' }}>{`nothing matches "${query.trim()}"`}</p>}

        <Section id="sessions-live" name="LIVE" count={liveRows.length}>
          {live.length === 0 && <p style={{ ...QUIET, margin: 0, padding: '4px 10px' }}>nothing live on this machine</p>}
          {liveRows.map((r) =>
            row(
              r,
              r.busy ? '●' : '○',
              r.busy ? 'var(--color-accent-400)' : 'var(--color-neutral-600)',
              <span style={r.needsYou ? { color: 'var(--color-accent-400)' } : undefined}>
                {r.needsYou ? 'needs you' : r.busy ? 'working' : 'at prompt'}
              </span>,
              null,
            ),
          )}
        </Section>

        <Section id="sessions-ended" name="ENDED" count={past.kind === 'ready' ? endedRows.length : undefined}>
          {past.kind === 'pending' && <p style={{ ...QUIET, margin: 0, padding: '4px 10px' }}>reading sessions…</p>}
          {past.kind === 'failed' && (
            <p style={{ ...QUIET, margin: 0, padding: '4px 10px', display: 'flex', gap: 10 }}>
              <span>could not read ended sessions</span>
              <button type="button" onClick={() => void load()} style={LINK}>retry</button>
            </p>
          )}
          {drawn.map((r) => row(r, '·', 'var(--color-neutral-700)', ago(now - r.endedAt), <CopyResume command={resumeCommand(r)} />))}
          {endedRows.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} style={{ ...LINK, padding: '8px 10px' }}>
              {`show ${Math.min(PAGE, endedRows.length - limit)} more`}
            </button>
          )}
        </Section>
      </div>
    </div>
  );
}

function Section({ id, name, count, children }: { id: string; name: string; count?: number; children: ReactNode }) {
  return (
    <section data-testid={id} style={{ marginBottom: 22 }}>
      <h2 style={{ margin: '0 0 6px', padding: '0 10px', fontSize: 9.5, fontWeight: 500, letterSpacing: '.12em', color: 'var(--color-neutral-600)' }}>
        {count === undefined ? name : `${name} · ${count}`}
      </h2>
      {children}
    </section>
  );
}

/** Copies, or, where the browser refuses, shows the command selected so it can be copied by hand. */
function CopyResume({ command }: { command: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'refused'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  if (state === 'refused') {
    return (
      <input
        readOnly
        autoFocus
        data-own-keys
        aria-label="resume command"
        value={command}
        onClick={(e) => e.stopPropagation()}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setState('idle')}
        style={{ ...CONTROL, width: '100%', height: 20, fontSize: 10.5 }}
      />
    );
  }
  return (
    <button
      type="button"
      title={command}
      onClick={(e) => {
        e.stopPropagation();
        // `clipboard` is missing altogether on an origin the browser does not trust.
        Promise.resolve()
          .then(() => navigator.clipboard.writeText(command))
          .then(() => setState('copied'), () => setState('refused'));
      }}
      style={LINK}
    >
      {state === 'copied' ? 'copied' : 'copy resume'}
    </button>
  );
}
```

- [ ] **Step 7: Run the tests and the type check**

Run: `npx vitest run src/web/views/Sessions.test.tsx src/web/views/sessions-list.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/web/views/sessions-list.ts src/web/views/sessions-list.test.ts src/web/views/Sessions.tsx src/web/views/Sessions.test.tsx
git commit -m "feat(web): add the sessions page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Ways in and out of the page

**Files:**
- Modify: `src/web/App.tsx`
- Modify: `src/web/chrome/Bar.tsx` (the wordmark)
- Modify: `src/web/chrome/TeamSelect.tsx` (the footer)
- Test: `src/web/App.test.tsx`, `src/web/chrome/StatusBar.test.tsx`, `src/web/chrome/TeamSelect.test.tsx`

**Interfaces:**
- Consumes: `Sessions` (Task 4); `store.page`, `openSessions`, `closeSessions` (Task 3).
- Produces: the `/sessions` route in the running app.

- [ ] **Step 1: Write the failing tests**

In `src/web/App.test.tsx`, add:

```tsx
// ————— the sessions page —————

/** Answers the listing with one ended session, and every POST with an ack. */
function stubListing() {
  const ended = {
    id: 'eeeeeeee-0000-4000-8000-000000000001', title: 'ended one',
    folder: '/Users/dev/code/octo', resumeFrom: '/Users/dev/code/octo', endedAt: FIXTURE_NOW,
  };
  const fetchMock = vi.fn((path: string, _init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(path === '/api/sessions' ? { sessions: [ended] } : {}), { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  return { ended, fetchMock };
}

it('opens the sessions page from the logo, and lands on the session picked there', async () => {
  const { ended } = stubListing();
  render(<App />);
  act(() => MockEventSource.last().emit('snapshot', sampleTeamState()));
  fireEvent.click(screen.getByRole('button', { name: 'all sessions' }));
  expect(window.location.pathname).toBe('/sessions');
  expect(screen.queryByTestId('wall')).toBeNull();

  await act(async () => { fireEvent.click(await screen.findByText('ended one')); });
  expect(screen.getByTestId('sessions')).toBeTruthy();
  act(() => MockEventSource.last().emit('state', {
    ...sampleTeamState(), switching: false, watching: { kind: 'session', id: ended.id },
  }));
  expect(screen.queryByTestId('sessions')).toBeNull();
  expect(window.location.pathname).toBe(`/s/${ended.id}`);
});

it('opens on /sessions from the URL without moving the console', async () => {
  window.history.replaceState(null, '', '/sessions');
  const { fetchMock } = stubListing();
  render(<App />);
  act(() => MockEventSource.last().emit('snapshot', quietCurrentState()));
  await screen.findByText('ended one');
  expect(selects(fetchMock)).toEqual([]);
});

it('leaves the console keys unbound on the sessions page', async () => {
  const { fetchMock } = stubListing();
  render(<App />);
  act(() => MockEventSource.last().emit('snapshot', sampleTeamState()));
  fireEvent.keyDown(document.body, { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('button', { name: 'all sessions' }));
  await screen.findByText('ended one');
  fireEvent.keyDown(document.body, { key: 'x' });
  fireEvent.keyDown(document.body, { key: 't' });
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByTestId('sessions')).toBeNull();
  expect(screen.queryByRole('listbox', { name: 'teams' })).toBeNull();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/sessions']);
});
```

`selects` takes `ReturnType<typeof stubFetch>`; `stubListing`'s mock has the same shape.

In `src/web/chrome/StatusBar.test.tsx`, in "renders the mark and the team name", add:

```tsx
  expect(screen.getByRole('button', { name: 'all sessions' })).toBe(screen.getByTestId('bar-wordmark'));
  expect(screen.getByTestId('team-trigger')).toHaveAccessibleName('team8-ai session-98b0b4a7');
```

If that file does not import `@testing-library/jest-dom/vitest`, import it. If the trigger's expected name differs because the fixture carries a `sessionName`, use the text `team-trigger-name` holds.

In `src/web/chrome/TeamSelect.test.tsx`, add:

```tsx
it('leads to the page with every session from its footer', () => {
  const { onOpenChange } = renderSelect();
  fireEvent.click(screen.getByRole('button', { name: 'all sessions' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(openSessions).toHaveBeenCalledTimes(1);
});
```

with `openSessions.mockClear()` in `beforeEach`.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/web/App.test.tsx src/web/chrome/StatusBar.test.tsx src/web/chrome/TeamSelect.test.tsx`
Expected: FAIL, no button named "all sessions"; on `/sessions` the wall is drawn and the bare-open auto-resume posts a select.

- [ ] **Step 3: Make the logo the way in**

In `src/web/chrome/Bar.tsx`, import `useSwitch`, read `const { openSessions } = useSwitch();` in `Bar`, and replace the wordmark `<span id="team-wordmark" …>` block. The id moves to the hidden word, so the picker trigger's name does not pick up the button's:

```tsx
      <button
        type="button"
        data-testid="bar-wordmark"
        aria-label="all sessions"
        title="all sessions"
        onClick={openSessions}
        style={{
          display: 'flex',
          alignItems: 'center',
          marginRight: 6,
          color: 'var(--color-accent)',
          ...METRIC,
        }}
      >
        <Logo size={20} />
        <span
          id="team-wordmark"
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            margin: -1,
            padding: 0,
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0,
          }}
        >
          {wordmark}
        </span>
      </button>
```

Keep the comment above it, and add that the mark leads to `/sessions`.

- [ ] **Step 4: Add the picker's link**

In `src/web/chrome/TeamSelect.tsx`, read `openSessions` from `useSwitch()` too, and in the footer, after the `⌘⏎ new tab` span:

```tsx
            <button
              type="button"
              onClick={() => {
                close();
                openSessions();
              }}
              style={{ flex: 'none', color: 'var(--color-accent-400)' }}
            >
              all sessions
            </button>
```

`onListKeyDown` sits on the panel, so `Enter` on this button would also open the cursor's row. Make its first line:

```ts
    if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest('button')) return;
```

- [ ] **Step 5: Mount the page**

In `src/web/App.tsx`, import `Sessions`. In the auto-resume effect, replace the guard:

```ts
    if (autoResumed.current || store.announcedTeam || store.sessionRoute || !state?.sessions) return;
    autoResumed.current = true;
    // Asked for the list, not for a session: whatever is picked there decides.
    if (store.page === 'sessions') return;
```

and add `store.page` to its dependencies. In `useKeyboard`, the last field becomes:

```ts
    suspended: store.page === 'sessions' || store.openDiff !== null || question !== null,
```

After the `if (!state)` return and before the workflow shell:

```tsx
  // Above both shells: the list is of every session, whatever mode the one on
  // screen is in. Its stream stays open behind the page.
  if (store.page === 'sessions') {
    return (
      <>
        <SwitchContext.Provider value={switchState}>
          <div className="console" style={appearance.vars} data-motion={appearance.settings.motion ? 'on' : 'off'}>
            <Sessions
              live={state.sessions ?? []}
              here={(state.watching?.kind === 'session' ? state.watching.id : state.sessions?.find((r) => r.current)?.id) ?? null}
              now={now}
              appearance={appearance}
              build={state.build}
              onLeave={store.closeSessions}
            />
          </div>
        </SwitchContext.Provider>
        {splash}
      </>
    );
  }
```

- [ ] **Step 6: Run the tests and the type check**

Run: `npx vitest run src/web && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/web/App.tsx src/web/App.test.tsx src/web/chrome/Bar.tsx src/web/chrome/StatusBar.test.tsx src/web/chrome/TeamSelect.tsx src/web/chrome/TeamSelect.test.tsx
git commit -m "feat(web): open the sessions page from the logo and the picker

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: Build, document and drive it in a browser

**Files:**
- Modify: `README.md`
- Modify: `plugin/commands/console.md`, `plugin/bin/console-open.sh` (its header comment)
- Modify: `plugin/dist/**` (by `npm run build` only)

**Interfaces:**
- Consumes: everything above.
- Produces: the shipped bundle.

- [ ] **Step 1: Say what changed in the docs**

In `README.md`, replace the sentence that starts "From there, the switcher in the header lists":

```markdown
From there, the switcher in the header lists every other live session on the
machine too, solo ones included, so you can hop to any of them without leaving
the browser. The logo opens `/sessions`: live sessions on top, ended ones below
by date, with search and a folder filter. Click one to open it, or copy the
command that resumes an ended one in your terminal.
```

and, in the paragraph about `/s/<session id>`, replace from "A tab on that URL always shows" to the end of the paragraph:

```markdown
A tab on that URL shows that session: the first one open holds the console, and
a tab opened on another session reads along read-only. Picking a session moves
the tab you picked it in and hands it the console; tabs on other sessions stay
where they are. A tab on the bare URL follows whatever the console shows until
you pick a session in it.
```

In `plugin/commands/console.md`, the first bullet becomes:

```markdown
- a console already running the same or a newer build switches to this session;
  tabs open on another session stay on it, read-only;
```

and the last one:

```markdown
- with no tab left on the console, it opens one in the browser.
```

In `plugin/bin/console-open.sh`, change the header comment only:

```sh
# A ready console of the same or a newer build is switched to the session;
# tabs open on another session stay on it, read-only. A missing console, or an
# older one, is replaced by this session's build, started on the session. With
# no tab left on the console, one is opened. The last line printed is the
# session's URL.
```

- [ ] **Step 2: Run the whole gate**

Run: `npx tsc --noEmit && npx vitest run`
Expected: PASS, every file.

- [ ] **Step 3: Rebuild the bundle**

Run: `npm run build`
Expected: exit 0; `git status --short plugin/dist` lists the server bundle, `index.html` and the hashed web assets.

- [ ] **Step 4: Drive it in a browser**

Write this to the session's scratchpad as `dashboard.cjs`. It starts its own server on a free port over a temporary home, so it never touches port 4823 or the real `~/.claude`.

```js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs'), path = require('path'), os = require('os');
const repo = process.argv[2], out = __dirname;
const A = 'aaaaaaaa-1111-4111-8111-111111111111', B = 'bbbbbbbb-2222-4222-8222-222222222222', C = 'cccccccc-3333-4333-8333-333333333333';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-'));
const work = path.join(home, 'work');
const slug = work.replace(/[^a-zA-Z0-9]/g, '-');
for (const d of ['work', 'teams', 'tasks', 'sessions', `projects/${slug}`]) fs.mkdirSync(path.join(home, d), { recursive: true });
const kids = [];
const rec = (id, o) => `${JSON.stringify({ sessionId: id, cwd: work, entrypoint: 'cli', timestamp: new Date().toISOString(), ...o })}\n`;
for (const [id, name, live] of [[A, 'Session A', true], [B, 'Session B', true], [C, 'Session C', false]]) {
  fs.writeFileSync(path.join(home, 'projects', slug, `${id}.jsonl`),
    rec(id, { type: 'user', uuid: `u-${id}`, message: { role: 'user', content: `prompt of ${name}` } }) +
    rec(id, { type: 'assistant', uuid: `a-${id}`, message: { id: `m-${id}`, role: 'assistant', model: 'claude-opus-5', content: [{ type: 'text', text: `text of ${name}` }], usage: { input_tokens: 1, output_tokens: 1 } } }));
  if (!live) continue;
  const kid = spawn('sleep', ['300']);
  kids.push(kid);
  fs.writeFileSync(path.join(home, 'sessions', `${kid.pid}.json`), JSON.stringify({ pid: kid.pid, sessionId: id, name, cwd: work, status: 'idle' }));
}
(async () => {
  const server = spawn('node', [path.join(repo, 'plugin/dist/server/index.js'), '--claude-home', home, '--session', A, '--port', '0'], { cwd: work });
  kids.push(server);
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let log = '';
      const read = (d) => { log += d; const m = /http:\/\/127\.0\.0\.1:\d+/.exec(log); if (m) resolve(m[0]); };
      server.stdout.on('data', read);
      server.stderr.on('data', read);
      server.on('exit', (code) => reject(new Error(`server exited ${code}\n${log}`)));
    });
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: out } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const shows = async (name, id) => {
      await page.getByText(`text of ${name}`).waitFor({ timeout: 10000 });
      await page.waitForURL((u) => u.pathname === `/s/${id}`, { timeout: 5000 });
      console.log('shows', name);
    };
    const option = (name) => page.getByRole('option').filter({ hasText: name });

    await page.goto(`${url}/s/${A}?view=wall`);
    await shows('Session A', A);
    await page.waitForFunction(() => !document.querySelector('[data-testid="splash"]'), null, { timeout: 15000 });

    // The bug: a tab on /s/A picks B in the picker.
    await page.keyboard.press('Meta+k');
    await option('Session B').click();
    await shows('Session B', B);
    await page.goBack();
    await shows('Session A', A);

    // The dashboard: to a live session, back, and into an ended one.
    await page.getByRole('button', { name: 'all sessions' }).click();
    await option('prompt of Session C').waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(out, 'dashboard.png') });
    await option('Session B').click();
    await shows('Session B', B);
    await page.goBack();
    await page.getByTestId('sessions').waitFor({ timeout: 5000 });
    await option('prompt of Session C').click();
    await shows('Session C', C);

    // Two tabs on two sessions: a pick in one leaves the other alone.
    const other = await context.newPage();
    await other.goto(`${url}/s/${A}?view=wall`);
    await other.getByText('text of Session A').waitFor({ timeout: 10000 });
    await page.keyboard.press('Meta+k');
    await option('Session B').click();
    await shows('Session B', B);
    assert.equal(await other.getByText('text of Session A').count(), 1);
    assert.equal(new URL(other.url()).pathname, `/s/${A}`);

    // Narrow: nothing on the page may scroll sideways.
    await page.goto(`${url}/sessions`);
    await page.setViewportSize({ width: 900, height: 700 });
    await option('prompt of Session C').waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(out, 'dashboard-narrow.png') });
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS');
  } finally {
    if (browser) await browser.close();
    for (const kid of kids) kid.kill();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
```

If no element carries `data-testid="splash"`, use the attribute `src/web/chrome/Splash.tsx` puts on its root.

Run: `NODE_PATH="$PWD/node_modules" node <scratchpad>/dashboard.cjs "$PWD"`
Expected: `shows Session B`, `shows Session A`, … and `PASS`. Open `dashboard.png` and `dashboard-narrow.png` and look at them: aligned columns, no clipped header, `on screen` on one row. A failure here is a bug in the task that owns the behaviour; fix it there with a test before going on, then repeat Steps 2 to 4.

- [ ] **Step 5: Commit**

```bash
git add README.md plugin/commands/console.md plugin/bin/console-open.sh plugin/dist
git commit -m "build: ship the sessions page and the fixed switch

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
