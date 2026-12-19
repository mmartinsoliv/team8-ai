import { expect, it } from 'vitest';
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
  const transcript = async (id: string) => {
    const folder = path.join(projects, CWD.replace(/[^a-zA-Z0-9]/g, '-'));
    await fs.mkdir(folder, { recursive: true });
    const record = { type: 'user', entrypoint: 'cli', cwd: CWD, message: { role: 'user', content: 'hello' } };
    await fs.writeFile(path.join(folder, `${id}.jsonl`), `${JSON.stringify(record)}\n`);
    return id;
  };
  return {
    dir,
    harness: createClaudeHarness({ teams: path.join(dir, 'teams'), sessions, projects }),
    live: async () => {
      await fs.mkdir(sessions, { recursive: true });
      await fs.writeFile(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: LIVE, cwd: CWD }));
      return transcript(LIVE);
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
