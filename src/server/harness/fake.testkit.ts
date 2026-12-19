import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PastSession, SessionRow } from '../../shared/domain';
import { parseSessionKey } from '../../shared/harness';
import type { Harness, Look } from './contract';

export const liveRow = (over: Partial<SessionRow> = {}): SessionRow => ({
  id: 'codex__live', harness: 'codex', title: 'live', observedMode: 'solo', members: 1, folder: '/code/app', busy: false, current: false, ...over,
});
export const pastRow = (over: Partial<PastSession> = {}): PastSession => ({
  id: 'codex__past', harness: 'codex', title: 'past', observedMode: 'solo', folder: '/code/app', resumeFrom: '/code/app', endedAt: 1, ...over,
});

/** An adapter over two arrays, and `dir` for what its sessions said. Replace a method to make it fail. */
export function fakeHarness(live: SessionRow[] = [], past: PastSession[] = [], dir = ''): Harness {
  const fileOf = (key: string) => path.join(dir, `${parseSessionKey(key).id}.jsonl`);
  const rowOf = (key: string) => [...live, ...past].find((r) => r.id === key);
  const look: Look = {
    resolve: async (key) => ({
      key, session: key, about: key, members: 1, known: rowOf(key) !== undefined || (dir !== '' && existsSync(fileOf(key))),
    }),
    resolveTeam: async (name) => ({ missing: `no team ${name}` }),
    preferred: async () => undefined,
    facts: async (session) => {
      const row = rowOf(session);
      return row ? { sessionName: row.title, observedMode: row.observedMode } : {};
    },
  };
  return {
    info: {
      id: 'codex',
      label: 'fake codex',
      capabilities: {
        teams: false, workflows: false, messaging: false, approvals: true, tasks: false,
        tokenUsage: true, cost: false, exactTimestamps: true, brief: false,
      },
    },
    listLive: async (current) => ({ rows: live.map((r) => ({ ...r, current: r.id === current })), running: live.length, look }),
    running: async (except) => live.filter((r) => r.id !== except).length,
    listPast: async () => [...past],
    look: () => look,
    initial: async ({ session }) => (session ? look.resolve(session) : undefined),
  };
}
