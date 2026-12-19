import type { HarnessInfo } from '../../../shared/harness';
import type { Harness } from '../contract';
import { listLive, listPast, readSessions, type SessionFacts, type TeamWalk } from './discovery';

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
 * How many sessions run, the ones behind an unreadable sidecar included. Throws
 * when the folder could not be read: zero would have the console stop itself.
 */
function countRunning(facts: SessionFacts): number {
  if (facts.folderError !== undefined) throw facts.folderError;
  return facts.live.size + facts.unreadable.size;
}

export function createClaudeHarness(roots: ClaudeRoots): ClaudeHarness {
  let walk: TeamWalk | undefined;
  return {
    info: CLAUDE_INFO,
    lastWalk: () => walk,
    async listLive(current) {
      try {
        const listing = await listLive(roots.teams, roots.sessions, roots.projects, current);
        const running = countRunning(listing.walk.sessions);
        walk = listing.walk;
        return { rows: listing.rows, running };
      } catch (err) {
        walk = undefined;
        throw err;
      }
    },
    async running(except) {
      const facts = await readSessions(roots.sessions);
      return countRunning(facts) - (except !== undefined && facts.live.has(except) ? 1 : 0);
    },
    async listPast() {
      // `listPast` reads the folder itself and takes a failed read for no live
      // sessions, so what is live comes from this read as well.
      const facts = await readSessions(roots.sessions);
      countRunning(facts);
      return (await listPast(roots.projects, roots.sessions)).filter((r) => !facts.live.has(r.id));
    },
  };
}
