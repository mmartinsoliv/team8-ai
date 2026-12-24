import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseSessionKey } from '../../../shared/harness';
import { digestOf, emptySubagentFold, foldSubagentRecords, type SubagentFold } from '../../../shared/subagents';
import type { TranscriptRecord } from '../../../shared/transcript';
import type { HookPayload, SubagentPayload, TranscriptPayload } from '../../project';
import type { EventSink, Feed, SessionTarget } from '../contract';
import { findSessions, type CursorSession } from './discovery';
import type { Journal, SessionJournal, ToolResult } from './journal';
import { parseCursorLine, taskCallsOf, toolKey, toRecord, type TaskCall } from './records';

export interface StreamState {
  lines: number;
  /** Calls still owed a result, with the time their record was stamped. */
  open: { id: string; key: string; name: string; at?: number }[];
  results: number;
  waiting: ToolResult[];
  usage: number;
  ended: boolean;
  /** Keys of calls the feed closed itself ('finished'): the hook result each still owes is dropped, never joined elsewhere. */
  finished: string[];
  /** When each returned call's result was stamped, by call id: a subagent's records are never stamped later. */
  returned?: Record<string, number>;
  /** A record of this file was written out: only the first takes the time of its session's first hook. */
  stamped?: boolean;
}
/**
 * Where a feed stopped, so the next one on the same session goes on from there.
 * The Task calls and the subagents' folds sit in lines that are not read again,
 * so they travel with it.
 */
export interface CursorMarker {
  main: StreamState;
  subagents: Record<string, StreamState>;
  order: string[];
  tasks: TaskCall[];
  folds: Record<string, SubagentFold>;
  /** The session end the lead was last idled for. */
  idled?: number;
}

const LEAD = 'team-lead';
const fresh = (): StreamState => ({ lines: 0, open: [], results: 0, waiting: [], usage: 0, ended: false, finished: [] });
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The latest a line of `j` read now can have been written: the end of its
 * session, else of its last turn. A file is read after the hooks that end a
 * turn, and a line stamped at the read would have the agent work past its own end.
 */
const turnCap = (j: SessionJournal | undefined): number => j?.ended ?? j?.turnEnded ?? Infinity;

type Block = { type?: string; id?: string; name?: string; input?: unknown };

/** The subagents written so far, oldest file first, so the order they are matched to Task calls in is stable. */
async function subagentIds(dir: string): Promise<string[]> {
  const folder = path.join(dir, 'subagents');
  let names: string[];
  try {
    names = (await readdir(folder)).filter((f) => f.endsWith('.jsonl'));
  } catch {
    return [];
  }
  const born = await Promise.all(names.map(async (f) => ({ f, t: (await stat(path.join(folder, f))).birthtimeMs })));
  return born.sort((a, b) => a.t - b.t).map(({ f }) => f.slice(0, -'.jsonl'.length));
}

/** The complete lines of `file` past `from`, numbered from 1. A half-written last line waits. */
async function newLines(file: string, from: number): Promise<{ n: number; raw: string }[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return [];
  }
  const whole = text.slice(0, text.lastIndexOf('\n') + 1);
  return whole.split('\n').slice(0, -1).map((raw, i) => ({ n: i + 1, raw })).slice(from);
}

/**
 * Reads one file's new lines into records, and merges what the journal says about `id` since the last read.
 * A line is stamped when it is read, but never past `cap` nor its own turn's end; the first line of a
 * file that is read late takes the time of the first hook its session sent, when that is earlier.
 */
async function readStream(
  file: string, id: string, state: StreamState, journal: Journal, now: number,
  opts: { tasks?: TaskCall[]; cap?: number; earliest?: number } = {},
): Promise<TranscriptRecord[]> {
  const { tasks } = opts;
  const out: TranscriptRecord[] = [];
  // This read's calls by id: a record not yet in the store can still be stamped earlier.
  const made = new Map<string, TranscriptRecord>();
  const lineAt = Math.min(now, opts.cap ?? Infinity, turnCap(journal.get(id)));
  for (const { n, raw } of await newLines(file, state.lines)) {
    state.lines = n;
    const parsed = parseCursorLine(raw);
    if (!parsed) continue;
    if (parsed.kind === 'turn-ended') {
      state.ended = true;
      continue;
    }
    state.ended = false;
    if (tasks) tasks.push(...taskCallsOf(id, n, parsed));
    const stamp = state.stamped ? lineAt : Math.min(lineAt, opts.earliest ?? Infinity);
    const rec = toRecord(id, n, parsed, iso(stamp));
    if (!rec) continue;
    state.stamped = true;
    const model = journal.get(id)?.model;
    if (rec.type === 'assistant' && model) rec.message = { ...rec.message, model };
    out.push(rec);
    for (const b of (rec.message?.content ?? []) as Block[]) {
      if (b.type !== 'tool_use' || !b.id || !b.name) continue;
      state.open.push({ id: b.id, key: toolKey(b.name, b.input), name: b.name, at: stamp });
      made.set(b.id, rec);
    }
  }
  const j = journal.get(id);
  if (j) {
    state.waiting.push(...j.results.slice(state.results));
    state.results = j.results.length;
    const still: ToolResult[] = [];
    for (const result of state.waiting) {
      // The call this result belongs to was already closed by the feed: it joins nothing else.
      const owed = state.finished.indexOf(result.key);
      if (owed >= 0) {
        state.finished.splice(owed, 1);
        continue;
      }
      const i = state.open.findIndex((c) => c.key === result.key);
      // Only a tool with no main argument to key it by joins by name, in order.
      const at2 = i >= 0 ? i : result.key === result.name ? state.open.findIndex((c) => c.name === result.name) : -1;
      if (at2 < 0) {
        still.push(result);
        continue;
      }
      const [call] = state.open.splice(at2, 1);
      // A call is made before it returns. Its line read after its result's hook was written before
      // that hook: one still in this read moves back to it; one already sent holds the result at its own time.
      const rec = made.get(call.id);
      if (rec && call.at !== undefined && call.at > result.at) {
        rec.timestamp = iso(result.at);
        for (const c of state.open) if (made.get(c.id) === rec) c.at = result.at;
        call.at = result.at;
      }
      const returned = Math.max(result.at, call.at ?? -Infinity);
      (state.returned ??= {})[call.id] = returned;
      out.push({
        type: 'user', uuid: `cursor:${id}:result:${call.id}`, timestamp: iso(returned),
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: result.output ?? result.error ?? '', is_error: result.error !== undefined }] },
      });
    }
    // A result whose call never shows up is dropped once its session is over.
    state.waiting = j.ended !== undefined ? [] : still;
    for (const turn of j.usage.slice(state.usage)) {
      const uuid = `cursor:${id}:usage:${state.usage}`;
      state.usage += 1;
      out.push({
        type: 'assistant', uuid, timestamp: iso(turn.at),
        message: {
          // Never blank: a blank model falls back to a Claude price in the catalog.
          id: uuid, role: 'assistant', model: j.model ?? 'cursor-unknown', content: [],
          usage: { input_tokens: turn.input, output_tokens: turn.output, cache_read_input_tokens: turn.cacheRead, cache_creation_input_tokens: turn.cacheWrite },
        },
      });
    }
  }
  return out;
}

/**
 * Follows one Cursor session: its file and its subagents' files, polled and read
 * on every hook, with the journal's results and tokens merged in.
 */
export function openCursorFeed(opts: {
  projectsRoot: string; journal: Journal; target: SessionTarget | undefined; sink: EventSink;
  marker?: CursorMarker; pollMs?: number; now?: () => number;
}): Feed {
  const { projectsRoot, journal, target, sink } = opts;
  const now = opts.now ?? Date.now;
  const id = target ? parseSessionKey(target.session).id : undefined;
  const marker: CursorMarker = opts.marker
    ? structuredClone(opts.marker)
    : { main: fresh(), subagents: {}, order: [], tasks: [], folds: {} };
  const { tasks, folds } = marker;
  let session: CursorSession | undefined;
  let closed = false;
  let chain: Promise<void> = Promise.resolve();

  const readOnce = async () => {
    if (closed || !id) return;
    // The whole projects folder is scanned only until the session is found; its subagents are listed on every read.
    session ??= (await findSessions(projectsRoot)).find((s) => s.id === id);
    if (!session || closed) return;
    const at = now();
    const fromStart = marker.main.lines === 0;
    const own = await readStream(session.file, id, marker.main, journal, at, { tasks });
    // Nothing of a subagent comes after its Task call returned, nor after its parent's turn ended.
    const leadCap = turnCap(journal.get(id));
    const subs: { sub: string; recs: TranscriptRecord[] }[] = [];
    for (const sub of await subagentIds(session.dir)) {
      if (!marker.order.includes(sub)) marker.order.push(sub);
      const state = (marker.subagents[sub] ??= fresh());
      const call = tasks[marker.order.indexOf(sub)];
      const cap = Math.min(leadCap, (call && marker.main.returned?.[call.id]) ?? Infinity);
      const j = journal.get(sub);
      const recs = await readStream(path.join(session.dir, 'subagents', `${sub}.jsonl`), sub, state, journal, at, {
        cap, earliest: j?.started ?? j?.firstSeen,
      });
      subs.push({ sub, recs });
    }
    if (closed) return;
    // A subagent whose file ended returns, though no hook reported its Task call's result.
    for (const { sub } of subs) {
      const call = tasks[marker.order.indexOf(sub)];
      const open = call ? marker.main.open.findIndex((c) => c.id === call.id) : -1;
      if (!marker.subagents[sub].ended || open < 0) continue;
      const [closedCall] = marker.main.open.splice(open, 1);
      marker.main.finished.push(closedCall.key);
      const returned = Math.max(Math.min(at, leadCap), closedCall.at ?? -Infinity);
      (marker.main.returned ??= {})[call.id] = returned;
      own.push({
        type: 'user', uuid: `cursor:${id}:result:${call.id}`, timestamp: iso(returned),
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: 'finished' }] },
      });
    }
    if (own.length > 0) {
      const payload: TranscriptPayload = { agent: LEAD, records: own, ...(fromStart ? { fromStart: true } : {}) };
      sink.append('transcript', payload, LEAD);
    }
    // The console idles a lead on Stop only, and a session can end without one: headless
    // runs send none, nor does a /quit mid-turn. Only this feed knows the end is its own
    // session's, so it says so here rather than the translator, which sees every session's.
    const ended = journal.get(id)?.ended;
    if (ended !== undefined && marker.idled !== ended) {
      marker.idled = ended;
      const stop: HookPayload = { event: 'Stop', agent: LEAD };
      sink.append('hook', stop, LEAD);
    }
    for (const { sub, recs } of subs) {
      const call = tasks[marker.order.indexOf(sub)];
      if (!call || (recs.length === 0 && folds[sub])) continue;
      const fold = (folds[sub] ??= emptySubagentFold());
      foldSubagentRecords(fold, recs);
      const payload: SubagentPayload = {
        toolUseId: call.id, agentId: sub,
        meta: { agentType: call.subagentType, description: call.description, model: journal.get(sub)?.model },
        digest: digestOf(fold),
      };
      sink.append('subagent', payload);
    }
  };
  // One read at a time, in order.
  const read = () => (chain = chain.then(readOnce, readOnce));
  const timer = setInterval(() => void read(), opts.pollMs ?? 1000);
  timer.unref();

  return {
    load: read,
    activity: () => read(),
    close() {
      closed = true;
      clearInterval(timer);
      return structuredClone(marker);
    },
  };
}
