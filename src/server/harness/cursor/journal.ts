import path from 'node:path';
import { toolKey } from './records';

export interface ToolResult { key: string; name: string; output?: string; error?: string; durationMs?: number; at: number }
export interface TurnUsage { input: number; output: number; cacheRead: number; cacheWrite: number; at: number }
export interface SessionJournal {
  id: string;
  /** Its first hook while the console ran: the earliest it is known to exist when no sessionStart was seen. */
  firstSeen: number;
  started?: number;
  ended?: number;
  /** Its last turn's stop, until a prompt or a tool call opens another. */
  turnEnded?: number;
  lastSeen: number;
  folder?: string;
  model?: string;
  results: ToolResult[];
  usage: TurnUsage[];
}
export interface Journal {
  record(payload: Record<string, unknown>, now: number): void;
  get(id: string): SessionJournal | undefined;
  parentOf(id: string): string | undefined;
  ids(): string[];
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * What Cursor's hooks said that its session files do not: kept in memory, so
 * it covers only what happened while the console ran.
 */
export function createJournal(): Journal {
  const sessions = new Map<string, SessionJournal>();
  const parents = new Map<string, string>();
  // One turn reports its tokens twice (stop and afterAgentResponse): one entry per generation.
  const usageByGeneration = new Map<string, TurnUsage>();

  return {
    record(b, now) {
      const id = str(b.conversation_id) ?? str(b.session_id);
      if (!id) return;
      const transcript = str(b.transcript_path);
      if (transcript && path.basename(path.dirname(transcript)) === 'subagents') {
        parents.set(id, path.basename(path.dirname(path.dirname(transcript))));
      }
      let j = sessions.get(id);
      if (!j) {
        j = { id, firstSeen: now, lastSeen: now, results: [], usage: [] };
        sessions.set(id, j);
      }
      j.lastSeen = now;
      j.model = str(b.model) ?? j.model;
      const roots = Array.isArray(b.workspace_roots) ? b.workspace_roots : [];
      j.folder = str(roots[0]) ?? str(b.cwd) ?? j.folder;
      const event = str(b.hook_event_name);
      if (event === 'stop') j.turnEnded = now;
      else if (event === 'beforeSubmitPrompt' || event === 'preToolUse' || event === 'postToolUse' || event === 'postToolUseFailure') {
        // Work after an end is a resumed session, though no sessionStart was seen.
        j.turnEnded = undefined;
        j.ended = undefined;
      }
      if (event === 'sessionStart') {
        j.turnEnded = undefined;
        j.started = now;
        j.ended = undefined;
      } else if (event === 'sessionEnd') {
        j.ended = now;
      } else if (event === 'postToolUse' || event === 'postToolUseFailure') {
        const name = str(b.tool_name) ?? 'tool';
        const result: ToolResult = { key: toolKey(name, b.tool_input), name, at: now };
        if (event === 'postToolUse') result.output = typeof b.tool_output === 'string' ? b.tool_output : JSON.stringify(b.tool_output ?? '');
        else result.error = str(b.error_message) ?? 'failed';
        const duration = num(b.duration);
        if (duration !== undefined) result.durationMs = duration;
        j.results.push(result);
      } else if (event === 'stop' || event === 'afterAgentResponse') {
        const input = num(b.input_tokens);
        const output = num(b.output_tokens);
        if (input === undefined && output === undefined) return;
        const turn: TurnUsage = {
          input: input ?? 0, output: output ?? 0,
          cacheRead: num(b.cache_read_tokens) ?? 0, cacheWrite: num(b.cache_write_tokens) ?? 0, at: now,
        };
        const generation = str(b.generation_id);
        const previous = generation ? usageByGeneration.get(generation) : undefined;
        if (previous) Object.assign(previous, turn);
        else {
          j.usage.push(turn);
          if (generation) usageByGeneration.set(generation, turn);
        }
      }
    },
    get: (id) => sessions.get(id),
    parentOf: (id) => parents.get(id),
    ids: () => [...sessions.keys()],
  };
}
