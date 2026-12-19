import { describe, expect, it } from 'vitest';
import type { PastSession, SessionRow } from '../../shared/domain';
import { parseSessionKey } from '../../shared/harness';
import type { Harness } from './contract';

export interface HarnessWorld {
  harness: Harness;
  /** Makes one session run, or end, and answers with its key. Each is called at most once. */
  live(): Promise<string>;
  ended(): Promise<string>;
  close(): Promise<void>;
}

/** What every adapter has to get right, whatever its files look like. */
export function harnessContract(name: string, open: () => Promise<HarnessWorld>): void {
  describe(`${name} keeps the harness contract`, () => {
    const inWorld = async (check: (w: HarnessWorld) => Promise<void>) => {
      const world = await open();
      try {
        await check(world);
      } finally {
        await world.close();
      }
    };

    it('lists nothing on an empty machine', () =>
      inWorld(async ({ harness }) => {
        expect(await harness.listLive('')).toEqual({ rows: [], running: 0 });
        expect(await harness.running()).toBe(0);
        expect(await harness.listPast()).toEqual([]);
      }));

    it('lists a running session as live only, under a key that names its harness', () =>
      inWorld(async ({ harness, live }) => {
        const key = await live();
        const { rows, running } = await harness.listLive(key);
        expect(rows.map((r) => r.id)).toEqual([key]);
        expect(rows[0]).toMatchObject({ harness: harness.info.id, current: true });
        expect(parseSessionKey(key).harness).toBe(harness.info.id);
        expect(running).toBe(1);
        expect((await harness.listLive('')).rows[0].current).toBe(false);
        expect(await harness.listPast()).toEqual([]);
      }));

    it('leaves out the session that is ending', () =>
      inWorld(async ({ harness, live }) => {
        const key = await live();
        expect(await harness.running()).toBe(1);
        expect(await harness.running(key)).toBe(0);
      }));

    it('lists an ended session as ended only', () =>
      inWorld(async ({ harness, ended }) => {
        const key = await ended();
        expect((await harness.listPast()).map((r) => [r.id, r.harness])).toEqual([[key, harness.info.id]]);
        expect((await harness.listLive('')).rows).toEqual([]);
      }));
  });
}

export const liveRow = (over: Partial<SessionRow> = {}): SessionRow => ({
  id: 'codex__live', harness: 'codex', title: 'live', observedMode: 'solo', members: 1, folder: '/code/app', busy: false, current: false, ...over,
});
export const pastRow = (over: Partial<PastSession> = {}): PastSession => ({
  id: 'codex__past', harness: 'codex', title: 'past', observedMode: 'solo', folder: '/code/app', resumeFrom: '/code/app', endedAt: 1, ...over,
});

/** An adapter over two arrays. Replace a method to make it fail. */
export function fakeHarness(live: SessionRow[] = [], past: PastSession[] = []): Harness {
  return {
    info: {
      id: 'codex',
      label: 'fake codex',
      capabilities: {
        teams: false, workflows: false, messaging: false, approvals: true, tasks: false,
        tokenUsage: true, cost: false, exactTimestamps: true, brief: false,
      },
    },
    listLive: async (current) => ({ rows: live.map((r) => ({ ...r, current: r.id === current })), running: live.length }),
    running: async (except) => live.filter((r) => r.id !== except).length,
    listPast: async () => [...past],
  };
}
