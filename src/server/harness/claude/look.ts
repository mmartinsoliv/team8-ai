import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DecidedMode, TeamSummary } from '../../../shared/domain';
import type { TeamConfig } from '../../../shared/roster';
import { logError } from '../../log';
import { readJsonSafe } from '../../watch/jsonfile';
import type { Look, SessionTarget } from '../contract';
import { forkChainOf, modeOfSession, readSessions, sessionProjectDir, walkTeams, type SessionFacts, type TeamWalk } from './discovery';
import { autoTeam, teamOfSession } from './teams';
import { transcriptMeta } from './transcript-meta';

export interface ClaudeRoots { teams: string; sessions: string; projects: string; tasks: string }

/** `made` is a walk the caller already has; without one, each read waits for a question that needs it. */
export function createLook(roots: ClaudeRoots, made?: TeamWalk): Look {
  let walking = made ? Promise.resolve(made) : undefined;
  let reading: Promise<SessionFacts> | undefined;
  const walk = () => (walking ??= walkTeams(roots.teams, roots.sessions, '', roots.projects));
  const sessions = () => (walking ? walking.then((w) => w.sessions) : (reading ??= readSessions(roots.sessions)));
  // `sessionProjectDir` with '' answers the project folder itself.
  const dirOf = async (id: string) =>
    id === '' ? null : sessionProjectDir(roots.projects, id, (await sessions()).cwds.get(id));
  const targetOf = (team: TeamSummary, asked = '', about = asked): SessionTarget => {
    const session = team.leadSessionId || asked;
    return { key: team.name, team: team.name, session, about: about || session, members: team.members, known: true };
  };

  return {
    async resolve(key) {
      const { teams, drivers } = await walk();
      const team = teamOfSession(teams, drivers, await forkChainOf(roots.projects, key));
      if (!team) return { key, session: key, about: key, members: 1, known: (await dirOf(key)) !== null };
      // Who the frames are about: a fork of a lead shows that lead's team. An
      // ended driver of a re-keyed team is known only by the id that was asked for.
      const driver = drivers.get(team.name) ?? '';
      return targetOf(team, key, (await dirOf(driver)) ? driver : key);
    },

    async resolveTeam(name) {
      let exists = false;
      try {
        exists = (await fs.stat(path.join(roots.teams, name))).isDirectory();
      } catch {
        // Absent, or vanished under us — either way there is nothing to show.
      }
      if (!exists) return { missing: `no team ${name}` };
      const config = await readJsonSafe<TeamConfig>(path.join(roots.teams, name, 'config.json'));
      if (!config || typeof config.name !== 'string' || !Array.isArray(config.members)) {
        logError(`select ${name}`, new Error('config.json is missing or unreadable'));
        return { missing: `teams/${name}/config.json is missing or unreadable` };
      }
      const session = typeof config.leadSessionId === 'string' ? config.leadSessionId : '';
      return { target: { key: name, team: name, session, about: session, members: config.members.length, known: true } };
    },

    async preferred(current) {
      const { teams } = await walk();
      const team = teams.find((t) => t.name === current && t.members >= 2 && t.live) ?? autoTeam(teams);
      return team && targetOf(team);
    },

    async facts(session, members) {
      if (session === '' && members < 2) return {};
      const { names } = await sessions();
      const dir = await dirOf(session);
      const meta: { title?: string; branch?: string; mode?: DecidedMode } = dir ? await transcriptMeta(`${dir}.jsonl`) : {};
      return {
        sessionName: names.get(session) ?? meta.title,
        branch: meta.branch,
        plannedMode: meta.mode,
        ...(dir || members >= 2 ? { observedMode: (await modeOfSession(dir, members)).observedMode } : {}),
      };
    },
  };
}
