import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PastSession, Repo } from '../../shared/domain';
import { parseSessionKey } from '../../shared/harness';
import type { Harness, Look, SessionTarget } from './contract';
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
    hookSamples: {
      permission: { event: 'ask', session: 's1', tool: 'Bash', input: { command: 'ls' } },
      prompt: { event: 'prompt', session: 's1', text: 'hi' },
      foreign: { event: 'ask', harness: 'cursor' },
    },
    write: (key, raw) => fs.appendFile(path.join(dir, `${parseSessionKey(key).id}.jsonl`), raw),
    close: () => fs.rm(dir, { recursive: true, force: true }),
  };
});

const claudeLike = (over: Partial<Harness> = {}): Harness => {
  const base = fakeHarness([liveRow({ id: 'a', harness: 'claude' })], [pastRow({ id: 'old', harness: 'claude', endedAt: 5 })]);
  return { ...base, info: { ...base.info, id: 'claude', label: 'claude', capabilities: { ...base.info.capabilities } }, ...over };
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

const target = (key: string): SessionTarget => ({ key, team: key, session: 'lead', about: 'lead', members: 2, known: true });
const lookWith = (over: Partial<Look>): Look => ({ ...fakeHarness().look(), ...over });

it('finds the adapter a session key names, and none for a harness it has no adapter for', () => {
  const claude = claudeLike();
  const codex = fakeHarness();
  const registry = createRegistry([claude, codex]);
  expect(registry.find('a')).toBe(claude);
  expect(registry.find('codex__a')).toBe(codex);
  expect(registry.find('cursor__a')).toBeUndefined();
});

it('finds the translator for a harness id, and Claude Code when none is named', () => {
  const codex = fakeHarness();
  // Its own translator, so finding the wrong adapter's shows.
  const claude = { ...fakeHarness(), info: { ...fakeHarness().info, id: 'claude' as const }, hooks: { ...codex.hooks } };
  const registry = createRegistry([codex, claude]);
  expect(registry.translatorFor('codex')).toBe(codex.hooks);
  expect(registry.translatorFor(undefined)).toBe(claude.hooks);
  expect(registry.translatorFor('cursor')).toBeUndefined();
});

it('gives the look behind each listing, and none for an adapter that failed', async () => {
  const codex = fakeHarness([liveRow()]);
  const { looks } = await createRegistry([claudeLike({ listLive: broken }), codex]).listLive('');
  expect([...looks.keys()]).toEqual(['codex']);
  expect(looks.get('codex')).toBe(codex.look());
});

it('starts on the first adapter with something to show, and asks only its own about a session', async () => {
  const codex = fakeHarness([liveRow()]);
  const registry = createRegistry([claudeLike({ initial: async ({ session }) => (session ? target('wrong') : undefined) }), codex]);
  expect(await registry.initial({ session: 'codex__live' })).toMatchObject({ key: 'codex__live', known: true });
  expect(await registry.initial({})).toBeUndefined();
  const both = createRegistry([claudeLike({ initial: async () => target('mine') }), { ...codex, initial: async () => target('late') }]);
  expect((await both.initial({}))?.key).toBe('mine');
});

it('opens a team by name from whichever adapter has it, or gives the first reason', async () => {
  const teams = { ...fakeHarness().info.capabilities, teams: true };
  const claude = claudeLike({ look: () => lookWith({ resolveTeam: async () => ({ missing: 'config unreadable' }) }) });
  claude.info.capabilities.teams = true;
  const other = { ...fakeHarness(), info: { ...fakeHarness().info, capabilities: teams }, look: () => lookWith({ resolveTeam: async (n) => ({ target: target(n) }) }) };
  expect(await createRegistry([claude, other]).resolveTeam('t')).toEqual({ target: target('t') });
  expect(await createRegistry([claude, fakeHarness()]).resolveTeam('t')).toEqual({ missing: 'config unreadable' });
  expect(await createRegistry([fakeHarness()]).resolveTeam('t')).toEqual({ missing: 'no team t' });
});

it('picks for auto in adapter order, and stays put while an earlier adapter cannot be read', async () => {
  const registry = createRegistry([claudeLike(), fakeHarness()]);
  const none = lookWith({ preferred: async () => undefined });
  const some = lookWith({ preferred: async () => target('theirs') });
  expect((await registry.preferred(new Map([['claude', none], ['codex', some]]), ''))?.key).toBe('theirs');
  expect(await registry.preferred(new Map([['codex', some]]), '')).toBeUndefined();
});

describe('the repository on a session', () => {
  const api: Repo = { key: 'K', name: 'api', root: '/r/api', worktree: false };
  const repos = { of: async (folder: string) => (folder.startsWith('/r/api') ? api : undefined) };
  const codex = () => fakeHarness(
    [liveRow({ id: 'codex__in', folder: '/r/api/src' }), liveRow({ id: 'codex__out', folder: '/tmp/x' })],
    [pastRow({ id: 'codex__old', folder: '/r/api' }), pastRow({ id: 'codex__loose', folder: '/tmp/y' })],
  );

  it('puts it on each live row and each ended session, and leaves it off outside git', async () => {
    const registry = createRegistry([codex()], repos);
    const { rows } = await registry.listLive('');
    expect(rows.find((r) => r.id === 'codex__in')?.repo).toEqual(api);
    expect(rows.find((r) => r.id === 'codex__out')).not.toHaveProperty('repo');
    const past = await registry.listPast();
    expect(past.find((r) => r.id === 'codex__old')?.repo).toEqual(api);
    expect(past.find((r) => r.id === 'codex__loose')).not.toHaveProperty('repo');
  });

  it('costs a row its repository, and nothing more, when its lookup fails', async () => {
    const half = { of: async (folder: string) => { if (folder === '/tmp/x') throw new Error('unreadable'); return repos.of(folder); } };
    const { rows } = await createRegistry([codex()], half).listLive('');
    expect(rows.map((r) => r.id).sort()).toEqual(['codex__in', 'codex__out']);
    expect(rows.find((r) => r.id === 'codex__in')?.repo).toEqual(api);
    expect(rows.find((r) => r.id === 'codex__out')?.repo).toBeUndefined();
  });

  it('keeps it on the rows it holds when a listing fails', async () => {
    let fail = false;
    const flaky = { ...codex(), listLive: async (current: string) => { if (fail) throw new Error('x'); return codex().listLive(current); } };
    const registry = createRegistry([flaky], repos);
    await registry.listLive('');
    fail = true;
    const { rows } = await registry.listLive('');
    expect(rows.find((r) => r.id === 'codex__in')?.repo).toEqual(api);
  });
});

it('gives an ended session the resume command of the adapter that listed it, and none when the adapter has none', async () => {
  const withResume = { ...fakeHarness([], [pastRow({ id: 'codex__a' })]), resume: (row: PastSession) => `resume ${row.id}` };
  const without = { ...fakeHarness([], [pastRow({ id: 'codex__b', harness: 'codex' })]), info: { ...fakeHarness().info, id: 'cursor' as const } };
  const past = await createRegistry([withResume, without]).listPast();
  expect(past.find((r) => r.id === 'codex__a')?.resume).toBe('resume codex__a');
  expect(past.find((r) => r.id === 'codex__b')?.resume).toBeUndefined();
});
