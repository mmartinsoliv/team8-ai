import { expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
    harness: createClaudeHarness({ teams: path.join(dir, 'teams'), sessions, projects }),
    live: async (entrypoint?: string) => {
      await fs.mkdir(sessions, { recursive: true });
      await fs.writeFile(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: LIVE, cwd: CWD }));
      return transcript(LIVE, entrypoint);
    },
    ended: () => transcript(ENDED),
    close: () => fs.rm(dir, { recursive: true, force: true }),
  };
}

harnessContract('claude', world);

it('keeps the walk its last listing made, for the follower', async () => {
  const w = await world();
  try {
    expect(w.harness.lastWalk()).toBeUndefined();
    await w.live();
    await w.harness.listLive('');
    expect([...w.harness.lastWalk()!.sessions.live]).toEqual([LIVE]);
  } finally {
    await w.close();
  }
});

it('fails rather than answer zero when the sessions folder cannot be read', async () => {
  const w = await world();
  try {
    await w.live();
    await w.harness.listLive('');
    await fs.rm(path.join(w.dir, 'sessions'), { recursive: true });
    await fs.writeFile(path.join(w.dir, 'sessions'), 'not a folder');
    await expect(w.harness.listLive('')).rejects.toThrow('ENOTDIR');
    expect(w.harness.lastWalk()).toBeUndefined();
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
    expect(await w.harness.listLive('')).toEqual({ rows: [], running: 1 });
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
