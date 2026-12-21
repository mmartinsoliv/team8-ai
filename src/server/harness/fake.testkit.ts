import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { PastSession, SessionRow } from '../../shared/domain';
import { parseSessionKey } from '../../shared/harness';
import type { Harness, Look } from './contract';
import type { HookKind, HookTranslator } from './hooks';

export const liveRow = (over: Partial<SessionRow> = {}): SessionRow => ({
  id: 'codex__live', harness: 'codex', title: 'live', observedMode: 'solo', members: 1, folder: '/code/app', busy: false, current: false, ...over,
});
export const pastRow = (over: Partial<PastSession> = {}): PastSession => ({
  id: 'codex__past', harness: 'codex', title: 'past', observedMode: 'solo', folder: '/code/app', resumeFrom: '/code/app', endedAt: 1, ...over,
});

export const FAKE_AGENT = 'codex';
export const fakeRecord = (text: string): string => `${JSON.stringify({ kind: 'say', text })}\n`;

const FAKE_POLL_MS = 50;

const FAKE_KINDS: Record<string, HookKind> = { ask: 'permission', prompt: 'prompt', end: 'session-end', done: 'tool-done' };
const strOf = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** Not Claude Code's shape on purpose: `event`, `session`, `agent`, `tool`, `input`, `text`. */
export const fakeHooks: HookTranslator = {
  translate(route, payload, leadName) {
    const b = payload !== null && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const harness = strOf(b.harness);
    if (route !== 'hook' || (harness !== undefined && harness !== 'codex')) return undefined;
    const event = strOf(b.event) ?? '';
    const agent = strOf(b.agent);
    return {
      route: 'hook', kind: FAKE_KINDS[event] ?? 'other', name: event, agent: agent ?? leadName, scoped: agent !== undefined,
      session: strOf(b.session), tool: strOf(b.tool), input: b.input, text: strOf(b.text),
    };
  },
  answer: (_request, reply) => (reply.kind === 'permission' ? { verdict: reply.outcome.decision } : {}),
};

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
    hooks: fakeHooks,
    listLive: async (current) => ({ rows: live.map((r) => ({ ...r, current: r.id === current })), running: live.length, look }),
    running: async (except) => live.filter((r) => r.id !== except).length,
    listPast: async () => [...past],
    look: () => look,
    initial: async ({ session }) => (session ? look.resolve(session) : undefined),
    open(target, sink, { marker } = {}) {
      let offset = (marker as number | undefined) ?? 0;
      let closed = false;
      // Synchronous, so two reads never overlap.
      const read = () => {
        if (closed || !target || dir === '' || !existsSync(fileOf(target.session))) return;
        const unread = readFileSync(fileOf(target.session)).subarray(offset);
        const whole = unread.subarray(0, unread.lastIndexOf('\n') + 1);
        offset += whole.length;
        const records = whole
          .toString('utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { kind: string; text?: string })
          .filter((r) => r.kind === 'say')
          // A new uuid each read: the projection drops a repeated one, which would hide a record read twice.
          .map((r) => ({
            type: 'assistant',
            uuid: randomUUID(),
            timestamp: new Date().toISOString(),
            message: { role: 'assistant', content: [{ type: 'text', text: r.text }] },
          }));
        if (records.length > 0) sink.append('transcript', { agent: FAKE_AGENT, records }, FAKE_AGENT);
      };
      const timer = setInterval(read, FAKE_POLL_MS);
      timer.unref();
      return {
        load: async () => read(),
        activity: async (agent) => (agent === FAKE_AGENT ? read() : undefined),
        close: () => {
          closed = true;
          clearInterval(timer);
          return offset;
        },
      };
    },
  };
}
