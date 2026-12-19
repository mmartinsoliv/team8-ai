import { promises as fs } from 'node:fs';
import type { HarnessInfo } from '../../../shared/harness';
import type { Harness } from '../contract';
import { listLive, listPast, readSessions, type TeamWalk } from './discovery';

export interface ClaudeRoots { teams: string; sessions: string; projects: string }

export interface ClaudeHarness extends Harness {
  /**
   * The walk over `teams/` behind the last live listing, which the follower
   * needs to choose a team; undefined when that listing failed. Outside the
   * contract, and gone once opening a session moves behind it (#4).
   */
  lastWalk(): TeamWalk | undefined;
}

export const CLAUDE_INFO: HarnessInfo = {
  id: 'claude',
  label: 'claude',
  capabilities: {
    teams: true, workflows: true, messaging: true, approvals: true, tasks: true,
    tokenUsage: true, cost: true, exactTimestamps: true, brief: true,
  },
};

/**
 * Throws when the sidecars cannot be listed. `readSessions` answers "nothing is
 * running" to that, and the console would stop itself on it. A folder that does
 * not exist yet is a machine with no sessions, not a failure.
 */
async function assertReadable(sessionsRoot: string): Promise<void> {
  try {
    await fs.readdir(sessionsRoot);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

export function createClaudeHarness(roots: ClaudeRoots): ClaudeHarness {
  let walk: TeamWalk | undefined;
  return {
    info: CLAUDE_INFO,
    lastWalk: () => walk,
    async listLive(current) {
      try {
        await assertReadable(roots.sessions);
        const listing = await listLive(roots.teams, roots.sessions, roots.projects, current);
        walk = listing.walk;
        return { rows: listing.rows, running: listing.walk.sessions.live.size };
      } catch (err) {
        walk = undefined;
        throw err;
      }
    },
    async running(except) {
      await assertReadable(roots.sessions);
      const { live } = await readSessions(roots.sessions);
      return live.size - (except !== undefined && live.has(except) ? 1 : 0);
    },
    async listPast() {
      await assertReadable(roots.sessions);
      return listPast(roots.projects, roots.sessions);
    },
  };
}
