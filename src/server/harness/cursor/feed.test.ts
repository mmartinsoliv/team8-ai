import { readFileSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TranscriptPayload, SubagentPayload } from '../../project';
import type { StoredEvent } from '../../store';
import type { EventSink } from '../contract';
import { openCursorFeed } from './feed';
import { createJournal, type Journal } from './journal';

const MAIN = '00000000-0000-4000-8000-000000000001';
const SUB = '00000000-0000-4000-8000-000000000002';
const KEY = `cursor__${MAIN}`;
const HOOKS = path.resolve(__dirname, '../../../../fixtures/cursor/hooks');
const hook = (name: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(HOOKS, `${name}.json`), 'utf8'));
const FIXTURES = path.resolve(__dirname, '../../../../fixtures/cursor');

let root: string;
let dir: string;
let journal: Journal;
let events: StoredEvent[];
const sink: EventSink = {
  append(kind, payload, agent) {
    const ev = { seq: events.length + 1, ts: 0, kind, agent, payload } as StoredEvent;
    events.push(ev);
    return ev;
  },
  replay: () => [...events],
};
const records = () => events.filter((e) => e.kind === 'transcript').flatMap((e) => (e.payload as TranscriptPayload).records);
const subagents = () => events.filter((e) => e.kind === 'subagent').map((e) => e.payload as SubagentPayload);
const open = () => openCursorFeed({
  projectsRoot: root, journal, sink, pollMs: 60_000, now: () => Date.parse('2026-12-21T13:00:00Z'),
  target: { key: KEY, session: KEY, about: KEY, members: 1, known: true },
});

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'cursor-feed-'));
  dir = path.join(root, 'work-app', 'agent-transcripts', MAIN);
  await mkdir(path.join(dir, 'subagents'), { recursive: true });
  journal = createJournal();
  events = [];
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const writeMain = (text: string) => appendFile(path.join(dir, `${MAIN}.jsonl`), text);
const fixture = (name: string) => readFileSync(path.join(FIXTURES, name), 'utf8');

describe('the Cursor feed', () => {
  it('writes the session as transcript records for the lead, each once', async () => {
    await writeMain(fixture('session.jsonl'));
    const feed = open();
    await feed.load();
    await feed.activity('team-lead');
    expect(events.every((e) => e.kind !== 'transcript' || e.agent === 'team-lead')).toBe(true);
    expect(records().map((r) => r.uuid)).toEqual([`cursor:${MAIN}:1:0`, `cursor:${MAIN}:2:0`, `cursor:${MAIN}:3:0`, `cursor:${MAIN}:4:0`]);
    feed.close();
  });

  it('joins a hook’s result to its call by key, and a stranger by name', async () => {
    await writeMain(fixture('session.jsonl'));
    journal.record(hook('postToolUse'), Date.parse('2026-12-21T12:52:30Z'));
    journal.record({ ...hook('postToolUse'), tool_name: 'Write', tool_input: { file_path: '/elsewhere' }, tool_output: 'ok' }, 2);
    const feed = open();
    await feed.load();
    const results = records().filter((r) => r.type === 'user' && Array.isArray(r.message?.content));
    expect(results.map((r) => (r.message!.content as { tool_use_id: string }[])[0].tool_use_id)).toEqual([
      `cursor:${MAIN}:2:1`, // Shell echo probe-ok, by key
      `cursor:${MAIN}:3:0`, // Write, by name
    ]);
    expect(results[0]).toMatchObject({ timestamp: '2026-12-21T12:52:30.000Z' });
    feed.close();
  });

  it('keeps a result that has no call yet until its call is written', async () => {
    journal.record(hook('postToolUse'), 1);
    const feed = open();
    await writeMain(fixture('session.jsonl').split('\n')[0] + '\n');
    await feed.load();
    expect(records().filter((r) => r.type === 'user')).toHaveLength(1);
    await writeMain(fixture('session.jsonl').split('\n')[1] + '\n');
    await feed.activity('team-lead');
    expect(records().filter((r) => r.type === 'user')).toHaveLength(2);
    feed.close();
  });

  it('turns each turn’s tokens into one usage record on the session’s model', async () => {
    await writeMain(fixture('session.jsonl'));
    journal.record(hook('afterAgentResponse'), 5);
    journal.record(hook('stop'), 6);
    const feed = open();
    await feed.load();
    const usage = records().filter((r) => r.message?.usage);
    expect(usage).toHaveLength(1);
    expect(usage[0].message).toMatchObject({
      model: 'composer-2.5',
      usage: { input_tokens: 47354, output_tokens: 600, cache_read_input_tokens: 23424, cache_creation_input_tokens: 0 },
    });
    feed.close();
  });

  it('sends a subagent under its parent’s Task call, and returns it when its file ends', async () => {
    await writeMain(fixture('session.jsonl'));
    await appendFile(path.join(dir, 'subagents', `${SUB}.jsonl`), fixture('subagent.jsonl'));
    const feed = open();
    await feed.load();
    const last = subagents().at(-1)!;
    expect(last).toMatchObject({ toolUseId: `cursor:${MAIN}:3:1`, agentId: SUB, meta: { agentType: 'explore', description: 'List folder files' } });
    const taskResult = records().find((r) => r.type === 'user' && JSON.stringify(r.message?.content).includes(`cursor:${MAIN}:3:1`));
    expect(taskResult).toBeDefined();
    feed.close();
  });

  it('reads nothing once closed, and starts after its marker', async () => {
    await writeMain(fixture('session.jsonl'));
    const first = open();
    await first.load();
    const marker = first.close();
    const before = records().length;
    await writeMain(`${JSON.stringify({ role: 'assistant', message: { content: [{ type: 'text', text: 'more' }] } })}\n`);
    await first.activity('team-lead');
    expect(records()).toHaveLength(before);
    const second = openCursorFeed({
      projectsRoot: root, journal, sink, pollMs: 60_000, marker: marker as never,
      target: { key: KEY, session: KEY, about: KEY, members: 1, known: true },
    });
    await second.load();
    expect(records().slice(before).map((r) => r.uuid)).toEqual([`cursor:${MAIN}:8:0`]);
    second.close();
  });
});
