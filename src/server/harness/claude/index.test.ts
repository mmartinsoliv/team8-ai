import { expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PastSession } from '../../../shared/domain';
import type { AgentUsageTotals, TranscriptPayload } from '../../project';
import type { EventSink } from '../contract';
import { harnessContract } from '../contract.testkit';
import { createClaudeHarness } from './index';

const CWD = '/Users/x/code/app';
const LIVE = 'aaaaaaaa-0000-4000-8000-000000000001';
const ENDED = 'bbbbbbbb-0000-4000-8000-000000000002';

async function world() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-harness-'));
  const projects = path.join(dir, 'projects');
  const sessions = path.join(dir, 'sessions');
  const transcript = async (id: string, entrypoint = 'cli') => {
    const folder = path.join(projects, CWD.replace(/[^a-zA-Z0-9]/g, '-'));
    await fs.mkdir(folder, { recursive: true });
    const record = { type: 'user', entrypoint, cwd: CWD, message: { role: 'user', content: 'hello' } };
    await fs.writeFile(path.join(folder, `${id}.jsonl`), `${JSON.stringify(record)}\n`);
    return id;
  };
  return {
    dir,
    harness: createClaudeHarness({ home: dir }),
    live: async (entrypoint?: string) => {
      await fs.mkdir(sessions, { recursive: true });
      await fs.writeFile(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: LIVE, cwd: CWD }));
      return transcript(LIVE, entrypoint);
    },
    ended: () => transcript(ENDED),
    record: (text: string) =>
      `${JSON.stringify({
        type: 'assistant', uuid: randomUUID(), timestamp: new Date().toISOString(), cwd: CWD,
        message: { role: 'assistant', content: [{ type: 'text', text }] },
      })}\n`,
    strange: `${JSON.stringify({ type: 'from-a-later-version', payload: { a: 1 } })}\n`,
    hookSamples: {
      permission: { hook_event_name: 'PermissionRequest', session_id: 's1', tool_name: 'Bash', tool_input: { command: 'ls' } },
      prompt: { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'hi' },
      foreign: { hook_event_name: 'PermissionRequest', harness: 'cursor', session_id: 'x' },
    },
    write: (id: string, raw: string) =>
      fs.appendFile(path.join(projects, CWD.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`), raw),
    close: () => fs.rm(dir, { recursive: true, force: true }),
  };
}

const putTeam = async (dir: string, name: string, leadSessionId: string | undefined, members = 2) => {
  await fs.mkdir(path.join(dir, 'teams', name), { recursive: true });
  await fs.writeFile(path.join(dir, 'teams', name, 'config.json'), JSON.stringify({
    name, createdAt: Date.now(), leadAgentId: 'team-lead', leadSessionId,
    members: Array.from({ length: members }, (_, i) => ({ agentId: i ? `a${i}` : 'team-lead', name: i ? `a${i}` : 'team-lead', cwd: CWD })),
  }));
};

harnessContract('claude', world);

it('fails rather than answer zero when the sessions folder cannot be read', async () => {
  const w = await world();
  try {
    await w.live();
    await w.harness.listLive('');
    await fs.rm(path.join(w.dir, 'sessions'), { recursive: true });
    await fs.writeFile(path.join(w.dir, 'sessions'), 'not a folder');
    await expect(w.harness.listLive('')).rejects.toThrow('ENOTDIR');
    await expect(w.harness.running()).rejects.toThrow('ENOTDIR');
    await expect(w.harness.listPast()).rejects.toThrow('ENOTDIR');
  } finally {
    await w.close();
  }
});

it('counts a headless run as running, and gives it no row', async () => {
  const w = await world();
  try {
    await w.live('sdk-cli');
    expect(await w.harness.listLive('')).toMatchObject({ rows: [], running: 1 });
  } finally {
    await w.close();
  }
});

it('counts a sidecar it cannot read while its process lives, so the session ending beside it is not the last', async () => {
  const w = await world();
  try {
    await w.live();
    const unreadable = (pid: number) => fs.mkdir(path.join(w.dir, 'sessions', `${pid}.json`));
    await unreadable(spawnSync(process.execPath, ['-e', '']).pid);
    expect(await w.harness.running(LIVE)).toBe(0);
    await unreadable(process.ppid);
    expect(await w.harness.running(LIVE)).toBe(1);
    const { rows, running } = await w.harness.listLive('');
    expect(rows.map((r) => r.id)).toEqual([LIVE]);
    expect(running).toBe(2);
  } finally {
    await w.close();
  }
});

it('never takes a running session for an ended one, whichever read of the sessions folder fails', async () => {
  const w = await world();
  const readdir = fs.readdir.bind(fs) as (...args: unknown[]) => Promise<never>;
  try {
    await w.live();
    for (const failing of [1, 2]) {
      for (const [ask, right] of [
        [() => w.harness.running(), 1],
        [async () => (await w.harness.listLive('')).running, 1],
        [async () => (await w.harness.listPast()).length, 0],
      ] as [() => Promise<number>, number][]) {
        let reads = 0;
        const spy = vi.spyOn(fs, 'readdir').mockImplementation(((...args: unknown[]) =>
          args[0] === path.join(w.dir, 'sessions') && ++reads === failing
            ? Promise.reject(Object.assign(new Error('too many open files'), { code: 'EMFILE' }))
            : readdir(...args)) as typeof fs.readdir);
        const answer = await ask().catch((err: NodeJS.ErrnoException) => err.code);
        spy.mockRestore();
        expect(answer).toBe(failing === 1 ? 'EMFILE' : right);
      }
    }
  } finally {
    vi.restoreAllMocks();
    await w.close();
  }
});

it('opens a session as the team it leads, and that team by its name', async () => {
  const w = await world();
  try {
    await w.live();
    await putTeam(w.dir, 'session-mine', LIVE, 3);
    const target = { key: 'session-mine', team: 'session-mine', session: LIVE, about: LIVE, members: 3, known: true };
    expect(await w.harness.look().resolve(LIVE)).toEqual(target);
    expect(await w.harness.look().resolveTeam('session-mine')).toEqual({ target });
    expect(await w.harness.look().preferred('')).toEqual(target);
    expect((await w.harness.look().facts(LIVE, 3)).observedMode).toBe('teammates');
  } finally {
    await w.close();
  }
});

it('follows the session that drives a re-keyed team, whose config names one with no files', async () => {
  const w = await world();
  try {
    await w.live();
    await putTeam(w.dir, 'session-rekeyed', 'no-such-session');
    const subagents = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'), LIVE, 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(path.join(subagents, 'agent-aprobe-1111111111111111.meta.json'), JSON.stringify({
      agentType: 'probe', description: 'x', name: 'a1', spawnDepth: 0, model: 'm', taskKind: 'in_process_teammate', teamName: 'session-rekeyed',
    }));
    expect(await w.harness.look().resolve(LIVE)).toMatchObject({
      key: 'session-rekeyed', session: 'no-such-session', about: LIVE, members: 2, known: true,
    });
  } finally {
    await w.close();
  }
});

it('keeps auto on the live team it shows, though a newer one is live too', async () => {
  const w = await world();
  try {
    await putTeam(w.dir, 'session-old', 'lead-old');
    await putTeam(w.dir, 'session-new', 'lead-new');
    const newest = await w.harness.look().preferred('');
    const other = newest?.key === 'session-old' ? 'session-new' : 'session-old';
    expect((await w.harness.look().preferred(other))?.key).toBe(other);
  } finally {
    await w.close();
  }
});

it('says why a team cannot be opened, and boots waiting on one that is not written yet', async () => {
  const w = await world();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await w.harness.look().resolveTeam('later')).toEqual({ missing: 'no team later' });
    expect(await w.harness.initial({ team: 'later', session: LIVE })).toEqual({
      key: 'later', team: 'later', session: LIVE, about: LIVE, members: 1, known: false,
    });
    await fs.mkdir(path.join(w.dir, 'teams', 'broken'), { recursive: true });
    expect(await w.harness.look().resolveTeam('broken')).toEqual({ missing: 'teams/broken/config.json is missing or unreadable' });
  } finally {
    error.mockRestore();
    await w.close();
  }
});

it('answers the follower without reading the sessions folder again', async () => {
  const w = await world();
  try {
    await w.live();
    const { look } = await w.harness.listLive('');
    const reads = vi.spyOn(fs, 'readdir');
    await look.resolve(LIVE);
    await look.facts(LIVE, 1);
    expect(reads.mock.calls.filter(([dir]) => dir === path.join(w.dir, 'sessions'))).toEqual([]);
  } finally {
    vi.restoreAllMocks();
    await w.close();
  }
});

it('opens a fork of a lead as that lead\'s team, about the fork', async () => {
  const w = await world();
  try {
    await w.ended();
    await putTeam(w.dir, 'session-forked', ENDED);
    const fork = 'cccccccc-0000-4000-8000-000000000003';
    const folder = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'));
    await fs.writeFile(path.join(folder, `${fork}.jsonl`), `${JSON.stringify({ type: 'user', forkedFrom: { sessionId: ENDED } })}\n`);
    await fs.rm(path.join(folder, `${ENDED}.jsonl`));
    expect(await w.harness.look().resolve(fork)).toMatchObject({ key: 'session-forked', session: ENDED, about: fork });
  } finally {
    await w.close();
  }
});

it('boots on the session that came with a team whose config names no lead', async () => {
  const w = await world();
  try {
    await putTeam(w.dir, 'session-leadless', undefined);
    expect(await w.harness.initial({ team: 'session-leadless', session: LIVE })).toMatchObject({
      key: 'session-leadless', session: LIVE, about: LIVE, members: 2, known: true,
    });
  } finally {
    await w.close();
  }
});

it('reads the name, branch and plan off the session\'s own files', async () => {
  const w = await world();
  try {
    await w.live();
    const transcript = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'), `${LIVE}.jsonl`);
    await fs.appendFile(transcript, `${JSON.stringify({ type: 'custom-title', customTitle: 'from the transcript' })}\n${JSON.stringify({ type: 'user', gitBranch: 'topic' })}\n`);
    expect(await w.harness.look().facts(LIVE, 1)).toMatchObject({ sessionName: 'from the transcript', branch: 'topic', observedMode: 'solo' });
    await fs.writeFile(path.join(w.dir, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: LIVE, cwd: CWD, name: 'renamed' }));
    expect((await w.harness.look().facts(LIVE, 1)).sessionName).toBe('renamed');
    expect(await w.harness.look().facts('', 1)).toEqual({});
    expect((await w.harness.look().facts('', 2)).observedMode).toBe('teammates');
  } finally {
    await w.close();
  }
});

it('hands over the script of a run already shown, and of no other', async () => {
  const w = await world();
  try {
    await w.live();
    const scripts = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'), LIVE, 'workflows', 'scripts');
    await fs.mkdir(scripts, { recursive: true });
    await fs.writeFile(path.join(scripts, 'audit-wf_1.js'), 'run()');
    expect(await w.harness.workflowScript!(LIVE, 'wf_1', new Set(['wf_1']))).toMatchObject({ source: 'as-executed', script: 'run()' });
    expect(await w.harness.workflowScript!(LIVE, 'wf_1', new Set())).toBeNull();
    expect(await w.harness.workflowScript!('nobody', 'wf_1', new Set(['wf_1']))).toBeNull();
  } finally {
    await w.close();
  }
});

it('reports the team a console started on nothing sees formed, and the real lead of a re-keyed one', async () => {
  const w = await world();
  const changes: { team?: string; session: string }[] = [];
  const sink = { append: () => ({ seq: 0, ts: 0, kind: 'roster' as const, payload: {} }), replay: () => [] };
  const feed = w.harness.open(undefined, sink, { onTarget: (t) => changes.push(t) });
  try {
    await feed.load();
    expect(changes).toEqual([]);
    await w.live();
    const subagents = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'), LIVE, 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(path.join(subagents, 'agent-aa1-1111111111111111.meta.json'), JSON.stringify({
      agentType: 'a1', description: 'x', name: 'a1', spawnDepth: 0, model: 'm', taskKind: 'in_process_teammate', teamName: 'session-formed',
    }));
    await putTeam(w.dir, 'session-formed', 'no-such-session');
    await feed.load();
    await vi.waitFor(() => expect(changes).toEqual([{ team: 'session-formed', session: 'no-such-session' }, { session: LIVE }]), { timeout: 5000 });
  } finally {
    feed.close();
    await w.close();
  }
});

it('stays on a session without a team when an unrelated team forms', async () => {
  const w = await world();
  const changes: { team?: string; session: string }[] = [];
  const sink: EventSink = { append: (kind, payload) => ({ seq: 0, ts: 0, kind, payload }), replay: () => [] };
  try {
    await w.live();
    const feed = w.harness.open(await w.harness.look().resolve(LIVE), sink, { onTarget: (t) => changes.push(t) });
    try {
      await feed.load();
      await putTeam(w.dir, 'session-other', 'another-lead');
      await feed.load();
      expect(changes).toEqual([]);
    } finally {
      feed.close();
    }
  } finally {
    await w.close();
  }
});

it('keeps counting the spend from before a reopen', async () => {
  const w = await world();
  const totals: (AgentUsageTotals | undefined)[] = [];
  const sink: EventSink = {
    append(kind, payload) {
      if (kind === 'transcript') totals.push((payload as TranscriptPayload).totals);
      return { seq: 0, ts: 0, kind, payload };
    },
    replay: () => [],
  };
  const spend = (id: string, input_tokens: number) =>
    w.write(LIVE, `${JSON.stringify({
      type: 'assistant', uuid: randomUUID(), timestamp: new Date().toISOString(), cwd: CWD,
      message: { id, role: 'assistant', model: 'm', usage: { input_tokens, output_tokens: 1 }, content: [{ type: 'text', text: id }] },
    })}\n`);
  try {
    await w.live();
    const target = await w.harness.look().resolve(LIVE);
    await spend('one', 10);
    const first = w.harness.open(target, sink);
    await first.load();
    const marker = first.close();
    expect(totals.at(-1)?.tokens).toBe(11);
    await spend('two', 20);
    const second = w.harness.open(target, sink, { marker });
    try {
      await second.load();
      expect(totals.at(-1)?.tokens).toBe(32);
    } finally {
      second.close();
    }
  } finally {
    await w.close();
  }
});

it('builds the command that resumes an ended session from the folder it started in', () => {
  const claude = createClaudeHarness({ home: '/nowhere' });
  expect(claude.resume?.({ id: 'x', resumeFrom: "/code/it's here" } as PastSession)).toBe("cd '/code/it'\\''s here' && claude --resume x");
});

it('sends a teammate message through the mailbox it was built with', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-home-'));
  try {
    await fs.mkdir(path.join(home, 'teams', 'team-a'), { recursive: true });
    const claude = createClaudeHarness({ home });
    const { msgId } = (await claude.messaging!.send('team-a', 'probe', { text: 'hi' })) as { msgId: string };
    const inbox = JSON.parse(await fs.readFile(path.join(home, 'teams', 'team-a', 'inboxes', 'probe.json'), 'utf8'));
    expect(inbox[0]).toMatchObject({ text: 'hi', msg_id: msgId });
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});
