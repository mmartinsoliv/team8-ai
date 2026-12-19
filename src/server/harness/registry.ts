import type { PastSession, SessionRow } from '../../shared/domain';
import type { HarnessId, HarnessInfo } from '../../shared/harness';
import { logError } from '../log';
import type { Harness, LiveListing } from './contract';

/** `complete` is false when an adapter failed: the count is then a floor, not an answer. */
export interface RunningCount { running: number; complete: boolean }

export interface Registry {
  readonly infos: HarnessInfo[];
  listLive(current: string): Promise<Pick<LiveListing, 'rows'> & RunningCount>;
  running(except?: string): Promise<RunningCount>;
  listPast(): Promise<PastSession[]>;
}

/**
 * The rows with `current` on the one a frame is about: the session itself, or
 * the team it drives, whose re-keyed config can name another lead. Decided when
 * the rows are used, because a listing's own flag is as old as its read.
 */
export const markCurrent = (rows: SessionRow[], session: string, team: string): SessionRow[] =>
  rows.map((r) => ({ ...r, current: r.id === session || (team !== '' && r.team === team) }));

/** Asks every adapter, and lets one that fails cost only its own answer. */
export function createRegistry(harnesses: readonly Harness[]): Registry {
  const lastRows = new Map<HarnessId, SessionRow[]>();
  const askAll = <T>(what: string, ask: (h: Harness) => Promise<T>) =>
    Promise.all(
      harnesses.map(async (h): Promise<{ id: HarnessId; value?: T }> => {
        try {
          return { id: h.info.id, value: await ask(h) };
        } catch (err) {
          logError(`${h.info.id}: ${what}`, err);
          return { id: h.info.id };
        }
      }),
    );

  return {
    infos: harnesses.map((h) => h.info),
    async listLive(current) {
      const answers = await askAll('list live sessions', (h) => h.listLive(current));
      for (const { id, value } of answers) if (value) lastRows.set(id, value.rows);
      return {
        // A failed read keeps the rows it had, so one bad read cannot empty the picker.
        rows: answers.flatMap(({ id, value }) => value?.rows ?? markCurrent(lastRows.get(id) ?? [], current, current)),
        running: answers.reduce((n, { value }) => n + (value?.running ?? 0), 0),
        complete: answers.every(({ value }) => value !== undefined),
      };
    },
    async running(except) {
      const answers = await askAll('count running sessions', (h) => h.running(except));
      return {
        running: answers.reduce((n, { value }) => n + (value ?? 0), 0),
        complete: answers.every(({ value }) => value !== undefined),
      };
    },
    async listPast() {
      const answers = await askAll('list ended sessions', (h) => h.listPast());
      if (answers.every(({ value }) => value === undefined)) {
        throw new Error('no harness could list its ended sessions');
      }
      return answers.flatMap(({ value }) => value ?? []).sort((a, b) => b.endedAt - a.endedAt);
    },
  };
}
