import { describe, expect, it, vi } from 'vitest';
import { parseSessionKey, sessionKey } from '../../shared/harness';
import { toTranscriptLines } from '../../shared/transcript';
import type { TranscriptPayload } from '../project';
import type { StoredEvent } from '../store';
import type { EventSink, Harness, ResumeMarker } from './contract';

export { fakeHarness, fakeHooks, fakeRecord, liveRow, pastRow } from './fake.testkit';

export interface HarnessWorld {
  harness: Harness;
  /** Makes one session run, or end, and answers with its key. Each is called at most once. */
  live(): Promise<string>;
  ended(): Promise<string>;
  /** One line of a session's history in this harness's own shape, in which the agent says `text`. */
  record(text: string): string;
  /** A line of a kind no version of the adapter knows. */
  strange: string;
  /** Appends to a session's history exactly as given. */
  write(key: string, raw: string): Promise<void>;
  /**
   * Payloads in this harness's own shape. `permission` is what it sends before
   * an action that may need the user; `foreign` shows it belongs to another harness.
   */
  hookSamples: { permission: unknown; prompt: unknown; foreign: unknown };
  close(): Promise<void>;
}

/** Opens a session into memory. `said` counts every event, so a record read twice shows twice. */
async function follow(harness: Harness, key: string | undefined, marker?: ResumeMarker) {
  const events: StoredEvent[] = [];
  const sink: EventSink = {
    append(kind, payload, agent) {
      const ev: StoredEvent = { seq: events.length + 1, ts: Date.now(), kind, agent, payload };
      events.push(ev);
      return ev;
    },
    replay: () => [...events],
  };
  const target = key === undefined ? undefined : await harness.look().resolve(key);
  const feed = harness.open(target, sink, { marker });
  await feed.load();
  const transcripts = () => events.filter((e) => e.kind === 'transcript').map((e) => e.payload as TranscriptPayload);
  const said = () =>
    transcripts()
      .flatMap((p) => p.records)
      .flatMap((r) => toTranscriptLines(r).map((l) => l.text))
      .filter((text) => text.startsWith('said '));
  /** Reads the session's own agent, and so waits for any read of it already running. */
  const readNow = () => feed.activity(transcripts()[0].agent);
  return { feed, said, readNow };
}

const arrives = (said: () => string[], texts: string[], timeout = 5000) =>
  vi.waitFor(() => expect(said()).toEqual(texts), { timeout, interval: 25 });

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

    it('offers messaging exactly when it declares the capability', () =>
      inWorld(async (w) => {
        expect(w.harness.messaging !== undefined).toBe(w.harness.info.capabilities.messaging);
      }));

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

    it('loads what was said before it was opened, then follows, each record once', () =>
      inWorld(async ({ harness, live, write, record }) => {
        const key = await live();
        await write(key, record('said one'));
        const { feed, said, readNow } = await follow(harness, key);
        try {
          expect(said()).toEqual(['said one']);
          await write(key, record('said two'));
          await arrives(said, ['said one', 'said two']);
          await write(key, record('said three'));
          await readNow();
          expect(said()).toEqual(['said one', 'said two', 'said three']);
          await feed.load();
          // Only that an unknown agent does not throw.
          await feed.activity('nobody');
          expect(said()).toEqual(['said one', 'said two', 'said three']);
        } finally {
          feed.close();
        }
      }));

    it('ignores a record it does not know, and waits for a half-written one', () =>
      inWorld(async ({ harness, live, write, record, strange }) => {
        const key = await live();
        await write(key, strange + record('said one'));
        const { feed, said, readNow } = await follow(harness, key);
        try {
          expect(said()).toEqual(['said one']);
          const next = record('said two');
          await write(key, next.slice(0, 20));
          // The half must have been read, or the next line proves nothing.
          await readNow();
          expect(said()).toEqual(['said one']);
          await write(key, next.slice(20));
          await arrives(said, ['said one', 'said two']);
        } finally {
          feed.close();
        }
      }));

    it('reads nothing written after it closed, and reads on from its marker when opened again', () =>
      inWorld(async ({ harness, live, write, record }) => {
        const key = await live();
        await write(key, record('said one'));
        const first = await follow(harness, key);
        const marker = first.feed.close();
        // A read running at close may still write, and the caller fences that.
        // It ends here, so it cannot reach the record below.
        await first.readNow();
        await write(key, record('said two'));

        const second = await follow(harness, key, marker);
        try {
          expect(second.said()).toEqual(['said two']);
          // A feed that did not stop would read it when asked. The wait is for
          // one whose poll or watcher outlived it.
          await first.feed.load();
          await first.readNow();
          await new Promise((r) => setTimeout(r, 400));
          expect(first.said()).toEqual(['said one']);
          expect(second.said()).toEqual(['said two']);
        } finally {
          second.feed.close();
        }
      }));

    it('waits for a session with nothing on disk yet', () =>
      inWorld(async ({ harness, live, write, record }) => {
        // Another session, so the folder `write` appends in exists.
        await live();
        const key = sessionKey(harness.info.id, 'later');
        expect((await harness.look().resolve(key)).known).toBe(false);
        const { feed, said } = await follow(harness, key);
        try {
          expect(said()).toEqual([]);
          await write(key, record('said one'));
          // Longer than Claude's 5 s sweep, which finds a file its watcher missed.
          await arrives(said, ['said one'], 10_000);
        } finally {
          feed.close();
        }
      }), 15_000);

    it('opens with nothing to show, though a session is running', () =>
      inWorld(async ({ harness, live, write, record }) => {
        await write(await live(), record('said one'));
        const { feed, said } = await follow(harness, undefined);
        expect(said()).toEqual([]);
        feed.close();
      }));

    it('turns a prompt into a normalised event, and a permission request into one only when it can be answered', () =>
      inWorld(async (w) => {
        expect(w.harness.hooks.translate('hook', w.hookSamples.prompt, 'lead')).toMatchObject({ route: 'hook', kind: 'prompt' });
        const request = w.harness.hooks.translate('hook', w.hookSamples.permission, 'lead');
        expect(request).toMatchObject({ route: 'hook', agent: expect.any(String) });
        if (w.harness.info.capabilities.approvals) expect(request).toMatchObject({ kind: 'permission' });
        else expect(request).not.toMatchObject({ kind: 'permission' });
      }));

    it('answers allow and deny in different words when it takes approvals, nothing when it does not, and never throws', () =>
      inWorld(async (w) => {
        const request = w.harness.hooks.translate('hook', w.hookSamples.permission, 'lead');
        if (!request || request.route !== 'hook') throw new Error('no request');
        const allow = w.harness.hooks.answer(request, { kind: 'permission', outcome: { decision: 'allow' } });
        const deny = w.harness.hooks.answer(request, { kind: 'permission', outcome: { decision: 'deny', reason: 'no' } });
        if (w.harness.info.capabilities.approvals) {
          expect(JSON.stringify(allow)).not.toBe(JSON.stringify(deny));
        } else {
          expect(allow).toEqual({});
          expect(deny).toEqual({});
        }
        expect(() => w.harness.hooks.answer(request, { kind: 'permission', outcome: { decision: 'withdrawn' } })).not.toThrow();
        expect(() => w.harness.hooks.answer(request, { kind: 'none' })).not.toThrow();
      }));

    it('drops a payload that shows it belongs to another harness, and survives junk', () =>
      inWorld(async (w) => {
        expect(w.harness.hooks.translate('hook', w.hookSamples.foreign, 'lead')).toBeUndefined();
        for (const route of ['hook', 'statusline', 'substatus'] as const) {
          for (const junk of [null, undefined, 5, 'x', [], {}]) {
            expect(() => w.harness.hooks.translate(route, junk, 'lead')).not.toThrow();
          }
        }
      }));
  });
}
