import type { PastSession, Repo, SessionRow } from '../../shared/domain';
import { parseSessionKey, type HarnessId, type HarnessInfo } from '../../shared/harness';
import { logError } from '../log';
import type { Repos } from '../repos';
import type { Harness, Look, SessionTarget, TeamTarget } from './contract';
import type { HookTranslator } from './hooks';

/** `complete` is false when an adapter failed: the count is then a floor, not an answer. */
export interface RunningCount { running: number; complete: boolean }

export type Looks = ReadonlyMap<HarnessId, Look>;

export interface Registry {
  readonly infos: HarnessInfo[];
  /** The adapter a session key belongs to. */
  find(session: string): Harness | undefined;
  /** The translator for a hook route's `harness` value; none given means Claude Code, so hooks installed before the value existed keep working. */
  translatorFor(harness: string | undefined): HookTranslator | undefined;
  /** `looks` has no entry for an adapter whose listing failed. */
  listLive(current: string): Promise<{ rows: SessionRow[]; looks: Looks } & RunningCount>;
  running(except?: string): Promise<RunningCount>;
  listPast(): Promise<PastSession[]>;
  initial(asked: { team?: string; session?: string }): Promise<SessionTarget | undefined>;
  resolveTeam(name: string): Promise<TeamTarget>;
  /** What `auto` shows; undefined to stay put. */
  preferred(looks: Looks, current: string): Promise<SessionTarget | undefined>;
}

/**
 * The rows with `current` on the one a frame is about: the session itself, or
 * the team it drives, whose re-keyed config can name another lead. Decided when
 * the rows are used, because a listing's own flag is as old as its read.
 */
export const markCurrent = (rows: SessionRow[], session: string, team: string): SessionRow[] =>
  rows.map((r) => ({ ...r, current: r.id === session || (team !== '' && r.team === team) }));

/** Asks every adapter, and lets one that fails cost only its own answer. */
export function createRegistry(harnesses: readonly Harness[], repos?: Pick<Repos, 'of'>): Registry {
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

  /** The repository of each row's folder. One that cannot be read costs its row the label and nothing else. */
  const withRepo = async <T extends { folder: string; repo?: Repo }>(rows: T[]): Promise<T[]> => {
    if (!repos) return rows;
    return Promise.all(
      rows.map(async (row) => {
        try {
          const repo = await repos.of(row.folder);
          return repo ? { ...row, repo } : row;
        } catch (err) {
          logError('repository of a session', err);
          return row;
        }
      }),
    );
  };

  const find = (session: string) => harnesses.find((h) => h.info.id === parseSessionKey(session).harness);

  return {
    infos: harnesses.map((h) => h.info),
    find,
    translatorFor: (harness) => harnesses.find((h) => h.info.id === (harness ?? 'claude'))?.hooks,
    async initial(asked) {
      const own = asked.session && !asked.team ? find(asked.session) : undefined;
      for (const h of own ? [own] : harnesses) {
        const target = await h.initial(asked);
        if (target) return target;
      }
      return undefined;
    },
    async resolveTeam(name) {
      let missing: TeamTarget | undefined;
      for (const h of harnesses) {
        if (!h.info.capabilities.teams) continue;
        const found = await h.look().resolveTeam(name);
        if ('target' in found) return found;
        missing ??= found;
      }
      return missing ?? { missing: `no team ${name}` };
    },
    async preferred(looks, current) {
      for (const h of harnesses) {
        const look = looks.get(h.info.id);
        // Its team may still be the one to show, so a later adapter must not win by default.
        if (!look) return undefined;
        const target = await look.preferred(current);
        if (target) return target;
      }
      return undefined;
    },
    async listLive(current) {
      const answers = await askAll('list live sessions', (h) => h.listLive(current));
      for (const { id, value } of answers) if (value) lastRows.set(id, value.rows);
      return {
        // A failed read keeps the rows it had, so one bad read cannot empty the picker.
        rows: await withRepo(answers.flatMap(({ id, value }) => value?.rows ?? markCurrent(lastRows.get(id) ?? [], current, current))),
        looks: new Map(answers.flatMap(({ id, value }) => (value ? [[id, value.look] as const] : []))),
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
      // Each adapter annotates its own rows: only it knows how its sessions resume.
      const answers = await askAll('list ended sessions', async (h) =>
        (await h.listPast()).map((row) => {
          const resume = h.resume?.(row);
          return resume ? { ...row, resume } : row;
        }));
      if (answers.every(({ value }) => value === undefined)) {
        throw new Error('no harness could list its ended sessions');
      }
      return withRepo(answers.flatMap(({ value }) => value ?? []).sort((a, b) => b.endedAt - a.endedAt));
    },
  };
}
