import path from 'node:path';
import { CURSOR_CAPABILITIES, parseSessionKey, type HarnessInfo } from '../../../shared/harness';
import type { Harness } from '../contract';
import { createCursorLook, isLive, pastOf, resumeCommand, rowOf, walk } from './discovery';
import { openCursorFeed, type CursorMarker } from './feed';
import { createCursorHooks } from './hooks';
import { createJournal } from './journal';

export const CURSOR_INFO: HarnessInfo = { id: 'cursor', label: 'cursor', capabilities: CURSOR_CAPABILITIES };

export function createCursorHarness({ home, now = Date.now, pollMs }: { home: string; now?: () => number; pollMs?: number }): Harness {
  const projectsRoot = path.join(home, 'projects');
  const journal = createJournal();
  const look = () => createCursorLook(projectsRoot, journal, now);
  const liveNow = async () => {
    const read = await walk(projectsRoot, now());
    return { read, live: read.sessions.filter((s) => isLive(s, journal, read.now)) };
  };
  return {
    info: CURSOR_INFO,
    hooks: createCursorHooks(journal, { now }),
    look,
    async listLive(current) {
      const { read, live } = await liveNow();
      const rows = await Promise.all(live.map((s) => rowOf(s, journal, current)));
      return { rows, running: live.length, look: createCursorLook(projectsRoot, journal, now, read) };
    },
    async running(except) {
      const { live } = await liveNow();
      const id = except !== undefined && parseSessionKey(except).harness === 'cursor' ? parseSessionKey(except).id : undefined;
      return live.filter((s) => s.id !== id).length;
    },
    async listPast() {
      const read = await walk(projectsRoot, now());
      const ended = read.sessions.filter((s) => !isLive(s, journal, read.now));
      return (await Promise.all(ended.map((s) => pastOf(s, journal)))).sort((a, b) => b.endedAt - a.endedAt);
    },
    async initial({ team, session }) {
      if (team) return undefined;
      if (session) return parseSessionKey(session).harness === 'cursor' ? look().resolve(session) : undefined;
      return look().preferred('');
    },
    open: (target, sink, { marker } = {}) =>
      openCursorFeed({ projectsRoot, journal, target, sink, marker: marker as CursorMarker | undefined, pollMs, now }),
    resume: (row) => resumeCommand(row.resumeFrom, parseSessionKey(row.id).id),
  };
}
