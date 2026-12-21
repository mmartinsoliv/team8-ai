import { describe, it, expect, afterEach, vi } from 'vitest';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentNameFrom } from './harness/claude/hooks';
import { agentOfTranscript, TAIL_POLL_MS } from './harness/claude/files';
import { FOLLOW_INTERVAL_MS, IDLE_EXIT_TICKS, folderOfShown } from './index';
import { FAKE_AGENT, fakeRecord } from './harness/fake.testkit';
import type { SessionRow, TeamState } from '../shared/domain';
import type { Sidecar } from '../shared/roster';

const FIXTURES = path.resolve(process.cwd(), 'fixtures');
const ENTRY = fileURLToPath(new URL('./index.ts', import.meta.url));
const FAKE_ENTRY = fileURLToPath(new URL('./harness/fake-server.testkit.ts', import.meta.url));
const TSX = fileURLToPath(new URL('../../node_modules/.bin/tsx', import.meta.url));
// A folder that never exists, so no test reads this machine's own ~/.cursor.
const NO_CURSOR = path.join(os.tmpdir(), 'team8-ai-tests-no-cursor-home');

const TEAM = 'session-98b0b4a7';
const LEAD_SESSION = '98b0b4a7-3206-455b-aaf6-a5a81ad1e283';
// Claude Code's slug of the spawned server's cwd, which `boot()` inherits from
// this process — not a fixed string, so the fixture's project dir is where a
// session started in this checkout would write, wherever it is checked out.
const SLUG = process.cwd().replace(/[^a-zA-Z0-9]/g, '-');
const AGENT = 'probe-alpha';
const SPAWN_ID = `a${AGENT}-84fd551b27de6433`;

// The second team the selector switches to. Its teammate name appears in no
// other team's roster, so "nothing of A survives" is decidable by name alone.
const TEAM_B = 'session-b5129c7b';
const LEAD_SESSION_B = 'b5129c7b-1f0a-4a2e-9b3c-6d5e4f3a2b1c';
const AGENT_B = 'probe-delta';
const SPAWN_ID_B = `a${AGENT_B}-babf58016882bc72`;
// A third, so two racing selects can name different teams.
const TEAM_C = 'session-cccc3333';
const LEAD_SESSION_C = 'cccc3333-2b1a-4c3d-8e7f-1a2b3c4d5e6f';
const B_LINE = "team B's own line";
// A session that never formed a team: no teams/<name> of its own, only a
// project directory. Its id is deliberately unlike a team directory name.
const SOLO_SESSION = '8f2a1c00-9d4e-4f1b-8a77-0c2e6b5d4a31';
const SOLO_LINE = 'the solo session speaking';
const SOLO_TITLE = 'the solo session, by name';

/**
 * How long after the hook the drained line is allowed to take. It has to stay
 * well under TAIL_POLL_MS, because the poll would deliver the same line on its
 * own and a deadline anywhere near it would pass with the drain unwired —
 * which is exactly the regression this file exists to catch. Measured: 6ms
 * with the drain, 247ms (the next poll tick) without it.
 */
const HOOK_DEADLINE_MS = 120;

let child: ChildProcess | null = null;
let home = '';

afterEach(async () => {
  if (child) {
    child.kill('SIGTERM');
    await new Promise((r) => child!.on('exit', r));
    child = null;
  }
  if (home) await fs.rm(home, { recursive: true, force: true });
  home = '';
});

/**
 * A ~/.claude the server can boot against, with one teammate whose transcript
 * is a SYMLINK to a file outside the watched tree. Appending to the target
 * produces no fs.watch event inside `projects/`, and `walk()` collects only
 * `isFile()` entries so the 5s sweep never lists it either — which leaves the
 * 250ms tail poll and the hook's drain as the only two ways a new line can
 * reach the state, and time as the only thing that tells them apart.
 */
async function layout(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wiring-'));
  const subagents = path.join(dir, 'projects', SLUG, LEAD_SESSION, 'subagents');
  await fs.mkdir(subagents, { recursive: true });
  await fs.mkdir(path.join(dir, 'teams', TEAM), { recursive: true });
  await fs.mkdir(path.join(dir, 'tasks'), { recursive: true });
  await fs.mkdir(path.join(dir, 'sessions'), { recursive: true });
  await fs.mkdir(path.join(dir, 'outside'), { recursive: true });

  await fs.copyFile(
    path.join(FIXTURES, 'config-4-members.json'),
    path.join(dir, 'teams', TEAM, 'config.json'),
  );
  // Team A's lead sits in a folder of its own with a known branch, not in
  // whichever checkout runs the tests: branchOf() reads <cwd>/.git/HEAD, so the
  // fixture's cwd made team A's branch that of the machine running the suite.
  const repoA = path.join(dir, 'repo-a');
  await fs.mkdir(path.join(repoA, '.git'), { recursive: true });
  await fs.writeFile(path.join(repoA, '.git', 'HEAD'), 'ref: refs/heads/fixture-branch-a\n');
  const configA = path.join(dir, 'teams', TEAM, 'config.json');
  const parsedA = JSON.parse(await fs.readFile(configA, 'utf8')) as { members: { cwd?: string }[] };
  for (const member of parsedA.members) member.cwd = repoA;
  await fs.writeFile(configA, JSON.stringify(parsedA));

  const sidecars = JSON.parse(
    await fs.readFile(path.join(FIXTURES, 'meta-sidecars.json'), 'utf8'),
  ) as Sidecar[];
  await fs.writeFile(
    path.join(subagents, `agent-${SPAWN_ID}.meta.json`),
    JSON.stringify(sidecars.find((s) => s.name === AGENT)),
  );

  const transcript = path.join(dir, 'outside', 'transcript.jsonl');
  await fs.writeFile(transcript, '');
  await fs.symlink(transcript, path.join(subagents, `agent-${SPAWN_ID}.jsonl`));

  // Teams B and C are ORDINARY files: the symlink above exists to defeat the
  // sweep's walk and the watcher, which is exactly the machinery a switch has
  // to exercise.
  await writeTeamConfig(dir, TEAM_B, LEAD_SESSION_B, AGENT_B);
  await writeTeamConfig(dir, TEAM_C, LEAD_SESSION_C, 'probe-echo');

  // All three teams run in ONE working copy, which is what the picker is now
  // scoped to. C spawns nothing, so its transcript is the only thing that puts
  // it in the folder — exactly as it would be on disk.
  await fs.writeFile(path.join(dir, 'projects', SLUG, `${LEAD_SESSION_C}.jsonl`), '');

  const subagentsB = path.join(dir, 'projects', SLUG, LEAD_SESSION_B, 'subagents');
  await fs.mkdir(subagentsB, { recursive: true });
  await fs.writeFile(
    path.join(subagentsB, `agent-${SPAWN_ID_B}.meta.json`),
    JSON.stringify({
      agentType: AGENT_B,
      description: 'the second team',
      name: AGENT_B,
      spawnDepth: 0,
      model: 'claude-opus-5',
      taskKind: 'in_process_teammate',
      teamName: TEAM_B,
      color: 'green',
    } satisfies Sidecar),
  );
  await fs.writeFile(
    path.join(subagentsB, `agent-${SPAWN_ID_B}.jsonl`),
    assistantLine('33333333-3333-3333-3333-333333333333', B_LINE),
  );
  return dir;
}


async function writeTeamConfig(dir: string, team: string, leadSessionId: string, teammate: string) {
  await fs.mkdir(path.join(dir, 'teams', team), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'teams', team, 'config.json'),
    JSON.stringify({
      name: team,
      createdAt: 1787798107581,
      leadAgentId: `team-lead@${team}`,
      leadSessionId,
      members: [
        { agentId: `team-lead@${team}`, name: 'team-lead', joinedAt: 1, tmuxPaneId: 'in-process', subscriptions: [] },
        { agentId: `${teammate}@${team}`, name: teammate, joinedAt: 2, tmuxPaneId: 'in-process', subscriptions: [] },
      ],
    }),
  );
}

async function boot(claudeHome: string, extra: string[] = [], team: string | null = TEAM, entry = ENTRY): Promise<string> {
  const args = [TSX, entry, '--claude-home', claudeHome, '--cursor-home', NO_CURSOR, ...(team ? ['--team', team] : []), '--port', '0', ...extra];
  const proc = spawn(process.execPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child = proc;

  let out = '';
  let err = '';
  proc.stdout!.setEncoding('utf8');
  proc.stderr!.setEncoding('utf8');
  proc.stderr!.on('data', (d: string) => (err += d));

  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server never announced a port\n${out}\n${err}`)), 10_000);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited with ${code}\n${out}\n${err}`));
    });
    proc.stdout!.on('data', (d: string) => {
      out += d;
      const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${m[1]}`);
      }
    });
  });
}

// /stream opens with a `snapshot` frame built from the store as it stands, so
// one connection per read gives the projected state with no coalescing delay.
async function snapshot(url: string): Promise<TeamState> {
  const abort = new AbortController();
  const res = await fetch(`${url}/stream`, { signal: abort.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    while (!buf.includes('\n\n')) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
    }
  } finally {
    abort.abort();
  }
  const start = buf.indexOf('data: ') + 'data: '.length;
  return JSON.parse(buf.slice(start, buf.indexOf('\n\n', start))) as TeamState;
}

/** The next data frame on an open stream, skipping keepalives; `carry` holds the partial read. */
async function nextFrame(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  carry: { buf: string },
): Promise<{ event: string; state: TeamState }> {
  const decoder = new TextDecoder();
  for (;;) {
    const end = carry.buf.indexOf('\n\n');
    if (end >= 0) {
      const raw = carry.buf.slice(0, end);
      carry.buf = carry.buf.slice(end + 2);
      if (!raw.includes('data: ')) continue;
      const event = /^event: (\S+)/m.exec(raw)?.[1] ?? '';
      return { event, state: JSON.parse(raw.slice(raw.indexOf('data: ') + 'data: '.length)) as TeamState };
    }
    const { value, done } = await reader.read();
    if (done) throw new Error('the stream ended');
    carry.buf += decoder.decode(value, { stream: true });
  }
}

/** The frame's rows, once the follower's first tick has put them there. */
async function sessionsOf(url: string, timeoutMs = FOLLOW_INTERVAL_MS * 3): Promise<SessionRow[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const s = await snapshot(url);
    if (s.sessions) return s.sessions;
    if (Date.now() > deadline) throw new Error('the frame never carried sessions');
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Two live sidecars: this process and its parent are the two pids that are certainly running. */
async function writeLiveSidecars(home: string, cwd: string): Promise<void> {
  await fs.mkdir(path.join(home, 'sessions'), { recursive: true });
  await fs.writeFile(path.join(home, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: LEAD_SESSION, status: 'busy', cwd }));
  await fs.writeFile(path.join(home, 'sessions', `${process.ppid}.json`), JSON.stringify({ pid: process.ppid, sessionId: LEAD_SESSION_B, status: 'idle', cwd }));
}

function transcriptOf(state: TeamState, agent: string): string[] {
  return (state.agents.find((a) => a.name === agent)?.transcript ?? []).map((l) => l.text);
}

async function waitForLine(url: string, agent: string, text: string, deadlineAt: number): Promise<boolean> {
  for (;;) {
    if (transcriptOf(await snapshot(url), agent).includes(text)) return true;
    if (Date.now() >= deadlineAt) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
}

function assistantLine(uuid: string, text: string): string {
  return `${JSON.stringify({
    type: 'assistant',
    uuid,
    timestamp: new Date().toISOString(),
    message: { role: 'assistant', content: [{ type: 'text', text }] },
  })}\n`;
}

function postHook(url: string, body: unknown): Promise<Response> {
  return fetch(`${url}/hook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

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

function selectTeam(url: string, team: string): Promise<Response> {
  return fetch(`${url}/api/teams/${team}/select`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
}

// A statusline row exists only because a hook posted it: no file under the temp
// ~/.claude can re-derive it, so `branch` is the one field that proves whose LOG
// the console is reading rather than whose files it just swept.
function postBranch(url: string, branch: string): Promise<Response> {
  return fetch(`${url}/statusline`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agent_id: `team-lead@${TEAM}`, gitBranch: branch }),
  });
}

function names(state: TeamState): string[] {
  return state.agents.map((a) => a.name).sort();
}

describe('push -> pull wiring', () => {
  it(
    "a hook drains that agent's transcript immediately, without waiting for the tail poll",
    async () => {
      // Guards the whole test: if the poll ever gets fast enough to deliver
      // inside the deadline, this passes with the drain unwired and proves
      // nothing.
      expect(HOOK_DEADLINE_MS * 2).toBeLessThan(TAIL_POLL_MS);

      home = await layout();
      const url = await boot(home);
      const transcript = path.join(home, 'outside', 'transcript.jsonl');

      // The pull channel on its own, and a phase lock: observing this line
      // means a poll tick just fired, so the next one is a full TAIL_POLL_MS
      // away and cannot rescue the assertion below.
      await fs.appendFile(transcript, assistantLine('11111111-1111-1111-1111-111111111111', 'polled line'));
      expect(await waitForLine(url, AGENT, 'polled line', Date.now() + 4000)).toBe(true);

      await fs.appendFile(transcript, assistantLine('22222222-2222-2222-2222-222222222222', 'drained line'));
      const startedAt = Date.now();
      // A qualified `agent_id`, so the hook has to translate it to the bare
      // name the file ingest keys transcripts under before the drain can find
      // anything. Nothing else in the suite crosses those two name spaces.
      const res = await postHook(url, {
        hook_event_name: 'PostToolUse',
        agent_id: `${AGENT}@${TEAM}`,
        tool_name: 'Bash',
      });
      expect(res.status).toBe(200);

      const drained = await waitForLine(url, AGENT, 'drained line', startedAt + HOOK_DEADLINE_MS);
      expect(
        drained,
        `the hook did not drain ${AGENT}'s transcript within ${HOOK_DEADLINE_MS}ms — ` +
          'onAgentActivity is optional on HookDeps, so an unwired drain typechecks',
      ).toBe(true);
    },
    20_000,
  );

  it('stores a Claude-shaped hook that names no harness or harness=claude, and drops one for a harness nobody registered', async () => {
    home = await layout();
    const url = await boot(home);
    const log = path.join(home, 'team8-ai', 'logs', `${TEAM}.jsonl`);
    const stored = async (text: string) =>
      (await fs.readFile(log, 'utf8')).split('\n').filter((l) => l.includes('"kind":"hook"') && l.includes(text)).length;
    const send = (query: string, prompt: string) =>
      fetch(`${url}/hook${query}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }),
      });

    for (const [query, prompt] of [['', 'prompt-none'], ['?harness=claude', 'prompt-claude'], ['?harness=cursor', 'prompt-cursor']]) {
      const res = await send(query, prompt);
      expect([res.status, await res.json()]).toEqual([200, {}]);
    }
    expect(await stored('prompt-none')).toBe(1);
    expect(await stored('prompt-claude')).toBe(1);
    expect(await stored('prompt-cursor')).toBe(0);
  }, 20_000);

  it(
    'gives a second tab its own read-only stream, and hands it the console once the console moves there',
    async () => {
      home = await layout();
      const solo = path.join(home, 'projects', SLUG, SOLO_SESSION);
      await fs.mkdir(path.join(solo, 'subagents'), { recursive: true });
      await fs.writeFile(
        `${solo}.jsonl`,
        assistantLine('44444444-4444-4444-4444-444444444444', SOLO_LINE) +
          `${JSON.stringify({ type: 'custom-title', customTitle: SOLO_TITLE, sessionId: SOLO_SESSION })}\n`,
      );
      const url = await boot(home);
      const primary = new AbortController();
      const secondary = new AbortController();
      try {
        // The first tab holds the console.
        const p = await fetch(`${url}/stream`, { signal: primary.signal });
        const pr = p.body!.getReader();
        const pc = { buf: '' };
        expect((await nextFrame(pr, pc)).state.teamName).toBe(TEAM);

        // A second tab on another session reads along, read-only, and the
        // console under the first tab does not move.
        const s = await fetch(`${url}/stream?session=${SOLO_SESSION}`, { signal: secondary.signal });
        expect(s.status).toBe(200);
        const sr = s.body!.getReader();
        const sc = { buf: '' };
        const first = await nextFrame(sr, sc);
        expect(first.event).toBe('snapshot');
        expect(first.state.readOnly).toBe(true);
        expect(first.state.teamName).toBe('');
        expect(first.state.leadSessionId).toBe(SOLO_SESSION);
        expect(names(first.state)).not.toContain(AGENT);
        expect((await snapshot(url)).teamName).toBe(TEAM);
        expect((await fetch(`${url}/stream?session=deadbeef-0000-0000-0000-000000000000`)).status).toBe(404);

        // The console moves to the second tab's session: that tab is handed the
        // console on its open socket, and the bare first tab follows as before.
        expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
        let handed = await nextFrame(sr, sc);
        for (let i = 0; i < 10 && handed.state.readOnly; i++) handed = await nextFrame(sr, sc);
        expect(handed.event).toBe('snapshot');
        expect(handed.state.readOnly).toBe(false);
        expect(handed.state.leadSessionId).toBe(SOLO_SESSION);
        let followed = await nextFrame(pr, pc);
        for (let i = 0; i < 10 && followed.state.teamName === TEAM; i++) followed = await nextFrame(pr, pc);
        expect(followed.state.teamName).toBe('');
      } finally {
        primary.abort();
        secondary.abort();
      }
    },
    20_000,
  );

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
    'moves every client a tab id names, on the main stream and off it',
    async () => {
      home = await layout();
      const url = await boot(home);
      const onMain = await openTab(url, LEAD_SESSION, 'dup');
      const sides = [await openTab(url, LEAD_SESSION_B, 'dup'), await openTab(url, LEAD_SESSION_B, 'dup')];
      try {
        expect(sides.map((t) => t.first.readOnly)).toEqual([true, true]);
        expect((await selectSession(url, LEAD_SESSION, 'dup')).status).toBe(200);
        const moved = await Promise.all(sides.map((t) => t.until((s) => !s.readOnly)));
        expect(moved.map((s) => [s.readOnly, s.teamName])).toEqual([[false, TEAM], [false, TEAM]]);
      } finally {
        for (const t of [onMain, ...sides]) t.close();
      }
    },
    20_000,
  );

  it(
    'moves a read-only tab to a third session, and leaves the tab that held the console reading its own',
    async () => {
      home = await layout();
      const url = await boot(home);
      const main = await openTab(url, LEAD_SESSION, 'tab-main');
      const side = await openTab(url, LEAD_SESSION_B, 'tab-side');
      try {
        expect(side.first.readOnly).toBe(true);
        const res = await selectSession(url, LEAD_SESSION_C, 'tab-side');
        expect(await res.json()).toMatchObject({ ok: true, changed: true });

        const moved = await side.until((s) => s.teamName === TEAM_C && s.switching === false);
        expect([moved.teamName, moved.readOnly]).toEqual([TEAM_C, false]);
        const stayed = await main.until((s) => s.readOnly);
        expect([stayed.teamName, stayed.readOnly]).toEqual([TEAM, true]);
      } finally {
        main.close();
        side.close();
      }
    },
    20_000,
  );

  it(
    'tells a read-only tab when a live session ends',
    async () => {
      home = await layout();
      await writeLiveSidecars(home, process.cwd());
      const url = await boot(home);
      await sessionsOf(url);
      const main = await openTab(url, LEAD_SESSION, 'tab-main');
      const side = await openTab(url, LEAD_SESSION_B, 'tab-side');
      const lists = (s: TeamState) => s.sessions?.some((r) => r.id === LEAD_SESSION_B);
      try {
        expect(side.first.readOnly).toBe(true);
        expect(lists(side.first)).toBe(true);
        await fs.rm(path.join(home, 'sessions', `${process.ppid}.json`));
        expect(lists(await side.until((s) => !lists(s), FOLLOW_INTERVAL_MS * 3))).toBe(false);
      } finally {
        main.close();
        side.close();
      }
    },
    20_000,
  );

  it(
    "answers a switch while another tab's read-only view is still being built",
    async () => {
      home = await layout();
      const url = await boot(home);
      // Opening a pipe for reading blocks until somebody writes to it, so the
      // view of this session stays half built for as long as the test wants.
      const slow = path.join(home, 'projects', SLUG, `${SOLO_SESSION}.jsonl`);
      await fs.mkdir(path.join(home, 'projects', SLUG, SOLO_SESSION), { recursive: true });
      execFileSync('mkfifo', [slow]);
      const main = await openTab(url, LEAD_SESSION, 'tab-main');
      const building = openTab(url, SOLO_SESSION, 'tab-side');
      await fetch(`${url}/health`);

      const answered = await Promise.race([
        selectSession(url, LEAD_SESSION, 'tab-main').then((r) => r.status),
        new Promise<string>((r) => setTimeout(() => r('still waiting'), 3000)),
      ]);
      const writer = await fs.open(slow, constants.O_RDWR | constants.O_NONBLOCK);
      const side = await building;
      await writer.close();
      main.close();
      side.close();
      expect(answered).toBe(200);
      expect([side.first.leadSessionId, side.first.readOnly]).toEqual([SOLO_SESSION, true]);
    },
    20_000,
  );

  it(
    'marks the row of the session on screen from the first frame after a switch, and none for an ended one',
    async () => {
      home = await layout();
      await writeLiveSidecars(home, process.cwd());
      await fs.writeFile(path.join(home, 'projects', SLUG, `${SOLO_SESSION}.jsonl`), assistantLine('44444444-4444-4444-8444-444444444444', SOLO_LINE));
      const url = await boot(home);
      await sessionsOf(url);
      const tab = await openTab(url, LEAD_SESSION, 'tab-one');
      // The first frame naming the session, long before the follower lists again.
      const markedOn = async (id: string) => {
        expect((await selectSession(url, id, 'tab-one')).status).toBe(200);
        const frame = await tab.until((s) => s.watching?.kind === 'session' && s.watching.id === id);
        return frame.sessions?.filter((r) => r.current).map((r) => r.id);
      };
      try {
        expect(await markedOn(LEAD_SESSION_B)).toEqual([LEAD_SESSION_B]);
        expect(await markedOn(SOLO_SESSION)).toEqual([]);
        expect(await markedOn(LEAD_SESSION)).toEqual([LEAD_SESSION]);
      } finally {
        tab.close();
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

  it(
    'retargets at a session that never formed a team, dropping the team it was showing',
    async () => {
      home = await layout();
      // A session with no config.json anywhere: a transcript beside a subagents
      // directory under its own project dir — Claude Code's own layout — and
      // nothing in teams/.
      const solo = path.join(home, 'projects', SLUG, SOLO_SESSION);
      await fs.mkdir(path.join(solo, 'subagents'), { recursive: true });
      await fs.writeFile(
        `${solo}.jsonl`,
        assistantLine('44444444-4444-4444-4444-444444444444', SOLO_LINE) +
          `${JSON.stringify({ type: 'custom-title', customTitle: SOLO_TITLE, sessionId: SOLO_SESSION })}\n`,
      );

      const url = await boot(home);
      expect((await snapshot(url)).teamName).toBe(TEAM);

      const res = await selectSession(url, SOLO_SESSION);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, session: SOLO_SESSION, changed: true });

      const after = await snapshot(url);
      // No team to name, and — the point of the store re-point — nothing of the
      // team it was showing left in the log it now reads.
      expect(after.teamName).toBe('');
      expect(names(after)).not.toContain(AGENT);
      // Named right away, off its own transcript: this server was not started
      // in the session's folder, so the follower's scoped listing has no row
      // for it and the header used to fall back to the id.
      expect(after.sessionName).toBe(SOLO_TITLE);

      // Selecting it again is a no-op, not a second rebuild.
      expect(await (await selectSession(url, SOLO_SESSION)).json()).toEqual({
        ok: true,
        session: SOLO_SESSION,
        changed: false,
      });
      // A session with nothing on disk behind it is a 404, not a blank console.
      expect((await selectSession(url, 'deadbeef-0000-0000-0000-000000000000')).status).toBe(404);
      expect((await snapshot(url)).teamName).toBe('');
    },
    20_000,
  );

  it(
    "resolves select-session on a team's lead to that team, so a reload of /s/<lead> lands on the roster",
    async () => {
      home = await layout();
      const url = await boot(home);
      expect((await selectTeam(url, TEAM_B)).status).toBe(200);
      expect((await snapshot(url)).teamName).toBe(TEAM_B);

      const res = await selectSession(url, LEAD_SESSION);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, session: LEAD_SESSION, changed: true });

      const after = await snapshot(url);
      expect(after.teamName).toBe(TEAM);
      expect(names(after)).toContain(AGENT);

      // The same reload again finds its team already on screen.
      expect(await (await selectSession(url, LEAD_SESSION)).json()).toEqual({
        ok: true,
        session: LEAD_SESSION,
        changed: false,
      });
    },
    20_000,
  );

  it(
    'switches the console to another team at runtime, roster and transcript',
    async () => {
      home = await layout();
      const url = await boot(home);
      expect((await snapshot(url)).teamName).toBe(TEAM);

      const res = await selectTeam(url, TEAM_B);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, team: TEAM_B, changed: true });

      // The select awaits the new ingest's own sweep, so the state is finished
      // by the time it answers — no FSEvents delivery on the critical path.
      const after = await snapshot(url);
      expect(after.teamName).toBe(TEAM_B);
      expect(names(after)).toEqual(['team-lead', AGENT_B].sort());
      expect(transcriptOf(after, AGENT_B)).toContain(B_LINE);
    },
    20_000,
  );

  it(
    'leaves nothing of the team it left behind, then or 400ms later',
    async () => {
      home = await layout();
      const url = await boot(home);
      // Only a hook can produce this row, so no sweep of the new team can
      // re-derive it — it is present exactly while team A's log is the one
      // being read.
      expect((await postBranch(url, 'branch-of-team-a')).status).toBe(200);
      expect((await snapshot(url)).branch).toBe('branch-of-team-a');
      expect(names(await snapshot(url))).toContain(AGENT);

      expect((await selectTeam(url, TEAM_B)).status).toBe(200);

      const after = await snapshot(url);
      expect(names(after)).toEqual(['team-lead', AGENT_B].sort());
      expect(after.branch).toBeUndefined();

      // The retired ingest's sweep only tests `closed` between files and its
      // debounced watcher callbacks never test it at all, so a stale roster
      // append lands AFTER close() — measured inside 300ms. Without the
      // generation fence this second read flips teamName back to team A.
      await new Promise((r) => setTimeout(r, 400));
      const settled = await snapshot(url);
      expect(settled.teamName).toBe(TEAM_B);
      expect(names(settled)).toEqual(['team-lead', AGENT_B].sort());
      expect(settled.branch).toBeUndefined();
    },
    20_000,
  );

  it(
    "keeps the team it left behind readable — switching back restores its history",
    async () => {
      home = await layout();
      const url = await boot(home);
      expect((await postBranch(url, 'branch-of-team-a')).status).toBe(200);

      expect((await selectTeam(url, TEAM_B)).status).toBe(200);
      expect((await snapshot(url)).branch).toBeUndefined();

      const back = await selectTeam(url, TEAM);
      expect(back.status).toBe(200);
      expect(await back.json()).toEqual({ ok: true, team: TEAM, changed: true });

      const after = await snapshot(url);
      expect(after.teamName).toBe(TEAM);
      expect(names(after)).toContain(AGENT);
      // Nothing on disk can produce this: the round trip proves the store was
      // re-pointed rather than reopened or discarded.
      expect(after.branch).toBe('branch-of-team-a');
    },
    20_000,
  );

  it(
    'treats re-selecting the current team as a no-op, with no empty-roster blink',
    async () => {
      home = await layout();
      const url = await boot(home);
      const before = names(await snapshot(url));

      const res = await selectTeam(url, TEAM);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, team: TEAM, changed: false });

      // A rebuilt ingest starts with lastConfig = null, so a needless rebuild
      // is VISIBLE: teamName '' and zero agents until its sweep lands.
      const deadline = Date.now() + 400;
      while (Date.now() < deadline) {
        const state = await snapshot(url);
        expect(state.teamName).toBe(TEAM);
        expect(names(state)).toEqual(before);
      }
    },
    20_000,
  );

  it(
    '404s a team that is not there and one whose config cannot be read',
    async () => {
      home = await layout();
      const url = await boot(home);

      const missing = await selectTeam(url, 'session-nope0001');
      expect(missing.status).toBe(404);
      expect((await missing.json()).error).toBe('not found');

      await fs.mkdir(path.join(home, 'teams', 'session-torn0002'), { recursive: true });
      await fs.writeFile(path.join(home, 'teams', 'session-torn0002', 'config.json'), '{ not json');
      const torn = await selectTeam(url, 'session-torn0002');
      expect(torn.status).toBe(404);
      expect((await torn.json()).message).toContain('config.json');

      // Neither attempt tore anything down.
      expect((await snapshot(url)).teamName).toBe(TEAM);
    },
    20_000,
  );

  it(
    'lets exactly one of two racing selects win, and lands coherently on it',
    async () => {
      home = await layout();
      const url = await boot(home);

      const [b, c] = await Promise.all([selectTeam(url, TEAM_B), selectTeam(url, TEAM_C)]);
      expect([b.status, c.status].sort()).toEqual([200, 409]);
      const loser = b.status === 409 ? b : c;
      expect((await loser.json()).error).toBe('switch in progress');

      const winner = b.status === 200 ? TEAM_B : TEAM_C;
      const after = await snapshot(url);
      expect(after.teamName).toBe(winner);
      expect(names(after)).toEqual(['team-lead', winner === TEAM_B ? AGENT_B : 'probe-echo'].sort());
    },
    20_000,
  );

  it(
    'delivers a message to a teammate of a Claude session through its messaging',
    async () => {
      home = await layout();
      const url = await boot(home);
      const res = await fetch(`${url}/api/agents/${AGENT}/message`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'stand down' }),
      });
      expect(res.status).toBe(200);
      const entries = JSON.parse(await fs.readFile(path.join(home, 'teams', TEAM, 'inboxes', `${AGENT}.json`), 'utf8')) as Array<{ text: string }>;
      expect(entries.map((e) => e.text)).toEqual(['stand down']);
    },
    20_000,
  );

  it(
    'switches in --read-only, which still writes nothing into ~/.claude',
    async () => {
      home = await layout();
      const url = await boot(home, ['--read-only']);
      expect((await snapshot(url)).readOnly).toBe(true);

      const res = await selectTeam(url, TEAM_B);
      expect(res.status).toBe(200);
      const after = await snapshot(url);
      expect(after.teamName).toBe(TEAM_B);
      expect(after.readOnly).toBe(true);

      // Every other control route is still refused, and no inbox was written.
      const message = await fetch(`${url}/api/agents/${AGENT_B}/message`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'hi' }),
      });
      expect(message.status).toBe(409);
      for (const team of [TEAM, TEAM_B]) {
        await expect(fs.stat(path.join(home, 'teams', team, 'inboxes'))).rejects.toThrow();
      }
    },
    20_000,
  );

  it(
    'carries the live rows on the frame, and moves the current flag on a switch',
    async () => {
      home = await layout();
      await writeLiveSidecars(home, process.cwd());
      const url = await boot(home);

      const rows = await sessionsOf(url);
      // TEAM_C has no running lead, so it is not a row — the picker is live sessions only.
      expect(rows.map((r) => r.team).sort()).toEqual([TEAM, TEAM_B].sort());
      const byTeam = new Map(rows.map((r) => [r.team, r]));
      expect(byTeam.get(TEAM)).toMatchObject({ id: LEAD_SESSION, members: 4, busy: true, current: true });
      expect(byTeam.get(TEAM_B)).toMatchObject({ id: LEAD_SESSION_B, members: 2, busy: false, current: false });

      expect((await selectTeam(url, TEAM_B)).status).toBe(200);
      const moved = await (async () => {
        const deadline = Date.now() + FOLLOW_INTERVAL_MS * 3;
        for (;;) {
          const again = await sessionsOf(url);
          if (again.find((r) => r.current)?.team === TEAM_B) return again;
          if (Date.now() > deadline) throw new Error('current never moved');
          await new Promise((r) => setTimeout(r, 100));
        }
      })();
      expect(moved.filter((r) => r.current).map((r) => r.team)).toEqual([TEAM_B]);
    },
    20_000,
  );

  it(
    'switching back to a session re-reads none of its transcript',
    async () => {
      home = await layout();
      await writeLiveSidecars(home, process.cwd());
      // The teammate's transcript is a symlink to this file; give it a line so
      // the first visit has something to read, and a re-read something to repeat.
      await fs.writeFile(
        path.join(home, 'outside', 'transcript.jsonl'),
        assistantLine('55555555-5555-5555-5555-555555555555', 'read once'),
      );
      const url = await boot(home);
      await sessionsOf(url);
      expect(await waitForLine(url, AGENT, 'read once', Date.now() + 5000)).toBe(true);
      const log = path.join(home, 'team8-ai', 'logs', `${TEAM}.jsonl`);
      const transcriptEvents = async () =>
        ((await fs.readFile(log, 'utf8')).match(/"kind":"transcript"/g) ?? []).length;
      const before = await transcriptEvents();
      expect(before).toBeGreaterThan(0);

      expect((await selectTeam(url, TEAM_B)).status).toBe(200);
      expect((await selectTeam(url, TEAM)).status).toBe(200);
      await new Promise((r) => setTimeout(r, TAIL_POLL_MS + 200));
      // The return seeded the new ingest with the old one's tail states, so
      // nothing was appended to a log that already held every line.
      expect(await transcriptEvents()).toBe(before);
    },
    20_000,
  );

  it('resolves the same teammate name from a hook agent_id as from its transcript file', () => {
    // The two name spaces meet at `transcriptPaths`, which the ingest keys
    // from the sidecar and the drain looks up by the hook's name. Nothing
    // else makes them agree.
    const file = `/c/projects/${SLUG}/${LEAD_SESSION}/subagents/agent-${SPAWN_ID}.jsonl`;
    expect(agentOfTranscript(file, LEAD_SESSION, 'team-lead')).toBe(AGENT);
    expect(agentNameFrom(SPAWN_ID)).toBe(AGENT);
    expect(agentNameFrom(`${AGENT}@${TEAM}`)).toBe(AGENT);
  });
});

// The frame has to say WHICH shell to draw, or the browser has to guess from
// the shape of the payload — which is how a team with zero agents and a team
// that is really a workflow become indistinguishable.
describe('workflow mode on the wire', () => {
  async function addRun(claudeHome: string, runId: string): Promise<void> {
    const runDir = path.join(claudeHome, 'projects', SLUG, LEAD_SESSION, 'workflows');
    await fs.mkdir(runDir, { recursive: true });
    const raw = JSON.parse(await fs.readFile(path.join(FIXTURES, 'workflow-run.json'), 'utf8'));
    await fs.writeFile(path.join(runDir, `${runId}.json`), JSON.stringify({ ...raw, runId }));
  }

  /** A session that ran workflows and never formed a team. */
  async function homeWithRun(runId: string): Promise<string> {
    const claudeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-wf-'));
    home = claudeHome;
    for (const d of ['teams', 'tasks', 'sessions']) {
      await fs.mkdir(path.join(claudeHome, d), { recursive: true });
    }
    await addRun(claudeHome, runId);
    return claudeHome;
  }

  // A session that never formed a team has no config.json to resolve, so
  // `--session` is the only thing that can tell the console whose runs these
  // are. Without it the scope check fails closed and workflow mode is
  // unreachable — which is what the launcher passes when it sees a Workflow.
  it('publishes the run and says the mode is workflow when there is no team', async () => {
    const url = await boot(await homeWithRun('wf_d36b25c0-f96'), [
      '--session',
      LEAD_SESSION,
    ]);

    const state = await (async () => {
      for (;;) {
        const s = await snapshot(url);
        if ((s.workflows?.length ?? 0) > 0) return s;
        await new Promise((r) => setTimeout(r, 25));
      }
    })();

    expect(state.mode).toBe('workflow');
    expect(state.observedMode).toBe('workflow');
    expect(state.workflows?.[0].runId).toBe('wf_d36b25c0-f96');
    expect(state.workflows?.[0].agents).toHaveLength(4);
  }, 20_000);

  it('stays in team mode once a roster exists, still carrying the run', async () => {
    const claudeHome = await layout();
    home = claudeHome;
    await addRun(claudeHome, 'wf_d36b25c0-f96');
    const url = await boot(claudeHome);

    const state = await (async () => {
      for (;;) {
        const s = await snapshot(url);
        if (s.agents.length > 0 && (s.workflows?.length ?? 0) > 0) return s;
        await new Promise((r) => setTimeout(r, 25));
      }
    })();

    expect(state.mode).toBe('team');
    expect(state.observedMode).toBe('teammates');
    expect(state.workflows).toHaveLength(1);
  }, 20_000);
});

describe('the plan on the wire', () => {
  it('publishes the plan a session without a team is writing, and serves one task of it', async () => {
    home = await layout();
    const planFile = path.join(home, 'repo', 'docs', 'team8-ai', 'plans', '2026-09-13-thing.md');
    await fs.mkdir(path.dirname(planFile), { recursive: true });
    await fs.writeFile(
      planFile,
      '# Thing\n\n### Task 1: Add the type\n\n- [ ] **Step 1: Test it**\n\n### Task 2: Serve it\n',
    );
    // A session with no config.json, as in the retarget test above: the lead
    // planning alone is exactly this shape.
    const solo = path.join(home, 'projects', SLUG, SOLO_SESSION);
    await fs.mkdir(path.join(solo, 'subagents'), { recursive: true });
    await fs.writeFile(
      path.join(solo, `${SOLO_SESSION}.jsonl`),
      `${JSON.stringify({
        type: 'assistant',
        uuid: '55555555-5555-5555-5555-555555555555',
        timestamp: new Date().toISOString(),
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'toolu_plan1', name: 'Write', input: { file_path: planFile, content: '' } }],
        },
      })}\n`,
    );

    const url = await boot(home);
    expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);

    let state = await snapshot(url);
    const deadline = Date.now() + 5_000;
    while (!state.plan && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
      state = await snapshot(url);
    }

    expect(state.plan?.path).toBe(planFile);
    expect(state.plan?.tasks).toEqual([
      { n: 1, title: 'Add the type', written: true },
      { n: 2, title: 'Serve it', written: false },
    ]);
    const res = await fetch(`${url}/api/plan-task?n=1`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { text: string }).text.startsWith('### Task 1: Add the type')).toBe(true);
  }, 20_000);
});

describe('which team a console boots onto', () => {
  async function emptyHome(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-boot-'));
    home = dir;
    for (const d of ['teams', 'tasks', 'sessions', 'projects']) await fs.mkdir(path.join(dir, d), { recursive: true });
    return dir;
  }

  async function leftover(dir: string, team: string, leadSessionId: string) {
    await writeTeamConfig(dir, team, leadSessionId, 'probe-old');
    const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await fs.utimes(path.join(dir, 'teams', team, 'config.json'), old, old);
  }

  async function teamOf(url: string): Promise<string> {
    return ((await (await fetch(`${url}/health`)).json()) as { team: string }).team;
  }

  async function waitForTeam(url: string, deadlineMs: number): Promise<string> {
    const until = Date.now() + deadlineMs;
    let team = await teamOf(url);
    while (team === '' && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
      team = await teamOf(url);
    }
    return team;
  }

  async function waitForTeamNamed(url: string, name: string, deadlineMs: number): Promise<string> {
    const until = Date.now() + deadlineMs;
    let team = await teamOf(url);
    while (team !== name && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
      team = await teamOf(url);
    }
    return team;
  }

  /** Polls until the record names `watching`, so an earlier record on disk cannot pass for it. */
  async function readRecord(dir: string, port: number, watching: unknown): Promise<{ port: number; watching: unknown }> {
    const file = path.join(dir, 'team8-ai', `console-${port}.json`);
    const until = Date.now() + 2000;
    for (;;) {
      try {
        const rec = JSON.parse(await fs.readFile(file, 'utf8')) as { port: number; watching: unknown };
        if (JSON.stringify(rec.watching) === JSON.stringify(watching) || Date.now() > until) return rec;
      } catch (err) {
        if (Date.now() > until) throw err;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async function liveSession(dir: string, sessionId: string, cwd = process.cwd()) {
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${sessionId}.jsonl`), '');
    await fs.writeFile(
      path.join(dir, 'sessions', `${process.pid}.json`),
      JSON.stringify({ sessionId, pid: process.pid, cwd }),
    );
  }

  it('places a session, and the agent working in it, in the repository its folder belongs to', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    const secret = 's3cret-token';
    const repo = path.join(dir, 'work', 'api');
    await fs.mkdir(path.join(repo, '.git'), { recursive: true });
    await fs.writeFile(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/feat\n');
    await fs.writeFile(path.join(repo, '.git', 'config'), `[remote "origin"]\n\turl = https://user:${secret}@github.com/acme/backend.git\n`);
    await liveSession(dir, SOLO_SESSION, repo);
    await fs.writeFile(
      path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`),
      assistantLine('44444444-4444-4444-4444-444444444444', SOLO_LINE),
    );
    const url = await boot(dir, ['--session', SOLO_SESSION], null);

    expect((await sessionsOf(url))[0].repo).toMatchObject({ name: 'backend', branch: 'feat', worktree: false });
    await vi.waitFor(async () => {
      const state = await snapshot(url);
      expect(state.agents[0]?.where).toMatchObject({ source: 'inherited', repo: { name: 'backend', branch: 'feat' } });
      expect(JSON.stringify(state)).not.toContain(secret);
    }, { timeout: 10_000 });
  }, 20_000);

  it('a bare boot over leftover teams shows none of them, then or after the follower looks', async () => {
    const dir = await emptyHome();
    await leftover(dir, 'aaa-oldest', 'gone-session-1');
    await leftover(dir, 'session-zzz-newest', 'gone-session-2');

    const url = await boot(dir, [], null);

    expect(await teamOf(url)).toBe('');
    expect(await waitForTeam(url, FOLLOW_INTERVAL_MS + 1000)).toBe('');
  }, 20_000);

  it('a console started on a session shows the team that session forms later', async () => {
    const dir = await emptyHome();
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    expect(await teamOf(url)).toBe('');

    await writeTeamConfig(dir, 'session-8f2a1c00', SOLO_SESSION, 'probe-new');

    expect(await waitForTeam(url, FOLLOW_INTERVAL_MS * 3)).toBe('session-8f2a1c00');
  }, 20_000);

  it('a second console on a taken port exits without touching the team log', async () => {
    home = await layout();
    const url = await boot(home);
    const log = path.join(home, 'team8-ai', 'logs', `${TEAM}.jsonl`);
    const before = await fs.readFile(log, 'utf8');

    const code = await new Promise<number | null>((resolve) => {
      const args = [TSX, ENTRY, '--claude-home', home, '--cursor-home', NO_CURSOR, '--team', TEAM, '--port', new URL(url).port];
      spawn(process.execPath, args, { stdio: 'ignore' }).on('exit', resolve);
    });

    expect(code).toBe(1);
    expect(await fs.readFile(log, 'utf8')).toBe(before);
    await expect(fs.stat(`${log}.owner`)).resolves.toBeTruthy();
  }, 20_000);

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

  it('opening /s/<session> for the re-keyed team already on screen changes nothing', async () => {
    const dir = await rekeyedHome();
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    expect(await teamOf(url)).toBe('rekeyed-team');

    const res = (await (await selectSession(url, SOLO_SESSION)).json()) as { changed?: boolean };
    expect(res.changed).toBe(false);
    expect((await sessionsOf(url)).filter((r) => r.current).map((r) => r.id)).toEqual([SOLO_SESSION]);
  }, 20_000);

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

  it("hands the console to a read-only tab on a re-keyed team's session when the console moves there", async () => {
    const dir = await rekeyedHome();
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', OTHER], null);
    const main = await openTab(url, OTHER, 'tab-main');
    const side = await openTab(url, SOLO_SESSION, 'tab-side');
    try {
      expect([side.first.teamName, side.first.readOnly]).toEqual(['rekeyed-team', true]);
      // No tab id, as /team8-ai:console asks: only the session id can match the tab.
      expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
      const moved = await side.until((s) => !s.readOnly);
      expect([moved.teamName, moved.readOnly]).toEqual(['rekeyed-team', false]);
    } finally {
      main.close();
      side.close();
    }
  }, 20_000);

  it('comes back to the session it booted on with its lines, which never reach the session in between', async () => {
    const dir = await emptyHome();
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`), assistantLine('44444444-4444-4444-8444-444444444444', SOLO_LINE));
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'the other line'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    const lines = async () => (await snapshot(url)).agents.flatMap((a) => (a.transcript ?? []).map((l) => l.text));
    expect(await lines()).toEqual([SOLO_LINE]);

    expect((await selectSession(url, OTHER)).status).toBe(200);
    expect(await lines()).toEqual(['the other line']);
    expect(await fs.readFile(path.join(dir, 'team8-ai', 'logs', `${OTHER}.jsonl`), 'utf8')).not.toContain(SOLO_LINE);

    expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
    expect(await lines()).toEqual([SOLO_LINE]);
  }, 20_000);

  it('keeps what the booted session said and what its hooks reported when it forms a team, and its lines when the team is gone', async () => {
    const dir = await emptyHome();
    const team = 'session-8f2a1c00';
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`), assistantLine('44444444-4444-4444-8444-444444444444', SOLO_LINE));
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    // Only a hook carries this: no file could bring it back.
    expect((await postBranch(url, 'from-the-hook')).status).toBe(200);
    const lines = async () => (await snapshot(url)).agents.flatMap((a) => (a.transcript ?? []).map((l) => l.text));

    await writeTeamConfig(dir, team, SOLO_SESSION, 'probe-new');
    expect(await waitForTeamNamed(url, team, FOLLOW_INTERVAL_MS * 3)).toBe(team);
    expect(await lines()).toEqual([SOLO_LINE]);
    expect((await snapshot(url)).branch).toBe('from-the-hook');

    await fs.rm(path.join(dir, 'teams', team), { recursive: true });
    expect(await waitForTeamNamed(url, '', FOLLOW_INTERVAL_MS * 3)).toBe('');
    // The name goes blank as the move starts; its sweep lands a moment later.
    await expect.poll(lines, { timeout: 3000 }).toEqual([SOLO_LINE]);
  }, 20_000);

  it.each([
    ['its own', SOLO_SESSION],
    ['its re-keyed', 'fresh-id-nobody-has'],
  ])("keeps the booted session's open card and branch when %s team is selected by name", async (_, leadSessionId) => {
    const dir = await rekeyedHome();
    const team = 'rekeyed-team';
    // Not formed yet: the sidecar is there, the team's directory is not.
    await fs.rm(path.join(dir, 'teams', team), { recursive: true });
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    const held = new AbortController();
    try {
      expect((await postBranch(url, 'from-the-hook')).status).toBe(200);
      void fetch(`${url}/hook`, {
        method: 'POST',
        signal: held.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hook_event_name: 'PermissionRequest', session_id: SOLO_SESSION, tool_name: 'Bash', tool_input: { command: 'ls' } }),
      }).catch(() => {});
      await expect.poll(async () => (await snapshot(url)).needsYou.length).toBe(1);

      await writeTeamConfig(dir, team, leadSessionId, 'probe-rk');
      expect((await selectTeam(url, team)).status).toBe(200);
      const after = await snapshot(url);
      expect([after.teamName, after.branch, after.needsYou.length]).toEqual([team, 'from-the-hook', 1]);
    } finally {
      held.abort();
    }
  }, 20_000);

  it('a watched session follows its lead-only team to the re-keyed one', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.mkdir(path.join(dir, 'teams', 'session-8f2a1c00'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'teams', 'session-8f2a1c00', 'config.json'),
      JSON.stringify({ name: 'session-8f2a1c00', leadSessionId: SOLO_SESSION, members: [{ agentId: 'team-lead', name: 'team-lead' }] }),
    );
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    expect(await teamOf(url)).toBe('session-8f2a1c00');

    // The re-key: Claude Code writes a new directory under a fresh lead id and
    // only the first teammate's sidecar still names the session driving it.
    await fs.rm(path.join(dir, 'teams', 'session-8f2a1c00'), { recursive: true });
    await writeTeamConfig(dir, 'session-ffff0000', 'fresh-id-nobody-has', 'probe-rk');
    const subagents = path.join(dir, 'projects', SLUG, SOLO_SESSION, 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(
      path.join(subagents, 'agent-aprobe-rk-0123456789abcdef.meta.json'),
      JSON.stringify({
        agentType: 'probe-rk',
        description: 'the first teammate',
        name: 'probe-rk',
        spawnDepth: 0,
        model: 'claude-opus-5',
        taskKind: 'in_process_teammate',
        teamName: 'session-ffff0000',
        color: 'green',
      } satisfies Sidecar),
    );

    expect(await waitForTeamNamed(url, 'session-ffff0000', FOLLOW_INTERVAL_MS * 3)).toBe('session-ffff0000');
  }, 20_000);

  it("a watched session that is a /branch of a lead shows that lead's team", async () => {
    const dir = await emptyHome();
    const ANCESTOR = 'a1b2c3d4-0000-4000-8000-000000000001';
    await writeTeamConfig(dir, 'session-aaaa1111', ANCESTOR, 'probe-anc');
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`),
      `${JSON.stringify({ forkedFrom: { sessionId: ANCESTOR } })}\n`,
    );
    // The parent's transcript sits beside the fork's, which is what puts its
    // team in this folder's picker.
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${ANCESTOR}.jsonl`), '');

    const url = await boot(dir, ['--session', SOLO_SESSION], null);

    expect(await teamOf(url)).toBe('session-aaaa1111');
    // Nothing in this fixture is running, so the picker has no rows; the team
    // shows on the frame's own fields, which `teamOf` above already checked.
    expect(await sessionsOf(url)).toEqual([]);
  }, 20_000);

  it('selecting the session already on screen changes nothing but the watch', async () => {
    home = await layout();
    const url = await boot(home);

    const res = (await (await selectSession(url, LEAD_SESSION)).json()) as { changed?: boolean };

    expect(res.changed).toBe(false);
    expect((await snapshot(url)).watching).toEqual({ kind: 'session', id: LEAD_SESSION });
  }, 20_000);

  it('selecting another session switches the running console without a restart', async () => {
    home = await layout();
    const url = await boot(home);
    const running = child;

    const res = (await (await selectSession(url, LEAD_SESSION_B)).json()) as { changed?: boolean };

    expect(res.changed).toBe(true);
    expect(await teamOf(url)).toBe(TEAM_B);
    expect(running?.exitCode).toBeNull();
  }, 20_000);

  it('a console held on a team stays there when a newer team appears', async () => {
    home = await layout();
    const url = await boot(home);
    await writeTeamConfig(home, 'session-newer999', 'newer-session', 'probe-new');

    await new Promise((r) => setTimeout(r, FOLLOW_INTERVAL_MS + 1000));

    expect(await teamOf(url)).toBe(TEAM);
  }, 20_000);

  it('records what it watches, and rewrites the record when the watch moves', async () => {
    home = await layout();
    const url = await boot(home);

    const port = Number(new URL(url).port);
    const held = { kind: 'team', name: TEAM };
    expect(await readRecord(home, port, held)).toMatchObject({ port, watching: held });

    await selectSession(url, LEAD_SESSION_B);
    const followed = { kind: 'session', id: LEAD_SESSION_B };
    expect((await readRecord(home, port, followed)).watching).toEqual(followed);
  }, 20_000);

  it('a console that fails while starting exits instead of holding the port', async () => {
    const dir = await emptyHome();
    // A file where the store's directory belongs, so opening the store throws.
    await fs.writeFile(path.join(dir, 'team8-ai'), 'not a directory');

    const code = await new Promise<number | null>((resolve) => {
      spawn(process.execPath, [TSX, ENTRY, '--claude-home', dir, '--cursor-home', NO_CURSOR, '--port', '0'], { stdio: 'ignore' }).on('exit', resolve);
    });

    expect(code).toBe(1);
  }, 20_000);

  it('stops itself once no claude session is running, recording auto so a restart reopens nothing stale', async () => {
    home = await layout();
    // layout() leaves sessions/ empty, so the watched session is already gone.
    const url = await boot(home, ['--session', LEAD_SESSION], null);
    const port = Number(new URL(url).port);
    expect(await readRecord(home, port, { kind: 'session', id: LEAD_SESSION })).toMatchObject({
      watching: { kind: 'session', id: LEAD_SESSION },
    });

    const code = await new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => resolve(-1), FOLLOW_INTERVAL_MS * (IDLE_EXIT_TICKS + 3));
      child!.on('exit', (c) => {
        clearTimeout(timer);
        resolve(c);
      });
    });
    expect(code).toBe(0);
    child = null;
    expect((await readRecord(home, port, { kind: 'auto' })).watching).toEqual({ kind: 'auto' });
  }, FOLLOW_INTERVAL_MS * (IDLE_EXIT_TICKS + 5));

  it('stops at once on the last running session\'s SessionEnd, without waiting out the idle ticks', async () => {
    home = await layout();
    // One live session: this test process. Its pid keeps answering after the
    // hook, so only the SessionEnd path — not the empty-tick backstop — can
    // bring the console down inside the deadline below.
    await fs.writeFile(
      path.join(home, 'sessions', `${process.pid}.json`),
      JSON.stringify({ pid: process.pid, sessionId: SOLO_SESSION, status: 'idle', cwd: process.cwd() }),
    );
    const url = await boot(home, [], null);
    await sessionsOf(url);

    const exited = new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => resolve(-1), FOLLOW_INTERVAL_MS * 2);
      child!.on('exit', (c) => {
        clearTimeout(timer);
        resolve(c);
      });
    });
    const res = await postHook(url, { hook_event_name: 'SessionEnd', session_id: SOLO_SESSION });
    expect(res.status).toBe(200);
    expect(await exited).toBe(0);
    child = null;
    const port = Number(new URL(url).port);
    expect((await readRecord(home, port, { kind: 'auto' })).watching).toEqual({ kind: 'auto' });
  }, 20_000);

  it('names the mode on the frame and on the row alike, and moves both up when a subagent lands', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    const modes = (s: TeamState) => [s.observedMode, s.sessions?.find((r) => r.current)?.observedMode];
    await sessionsOf(url);
    expect(modes(await snapshot(url))).toEqual(['solo', 'solo']);

    const sub = path.join(dir, 'projects', SLUG, SOLO_SESSION, 'subagents');
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(sub, 'agent-a1111222233334444.jsonl'), '');

    const tab = await openTab(url, SOLO_SESSION, 'tab-mode');
    const moved = await tab.until((s) => s.observedMode === 'subagents', FOLLOW_INTERVAL_MS * 3);
    tab.close();
    expect(modes(moved)).toEqual(['subagents', 'subagents']);
  }, 20_000);

  /** The transcript record a lead leaves when `team8-ai:tasks` decides its batch's mode. */
  const planLine = (mode: string): string =>
    `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'docs/team8-ai/runs/x.md', content: `mode: ${mode} — why` } }] } })}\n`;
  const said = (s: TeamState | SessionRow | undefined) => [s?.observedMode, s?.plannedMode];
  const ownRow = (s: TeamState) => s.sessions?.find((r) => r.current);

  it('says the same in the header and on the row of a session that adopted a team, on the console and on a read-only tab', async () => {
    const dir = await emptyHome();
    const LEFT = 'bbbbbbbb-0000-4000-8000-000000000002';
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    const slugDir = path.join(dir, 'projects', SLUG);
    await fs.mkdir(slugDir, { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(slugDir, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    // Its lead is gone; only the folder it shares with SOLO_SESSION ties it to anything running.
    await fs.writeFile(path.join(slugDir, `${LEFT}.jsonl`), planLine('workflow'));
    await fs.mkdir(path.join(dir, 'teams', 'session-bbbbbbbb'));
    await fs.writeFile(
      path.join(dir, 'teams', 'session-bbbbbbbb', 'config.json'),
      JSON.stringify({
        name: 'session-bbbbbbbb',
        leadAgentId: 'team-lead',
        leadSessionId: LEFT,
        members: ['team-lead', 'probe-left'].map((name) => ({ agentId: name, name, cwd: process.cwd() })),
      }),
    );

    const url = await boot(dir, ['--session', OTHER], null);
    expect((await sessionsOf(url)).map((r) => [r.id, r.team])).toEqual([[SOLO_SESSION, 'session-bbbbbbbb']]);
    const main = await openTab(url, OTHER, 'tab-main');
    const side = await openTab(url, SOLO_SESSION, 'tab-side');
    main.close();
    side.close();
    expect(side.first.readOnly).toBe(true);
    expect([said(side.first), said(ownRow(side.first))]).toEqual([['teammates', undefined], ['teammates', undefined]]);

    expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
    const state = await snapshot(url);
    expect([said(state), said(ownRow(state))]).toEqual([['teammates', undefined], ['teammates', undefined]]);
  }, 20_000);

  it('leaves nothing of the previous session’s mode or plan on the frame after a switch', async () => {
    const dir = await emptyHome();
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    const slugDir = path.join(dir, 'projects', SLUG);
    await fs.mkdir(path.join(slugDir, SOLO_SESSION, 'subagents'), { recursive: true });
    await fs.writeFile(path.join(slugDir, SOLO_SESSION, 'subagents', 'agent-a1111222233334444.jsonl'), '');
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(slugDir, `${SOLO_SESSION}.jsonl`), planLine('teammates'));
    await fs.writeFile(path.join(slugDir, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    await sessionsOf(url);
    const tab = await openTab(url, SOLO_SESSION, 'tab-one');
    try {
      expect([said(tab.first), said(ownRow(tab.first))]).toEqual([['subagents', 'teammates'], ['subagents', 'teammates']]);

      expect((await selectSession(url, OTHER, 'tab-one')).status).toBe(200);
      expect(said(await tab.until((s) => s.leadSessionId === OTHER))).toEqual(['solo', undefined]);
      expect(said(await tab.until((s) => s.leadSessionId === OTHER && s.switching === false))).toEqual(['solo', undefined]);

      expect((await selectSession(url, SOLO_SESSION, 'tab-one')).status).toBe(200);
      expect(said(await tab.until((s) => s.leadSessionId === SOLO_SESSION))).toEqual(['subagents', 'teammates']);
    } finally {
      tab.close();
    }
  }, 20_000);

  it('names the mode and plan of an ended team from the first frame after a switch to it', async () => {
    home = await layout();
    await fs.writeFile(path.join(home, 'projects', SLUG, `${LEAD_SESSION_B}.jsonl`), planLine('workflow'));
    const url = await boot(home);
    expect(await sessionsOf(url)).toEqual([]);
    const tab = await openTab(url, LEAD_SESSION, 'tab-one');
    const framesOf = async (lead: string) => {
      const seen: unknown[] = [];
      const note = (s: TeamState) => {
        if (s.leadSessionId === lead) seen.push(said(s));
        return s.leadSessionId === lead && s.switching === false;
      };
      expect((await selectSession(url, lead, 'tab-one')).status).toBe(200);
      await tab.until(note);
      return [...new Set(seen.map((x) => JSON.stringify(x)))];
    };
    try {
      expect(await framesOf(LEAD_SESSION_B)).toEqual([JSON.stringify(['teammates', 'workflow'])]);
      expect(await framesOf(LEAD_SESSION_C)).toEqual([JSON.stringify(['teammates', undefined])]);
    } finally {
      tab.close();
    }
  }, 20_000);

  it('stays on the team picked again while a switch away from it was still reading', async () => {
    home = await layout();
    await writeLiveSidecars(home, process.cwd());
    // Every read of the sessions runs `ps`, so a slow one holds the switch where it reads its target.
    const gate = path.join(home, 'hold-ps');
    const bin = path.join(home, 'bin');
    await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'ps'), `#!/bin/sh\nwhile [ -e '${gate}' ]; do sleep 0.05; done\nexec /bin/ps "$@"\n`, { mode: 0o755 });
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
    const url = await boot(home);
    vi.unstubAllEnvs();
    await sessionsOf(url);
    await fs.writeFile(gate, '');
    const away = selectTeam(url, TEAM_B);
    await expect.poll(async () => (await snapshot(url)).switching).toBe(true);
    expect((await selectTeam(url, TEAM)).status).toBe(200);
    await fs.rm(gate);
    expect((await away).status).toBe(409);
    const state = await snapshot(url);
    expect([state.teamName, state.watching, state.switching]).toEqual([TEAM, { kind: 'team', name: TEAM }, false]);
  }, 20_000);

  it('keeps the mode and plan on a read-only tab when its session ends', async () => {
    const dir = await emptyHome();
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    const slugDir = path.join(dir, 'projects', SLUG);
    await fs.mkdir(slugDir, { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(slugDir, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', OTHER], null);
    await sessionsOf(url);
    const main = await openTab(url, OTHER, 'tab-main');
    const side = await openTab(url, SOLO_SESSION, 'tab-side');
    try {
      expect([side.first.readOnly, ...said(side.first)]).toEqual([true, 'solo', undefined]);
      await fs.appendFile(path.join(slugDir, `${SOLO_SESSION}.jsonl`), planLine('teammates'));
      await fs.mkdir(path.join(slugDir, SOLO_SESSION, 'subagents'), { recursive: true });
      await fs.writeFile(path.join(slugDir, SOLO_SESSION, 'subagents', 'agent-a1111222233334444.jsonl'), '');
      expect(said(await side.until((s) => s.plannedMode !== undefined, FOLLOW_INTERVAL_MS * 3))).toEqual(['subagents', 'teammates']);

      await fs.rm(path.join(dir, 'sessions', `${process.pid}.json`));
      const ended = await side.until((s) => s.sessions?.length === 0, FOLLOW_INTERVAL_MS * 3);
      expect([ended.sessions, ...said(ended)]).toEqual([[], 'subagents', 'teammates']);
    } finally {
      main.close();
      side.close();
    }
  }, 30_000);

  it('gives a fork’s read-only tab the mode of the team it shows, and leaves the fork’s own row alone', async () => {
    const dir = await emptyHome();
    const PARENT = 'a1b2c3d4-0000-4000-8000-000000000001';
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    const slugDir = path.join(dir, 'projects', SLUG);
    await fs.mkdir(slugDir, { recursive: true });
    await writeTeamConfig(dir, 'session-a1b2c3d4', PARENT, 'probe-anc');
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(slugDir, `${SOLO_SESSION}.jsonl`), `${JSON.stringify({ forkedFrom: { sessionId: PARENT } })}\n${planLine('subagents')}`);
    await fs.writeFile(path.join(dir, 'sessions', `${process.ppid}.json`), JSON.stringify({ sessionId: PARENT, pid: process.ppid, cwd: process.cwd() }));
    await fs.writeFile(path.join(slugDir, `${PARENT}.jsonl`), '');
    await fs.writeFile(path.join(slugDir, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', OTHER], null);
    await sessionsOf(url);
    const main = await openTab(url, OTHER, 'tab-main');
    const { first, close } = await openTab(url, SOLO_SESSION, 'tab-side');
    main.close();
    close();
    expect([first.teamName, first.readOnly, ...said(first)]).toEqual(['session-a1b2c3d4', true, 'teammates', undefined]);
    const row = (id: string) => first.sessions?.find((r) => r.id === id);
    expect([row(PARENT)?.current, ...said(row(PARENT))]).toEqual([true, 'teammates', undefined]);
    expect([row(SOLO_SESSION)?.current, ...said(row(SOLO_SESSION))]).toEqual([true, 'solo', 'subagents']);
  }, 20_000);

  it('leaves a fork’s row alone on its read-only tab when the lead whose team it shows has ended', async () => {
    const dir = await emptyHome();
    const PARENT = 'a1b2c3d4-0000-4000-8000-000000000001';
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    const slugDir = path.join(dir, 'projects', SLUG);
    await fs.mkdir(slugDir, { recursive: true });
    await writeTeamConfig(dir, 'session-a1b2c3d4', PARENT, 'probe-anc');
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(path.join(slugDir, `${SOLO_SESSION}.jsonl`), `${JSON.stringify({ forkedFrom: { sessionId: PARENT } })}\n`);
    await fs.writeFile(path.join(slugDir, `${PARENT}.jsonl`), planLine('workflow'));
    await fs.writeFile(path.join(slugDir, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', OTHER], null);
    await sessionsOf(url);
    const main = await openTab(url, OTHER, 'tab-main');
    const { first, close } = await openTab(url, SOLO_SESSION, 'tab-side');
    main.close();
    close();
    expect([first.teamName, first.readOnly, ...said(first)]).toEqual(['session-a1b2c3d4', true, 'teammates', 'workflow']);
    expect(first.sessions?.map((r) => [r.id, r.current, ...said(r)])).toEqual([[SOLO_SESSION, true, 'solo', undefined]]);
  }, 20_000);

  it('says the same in the header and on the row of a re-keyed team, whose config names another lead', async () => {
    const dir = await rekeyedHome();
    const OTHER = '7e1b2c00-9d4e-4f1b-8a77-0c2e6b5d4a32';
    const slugDir = path.join(dir, 'projects', SLUG);
    await fs.writeFile(path.join(slugDir, `${SOLO_SESSION}.jsonl`), planLine('workflow'));
    await fs.writeFile(path.join(slugDir, `${OTHER}.jsonl`), assistantLine('66666666-6666-4666-8666-666666666666', 'other'));
    const url = await boot(dir, ['--session', OTHER], null);
    await sessionsOf(url);
    const main = await openTab(url, OTHER, 'tab-main');
    const { first, close } = await openTab(url, SOLO_SESSION, 'tab-side');
    main.close();
    close();
    expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
    for (const state of [first, await snapshot(url)]) {
      expect(state.teamName).toBe('rekeyed-team');
      expect([said(state), said(ownRow(state))]).toEqual([['teammates', 'workflow'], ['teammates', 'workflow']]);
    }
  }, 20_000);

  it('sends a plan decided by a headless session on screen, which has no row to change', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    const file = path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`);
    await fs.writeFile(file, `${JSON.stringify({ type: 'user', entrypoint: 'sdk-cli', message: { role: 'user', content: 'go' } })}\n`);
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    expect(await sessionsOf(url)).toEqual([]);
    const tab = await openTab(url, SOLO_SESSION, 'tab-one');
    try {
      expect(said(tab.first)).toEqual(['solo', undefined]);
      await fs.appendFile(file, planLine('teammates'));
      // The line itself reaches the tab at once, with the facts of the last tick.
      expect(said(await tab.until((s) => s.plannedMode !== undefined, FOLLOW_INTERVAL_MS * 3))).toEqual(['solo', 'teammates']);
    } finally {
      tab.close();
    }
  }, 20_000);

  it('names the harness on the frame and on every row, and knows no session of one it has no adapter for', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    const url = await boot(dir, ['--session', SOLO_SESSION], null);

    const rows = await sessionsOf(url);
    expect(rows.map((r) => [r.id, r.harness])).toEqual([[SOLO_SESSION, 'claude']]);
    const state = await snapshot(url);
    expect(state.harness).toBe('claude');
    expect(state.harnesses?.map((h) => h.label)).toEqual(['claude']);

    expect((await selectSession(url, `codex__${SOLO_SESSION}`)).status).toBe(404);
    expect((await snapshot(url)).watching).toEqual({ kind: 'session', id: SOLO_SESSION });
  }, 20_000);

  it('opens a session of another harness, follows it, and comes back to it with no record twice', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(
      path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`),
      assistantLine('44444444-4444-4444-4444-444444444444', SOLO_LINE),
    );
    await fs.mkdir(path.join(dir, 'codex'), { recursive: true });
    const history = path.join(dir, 'codex', 'demo.jsonl');
    await fs.writeFile(history, fakeRecord('said one'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null, FAKE_ENTRY);

    expect((await sessionsOf(url)).map((r) => r.id).sort()).toEqual([SOLO_SESSION, 'codex__demo'].sort());
    expect((await selectSession(url, 'codex__nobody')).status).toBe(404);

    expect((await selectSession(url, 'codex__demo')).status).toBe(200);
    const opened = await snapshot(url);
    expect(opened.harness).toBe('codex');
    expect(transcriptOf(opened, FAKE_AGENT)).toEqual(['said one']);
    await fs.appendFile(history, fakeRecord('said two'));
    expect(await waitForLine(url, FAKE_AGENT, 'said two', Date.now() + 5000)).toBe(true);

    expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
    // A feed of the session just left that still wrote would put this on the one opened.
    await fs.appendFile(history, fakeRecord('said late'));
    await new Promise((r) => setTimeout(r, 200));
    const back = await snapshot(url);
    expect(back.harness).toBe('claude');
    expect(back.agents.flatMap((a) => a.transcript.map((l) => l.text))).toEqual([SOLO_LINE]);
    // The frame draws no agent off its roster; the log, read by agent, would still hold one.
    const leaked = (await (await fetch(`${url}/api/history?agent=${FAKE_AGENT}`)).json()) as { lines: unknown[] };
    expect(leaked.lines).toEqual([]);

    await fs.appendFile(history, fakeRecord('said three'));
    expect((await selectSession(url, 'codex__demo')).status).toBe(200);
    expect(transcriptOf(await snapshot(url), FAKE_AGENT)).toEqual(['said one', 'said two', 'said late', 'said three']);
  }, 30_000);

  it('answers 409 unsupported to a brief request while a harness with no brief is on screen', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.mkdir(path.join(dir, 'codex'), { recursive: true });
    await fs.writeFile(path.join(dir, 'codex', 'demo.jsonl'), fakeRecord('said one'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null, FAKE_ENTRY);

    expect((await selectSession(url, 'codex__demo')).status).toBe(200);
    const res = await fetch(`${url}/api/sessions/codex__demo/brief`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'unsupported' });
  }, 30_000);

  it('gives a second tab a read-only view of a session of another harness', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.mkdir(path.join(dir, 'codex'), { recursive: true });
    const history = path.join(dir, 'codex', 'demo.jsonl');
    await fs.writeFile(history, fakeRecord('said one'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null, FAKE_ENTRY);

    const main = await openTab(url, SOLO_SESSION, 'one');
    const second = await openTab(url, 'codex__demo', 'two');
    try {
      expect(second.first.harness).toBe('codex');
      expect(second.first.readOnly).toBe(true);
      await fs.appendFile(history, fakeRecord('said two'));
      const state = await second.until((s) => transcriptOf(s, FAKE_AGENT).includes('said two'));
      expect(transcriptOf(state, FAKE_AGENT)).toEqual(['said one', 'said two']);
      expect((await snapshot(url)).harness).toBe('claude');
    } finally {
      main.close();
      second.close();
    }
  }, 30_000);

  it('keeps running, through the idle ticks and a SessionEnd, while it cannot read whether a session is running', async () => {
    home = await layout();
    await fs.rm(path.join(home, 'sessions'), { recursive: true });
    await fs.writeFile(path.join(home, 'sessions'), 'not a folder');
    const url = await boot(home, [], null);
    const exited = new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve('still running'), FOLLOW_INTERVAL_MS * (IDLE_EXIT_TICKS + 2));
      child!.on('exit', (code) => {
        clearTimeout(timer);
        child = null;
        resolve(`exited with ${code}`);
      });
    });
    expect((await postHook(url, { hook_event_name: 'SessionEnd', session_id: SOLO_SESSION })).status).toBe(200);
    expect(await exited).toBe('still running');
  }, FOLLOW_INTERVAL_MS * (IDLE_EXIT_TICKS + 5));
});

describe('the folder an inherited agent works in', () => {
  const row = (id: string, folder: string, team?: string) => ({ id, harness: 'claude', folder, ...(team ? { team } : {}) }) as SessionRow;

  it('is the shown session\'s, not a teammate row of the same team that comes first', () => {
    const rows = [row('mate', '/elsewhere', 'T'), row('lead', '/lead-folder', 'T')];
    expect(folderOfShown(rows, 'lead', '', 'T')).toBe('/lead-folder');
  });

  it('falls back to the row on screen when the shown id has no row, and to nothing when none is', () => {
    expect(folderOfShown([row('driver', '/d', 'T')], 'lead', '', 'T')).toBe('/d');
    expect(folderOfShown([row('other', '/o')], 'lead', '', 'T')).toBeUndefined();
  });
});
