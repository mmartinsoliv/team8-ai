import path from 'node:path';
import type { HarnessInfo } from '../../../shared/harness';
import type { Harness } from '../contract';
import {
  listLive, listPast, readSessions, sessionProjectDir, workflowScriptOf, type SessionFacts,
} from './discovery';
import { startFileIngest, type FileIngest } from './files';
import { claudeHooks } from './hooks';
import { createLook, type ClaudeRoots } from './look';
import { sendToInbox, setTeamsRoot } from './mailbox';

export interface ClaudeOptions {
  home: string;
  /** Where the console was started: the fallback for finding the lead session's files. */
  cwd?: string;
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

export function createClaudeHarness({ home, cwd }: ClaudeOptions): Harness {
  const roots: ClaudeRoots = {
    teams: path.join(home, 'teams'),
    sessions: path.join(home, 'sessions'),
    projects: path.join(home, 'projects'),
    tasks: path.join(home, 'tasks'),
  };
  // The mailbox writes under the same teams folder the adapter reads.
  setTeamsRoot(roots.teams);
  return {
    info: CLAUDE_INFO,
    hooks: claudeHooks,
    look: () => createLook(roots),
    async listLive(current) {
      const listing = await listLive(roots.teams, roots.sessions, roots.projects, current);
      return { rows: listing.rows, running: countRunning(listing.walk.sessions), look: createLook(roots, listing.walk) };
    },
    async initial({ team, session }) {
      const look = createLook(roots);
      if (team) {
        const found = await look.resolveTeam(team);
        if ('target' in found) {
          // A config can name no lead; the session that came with the team is the one to show then.
          const lead = found.target.session || (session ?? '');
          return { ...found.target, session: lead, about: lead };
        }
        // The launcher names a team before the spawn that writes its config.
        // Any other team on disk would be the wrong one, so this one is waited for.
        return { key: team, team, session: session ?? '', about: session ?? '', members: 1, known: false };
      }
      return session ? look.resolve(session) : look.preferred('');
    },
    open(target, sink, { marker, onTarget } = {}) {
      const ingest = startFileIngest(sink, {
        paths: roots,
        teamName: target?.team,
        leadSessionId: target?.session || undefined,
        sessionOnly: target !== undefined && target.team === undefined,
        // Every team on disk was judged before this target was chosen.
        adoptExistingTeams: false,
        ...(marker as ReturnType<FileIngest['close']> | undefined),
        onTeam: ({ teamName, leadSessionId }) => onTarget?.({ team: teamName, session: leadSessionId }),
        onLeadSession: (session) => onTarget?.({ session }),
      });
      return { load: ingest.sweep, activity: ingest.drainAgent, close: ingest.close };
    },
    async workflowScript(session, runId, known) {
      const { cwds } = await readSessions(roots.sessions);
      const dir = await sessionProjectDir(roots.projects, session, cwds.get(session) ?? cwd);
      return dir ? workflowScriptOf(dir, runId, known) : null;
    },
    async running(except) {
      const facts = await readSessions(roots.sessions);
      return countRunning(facts) - (except !== undefined && facts.live.has(except) ? 1 : 0);
    },
    listPast: () => listPast(roots.projects, roots.sessions),
    messaging: { send: (team, to, message) => sendToInbox(team, to, message) },
    // `claude --resume` finds a session only from the folder it started in.
    resume: (row) => `cd '${row.resumeFrom.replaceAll("'", `'\\''`)}' && claude --resume ${row.id}`,
  };
}
