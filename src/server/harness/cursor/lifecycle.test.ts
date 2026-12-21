import { readFileSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flattenSubagents } from '../../../shared/subagents';
import { createPermits } from '../../control/permits';
import { createHookHandlers } from '../../ingest/hooks';
import { project } from '../../project';
import type { Store, StoredEvent } from '../../store';
import type { Feed } from '../contract';
import { openCursorFeed } from './feed';
import { createCursorHooks } from './hooks';
import { createJournal } from './journal';

/**
 * A Cursor session through the console's own ingest and projection: what the
 * header and the agent panel read, not only what the adapter writes.
 */
const MAIN = '00000000-0000-4000-8000-000000000001';
const SUB = '00000000-0000-4000-8000-000000000002';
const KEY = `cursor__${MAIN}`;
const HOOKS = path.resolve(__dirname, '../../../../fixtures/cursor/hooks');
const hook = (name: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(HOOKS, `${name}.json`), 'utf8'));
const text = (t: string) => ({ type: 'text', text: t });
const assistant = (content: unknown[]) => `${JSON.stringify({ role: 'assistant', message: { content } })}\n`;
const PROMPT = `${JSON.stringify({ role: 'user', message: { content: [text('<user_query>\ngo\n</user_query>')] } })}\n`;
const ENDED = `${JSON.stringify({ type: 'turn_ended', status: 'success' })}\n`;
const TASK_INPUT = { description: 'List folder files', prompt: 'List the files.', subagent_type: 'explore' };
const TASK = { type: 'tool_use', name: 'CallDynamicTool', input: { namespace: 'cursor', toolName: 'Task', arguments: TASK_INPUT } };
const SUB_PATH = `/home/u/.cursor/projects/work-app/agent-transcripts/${MAIN}/subagents/${SUB}.jsonl`;
const subHook = (name: string, extra: Record<string, unknown> = {}) => ({
  ...hook(name), conversation_id: SUB, session_id: SUB, transcript_path: SUB_PATH, ...extra,
});

let root: string;
let dir: string;
let clock: number;
let events: StoredEvent[];
let feed: Feed;
let post: (payload: Record<string, unknown>) => Promise<void>;

const store: Store = {
  append(kind, payload, agent) {
    const ev = { seq: events.length + 1, ts: clock, kind, agent, payload } as StoredEvent;
    events.push(ev);
    return ev;
  },
  replay: () => [...events],
  setTeam() {},
  close() {},
};
const lead = () => project(events, false, clock).agents.find((a) => a.isLead);
const writeMain = (raw: string) => appendFile(path.join(dir, `${MAIN}.jsonl`), raw);
const writeSub = (raw: string) => appendFile(path.join(dir, 'subagents', `${SUB}.jsonl`), raw);
const at = (ms: number) => { clock = ms; };

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'cursor-life-'));
  dir = path.join(root, 'work-app', 'agent-transcripts', MAIN);
  await mkdir(path.join(dir, 'subagents'), { recursive: true });
  clock = Date.parse('2026-12-21T13:00:00Z');
  events = [];
  const journal = createJournal();
  const translator = createCursorHooks(journal, { now: () => clock });
  feed = openCursorFeed({
    projectsRoot: root, journal, sink: store, pollMs: 60_000, now: () => clock,
    target: { key: KEY, session: KEY, about: KEY, members: 1, known: true },
  });
  const handlers = createHookHandlers({
    store, permits: createPermits(), translatorFor: () => translator, onAgentActivity: () => void feed.activity('team-lead'),
  });
  post = async (payload) => {
    await handlers.hook(payload, undefined, 'cursor');
    await feed.activity('team-lead');
  };
});
afterEach(async () => {
  feed.close();
  await rm(root, { recursive: true, force: true });
});

describe('a Cursor session in the console', () => {
  it('has its lead go idle when the turn ends, and stay idle once the session ends', async () => {
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    expect(lead()?.status).toBe('working');

    at(clock + 1000);
    await writeMain(assistant([text('Running the steps.'), { type: 'tool_use', name: 'Shell', input: { command: 'echo probe-ok' } }]));
    await post(hook('preToolUse'));
    at(clock + 1000);
    await post(hook('postToolUse'));
    expect(lead()?.status).toBe('working');

    // The last answer lands in the file after the hooks that close the turn.
    at(clock + 1000);
    await post(hook('afterAgentResponse'));
    at(clock + 1000);
    await post(hook('stop'));
    at(clock + 1000);
    await writeMain(assistant([text('done')]) + ENDED);
    await feed.activity('team-lead');
    expect(lead()?.status).toBe('idle');

    at(clock + 1000);
    await post(hook('sessionEnd'));
    expect(lead()?.status).toBe('idle');
  });

  it('works again on the next prompt after an idle turn', async () => {
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    at(clock + 1000);
    await post(hook('stop'));
    expect(lead()?.status).toBe('idle');
    at(clock + 1000);
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    expect(lead()?.status).toBe('working');
  });

  it('never gives a subagent a negative duration when its file is read after its Task returned', async () => {
    await writeMain(PROMPT + assistant([TASK]));
    await post(hook('beforeSubmitPrompt'));
    at(clock + 1000);
    await post(subHook('sessionStart'));
    at(clock + 1000);
    await post(subHook('postToolUse'));
    // The subagent's file shows up only after its parent's Task call returned.
    at(clock + 1000);
    await post({ ...hook('postToolUse'), tool_name: 'Task', tool_input: TASK_INPUT, tool_output: 'done' });
    at(clock + 1000);
    await writeSub(PROMPT + assistant([text('README.md')]) + ENDED);
    await feed.activity('team-lead');

    const nodes = flattenSubagents(project(events, false, clock).subagents?.['team-lead'] ?? []);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].durationMs).toBeGreaterThanOrEqual(0);
    // From the subagent's own first hook to its return: two seconds.
    expect(nodes[0].durationMs).toBe(2000);
  });

  it('never gives a subagent a negative duration when its Task line is read after the call returned', async () => {
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    at(clock + 1000);
    await post({ ...hook('postToolUse'), tool_name: 'Task', tool_input: TASK_INPUT, tool_output: 'done' });
    at(clock + 1000);
    await writeMain(assistant([TASK]));
    await feed.activity('team-lead');

    const nodes = flattenSubagents(project(events, false, clock).subagents?.['team-lead'] ?? []);
    expect(nodes).toHaveLength(1);
    // The call moves back to its result's hook: made and returned at once, not clamped to the read.
    expect(nodes[0].durationMs).toBe(0);
    expect(nodes[0].queuedAt).toBe(clock - 1000);
  });

  it('has its lead go idle when the session ends with no stop, as headless and a mid-turn /quit do', async () => {
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    at(clock + 1000);
    await writeMain(assistant([{ type: 'tool_use', name: 'Shell', input: { command: 'echo probe-ok' } }]));
    await post(hook('preToolUse'));
    expect(lead()?.status).toBe('working');
    at(clock + 1000);
    await post(hook('sessionEnd'));
    expect(lead()?.status).toBe('idle');
    // A line read later still belongs before the end.
    at(clock + 1000);
    await writeMain(assistant([text('late')]));
    await feed.activity('team-lead');
    expect(lead()?.status).toBe('idle');
  });

  it('keeps its lead idle when afterAgentResponse comes after the stop', async () => {
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    at(clock + 1000);
    await post(hook('stop'));
    at(clock + 1000);
    await post(hook('afterAgentResponse'));
    expect(lead()?.status).toBe('idle');
  });

  it('stamps a resumed session’s new turn at its own time, not at the old end', async () => {
    await writeMain(PROMPT);
    await post(hook('beforeSubmitPrompt'));
    at(clock + 1000);
    await post(hook('sessionEnd'));
    const ended = clock;
    // Resumed with no sessionStart seen.
    at(clock + 60_000);
    await writeMain(PROMPT.replace('go', 'again'));
    await post(hook('beforeSubmitPrompt'));
    expect(lead()?.status).toBe('working');
    const last = events.filter((e) => e.kind === 'transcript').flatMap((e) => (e.payload as { records: { timestamp?: string }[] }).records).at(-1);
    expect(Date.parse(last!.timestamp!)).toBeGreaterThan(ended);
  });
});
