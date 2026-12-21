import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { PastSession, SessionRow } from '../../../shared/domain';
import { parseSessionKey, sessionKey } from '../../../shared/harness';
import type { Look, SessionTarget } from '../contract';
import type { Journal } from './journal';
import { folderOf, parseCursorLine, titleOf, type CursorLine } from './records';

export const LIVE_WINDOW_MS = 15 * 60_000;

export interface CursorSession { id: string; file: string; dir: string; mtimeMs: number; subagents: string[] }
export interface CursorWalk { sessions: CursorSession[]; now: number }

async function entries(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

/** Every `<project>/agent-transcripts/<id>/<id>.jsonl` under `projectsRoot`, with its subagents' ids. */
export async function findSessions(projectsRoot: string): Promise<CursorSession[]> {
  const out: CursorSession[] = [];
  for (const project of await entries(projectsRoot)) {
    const transcripts = path.join(projectsRoot, project, 'agent-transcripts');
    for (const id of await entries(transcripts)) {
      const dir = path.join(transcripts, id);
      const file = path.join(dir, `${id}.jsonl`);
      let mtimeMs: number;
      try {
        mtimeMs = (await stat(file)).mtimeMs;
      } catch {
        continue;
      }
      const subagents = (await entries(path.join(dir, 'subagents')))
        .filter((f) => f.endsWith('.jsonl'))
        .map((f) => f.slice(0, -'.jsonl'.length));
      out.push({ id, file, dir, mtimeMs, subagents });
    }
  }
  return out;
}

export async function walk(projectsRoot: string, now: number): Promise<CursorWalk> {
  return { sessions: await findSessions(projectsRoot), now };
}

/** Running: no sessionEnd since its last sessionStart, and its file or its hooks moved inside the window. */
export function isLive(s: CursorSession, journal: Journal, now: number): boolean {
  const j = journal.get(s.id);
  if (j?.ended !== undefined) return false;
  return now - Math.max(s.mtimeMs, j?.lastSeen ?? 0) < LIVE_WINDOW_MS;
}

async function linesOf(file: string): Promise<CursorLine[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((raw) => {
    const parsed = raw ? parseCursorLine(raw) : undefined;
    return parsed ? [parsed] : [];
  });
}

export async function describe(s: CursorSession, journal: Journal): Promise<{ title: string; folder: string; busy: boolean }> {
  const lines = await linesOf(s.file);
  const last = lines.at(-1);
  return {
    title: titleOf(lines) ?? `session-${s.id.slice(0, 8)}`,
    folder: journal.get(s.id)?.folder ?? folderOf(lines) ?? '',
    busy: last !== undefined && last.kind !== 'turn-ended',
  };
}

export function resumeCommand(folder: string, id: string): string {
  return folder ? `cd '${folder.replaceAll("'", `'\\''`)}' && cursor-agent --resume ${id}` : `cursor-agent --resume ${id}`;
}

const modeOf = (s: CursorSession) => (s.subagents.length > 0 ? ('subagents' as const) : ('solo' as const));

export async function rowOf(s: CursorSession, journal: Journal, current: string): Promise<SessionRow> {
  const { title, folder, busy } = await describe(s, journal);
  const key = sessionKey('cursor', s.id);
  return {
    id: key, harness: 'cursor', title, members: 1, folder, busy, current: key === current,
    observedMode: modeOf(s), ...(s.subagents.length > 0 ? { subagents: s.subagents.length } : {}),
  };
}

export async function pastOf(s: CursorSession, journal: Journal): Promise<PastSession> {
  const { title, folder } = await describe(s, journal);
  return {
    id: sessionKey('cursor', s.id), harness: 'cursor', title, folder, resumeFrom: folder, observedMode: modeOf(s),
    ...(s.subagents.length > 0 ? { subagents: s.subagents.length } : {}),
    endedAt: Math.max(s.mtimeMs, journal.get(s.id)?.ended ?? 0),
  };
}

const targetOf = (key: string, known: boolean): SessionTarget => ({ key, session: key, about: key, members: 1, known });

/** Answers from `read` when given, so a listing and its look agree; otherwise reads once, on the first question. */
export function createCursorLook(projectsRoot: string, journal: Journal, now: () => number, read?: CursorWalk): Look {
  let pending: Promise<CursorWalk> | undefined = read ? Promise.resolve(read) : undefined;
  const sessions = () => (pending ??= walk(projectsRoot, now()));
  const find = async (key: string) => {
    const { harness, id } = parseSessionKey(key);
    return harness === 'cursor' ? (await sessions()).sessions.find((s) => s.id === id) : undefined;
  };
  return {
    resolve: async (key) => targetOf(key, (await find(key)) !== undefined),
    resolveTeam: async (name) => ({ missing: `Cursor has no teams (asked for ${name})` }),
    async preferred(current) {
      const { sessions: all, now: at } = await sessions();
      const live = all.filter((s) => isLive(s, journal, at));
      const shown = live.find((s) => sessionKey('cursor', s.id) === current);
      const pick = shown ?? live.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
      return pick ? targetOf(sessionKey('cursor', pick.id), true) : undefined;
    },
    async facts(session) {
      const s = await find(session);
      if (!s) return {};
      return { sessionName: (await describe(s, journal)).title, observedMode: modeOf(s) };
    },
  };
}
