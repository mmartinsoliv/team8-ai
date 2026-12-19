import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseSessionKey } from '../../shared/harness';
import type { Harness } from './contract';
import { fakeHarness, fakeRecord, harnessContract, liveRow, pastRow } from './contract.testkit';
import { createRegistry } from './registry';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

harnessContract('the fake adapter', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-harness-'));
  const live = [] as ReturnType<typeof liveRow>[];
  const past = [] as ReturnType<typeof pastRow>[];
  return {
    harness: fakeHarness(live, past, dir),
    live: async () => (live.push(liveRow()), 'codex__live'),
    ended: async () => (past.push(pastRow()), 'codex__past'),
    record: fakeRecord,
    strange: '{"kind":"from-a-later-version"}\n',
    write: (key, raw) => fs.appendFile(path.join(dir, `${parseSessionKey(key).id}.jsonl`), raw),
    close: () => fs.rm(dir, { recursive: true, force: true }),
  };
});

const claudeLike = (over: Partial<Harness> = {}): Harness => {
  const base = fakeHarness([liveRow({ id: 'a', harness: 'claude' })], [pastRow({ id: 'old', harness: 'claude', endedAt: 5 })]);
  return { ...base, info: { ...base.info, id: 'claude', label: 'claude' }, ...over };
};
const broken = () => Promise.reject(new Error('unreadable'));

it('merges live rows in adapter order and ended ones newest first', async () => {
  const registry = createRegistry([claudeLike(), fakeHarness([liveRow()], [pastRow({ endedAt: 9 })])]);
  expect(registry.infos.map((i) => i.label)).toEqual(['claude', 'fake codex']);
  expect(await registry.listLive('')).toMatchObject({ rows: [{ id: 'a' }, { id: 'codex__live' }], running: 2, complete: true });
  expect((await registry.listPast()).map((r) => r.id)).toEqual(['codex__past', 'old']);
  expect(await registry.running('a')).toEqual({ running: 1, complete: true });
});

it('keeps the last good live rows of an adapter that fails, and says the count is incomplete', async () => {
  const claude = claudeLike();
  const registry = createRegistry([claude, fakeHarness([liveRow()])]);
  await registry.listLive('');
  claude.listLive = broken;
  claude.running = broken;
  expect(await registry.listLive('')).toMatchObject({ rows: [{ id: 'a' }, { id: 'codex__live' }], running: 1, complete: false });
  expect(await registry.running()).toEqual({ running: 1, complete: false });
});

it('contributes nothing live from an adapter that never answered', async () => {
  const registry = createRegistry([claudeLike({ listLive: broken }), fakeHarness([liveRow()])]);
  expect((await registry.listLive('')).rows.map((r) => r.id)).toEqual(['codex__live']);
});

it('lists the ended sessions it can read, and fails only when it can read none', async () => {
  const bad = claudeLike({ listPast: broken });
  expect((await createRegistry([bad, fakeHarness([], [pastRow()])]).listPast()).map((r) => r.id)).toEqual(['codex__past']);
  await expect(createRegistry([bad]).listPast()).rejects.toThrow('no harness could list its ended sessions');
});

it('flags the row on screen now, even on the rows it kept from before a switch', async () => {
  const claude = claudeLike({
    listLive: async () => ({
      rows: [liveRow({ id: 'a', harness: 'claude', current: true }), liveRow({ id: 'b', harness: 'claude', team: 'crew' })],
      running: 2,
      look: fakeHarness().look(),
    }),
  });
  const registry = createRegistry([claude]);
  await registry.listLive('a');
  claude.listLive = broken;
  const currentOf = async (current: string) =>
    (await registry.listLive(current)).rows.filter((r) => r.current).map((r) => r.id);
  expect(await currentOf('b')).toEqual(['b']);
  expect(await currentOf('crew')).toEqual(['b']);
  expect(await currentOf('')).toEqual([]);
});
