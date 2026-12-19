import { describe, expect, it } from 'vitest';
import { parseSessionKey, sessionKey } from '../../shared/harness';
import type { Harness } from './contract';

export { fakeHarness, liveRow, pastRow } from './fake.testkit';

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
        expect(await harness.listLive('')).toMatchObject({ rows: [], running: 0 });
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

    it('says what a session opens as, live or ended', () =>
      inWorld(async ({ harness, live, ended }) => {
        for (const key of [await live(), await ended()]) {
          const target = await harness.look().resolve(key);
          expect(target).toMatchObject({ key, session: key, about: key, members: 1, known: true });
          expect(target.team).toBeUndefined();
          expect((await harness.look().facts(key, 1)).observedMode).toBe('solo');
          expect(await harness.initial({ session: key })).toEqual(target);
        }
      }));

    it('does not know a session with nothing on disk, and can still name it', () =>
      inWorld(async ({ harness }) => {
        const key = sessionKey(harness.info.id, 'nobody');
        expect(await harness.look().resolve(key)).toMatchObject({ key, session: key, known: false });
        expect(await harness.look().facts(key, 1)).not.toHaveProperty('observedMode');
        expect(await harness.initial({})).toBeUndefined();
        expect(await harness.look().preferred('')).toBeUndefined();
        expect(await harness.look().resolveTeam('nobody')).toHaveProperty('missing');
      }));

    it('answers from the read its listing made', () =>
      inWorld(async ({ harness, live }) => {
        const key = await live();
        const { look } = await harness.listLive('');
        expect(await look.resolve(key)).toMatchObject({ key, known: true });
      }));
  });
}
