import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJournal } from './journal';
import {
  createCursorLook, describe as describeSession, findSessions, isLive, LIVE_WINDOW_MS, pastOf, resumeCommand, rowOf, walk,
} from './discovery';

const PROMPT = (text: string) =>
  `${JSON.stringify({ role: 'user', message: { content: [{ type: 'text', text: `<user_query>\n${text}\n</user_query>` }] } })}\n`;
const READ = `${JSON.stringify({ role: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { path: '/work/app/a.ts' } }] } })}\n`;
const ENDED = `${JSON.stringify({ type: 'turn_ended', status: 'success' })}\n`;

let root: string;
beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'cursor-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function session(id: string, body: string, opts: { ageMs?: number; subagents?: string[]; project?: string } = {}) {
  const dir = path.join(root, opts.project ?? 'work-app', 'agent-transcripts', id);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  await writeFile(file, body);
  for (const sub of opts.subagents ?? []) {
    await mkdir(path.join(dir, 'subagents'), { recursive: true });
    await writeFile(path.join(dir, 'subagents', `${sub}.jsonl`), PROMPT('sub'));
  }
  if (opts.ageMs) {
    const t = (Date.now() - opts.ageMs) / 1000;
    await utimes(file, t, t);
  }
  return file;
}

describe('finding sessions', () => {
  it('finds nothing where there is no folder', async () => {
    expect(await findSessions(path.join(root, 'nope'))).toEqual([]);
  });

  it('finds every session file and its subagents, across projects', async () => {
    await session('a', PROMPT('one'), { subagents: ['s1', 's2'] });
    await session('b', PROMPT('two'), { project: 'other' });
    const found = (await findSessions(root)).sort((x, y) => x.id.localeCompare(y.id));
    expect(found.map((s) => [s.id, s.subagents.sort()])).toEqual([['a', ['s1', 's2']], ['b', []]]);
    expect(found[0].file).toBe(path.join(root, 'work-app', 'agent-transcripts', 'a', 'a.jsonl'));
  });
});

describe('liveness', () => {
  it('is live while its file or its hooks moved in the last 15 minutes, and not after sessionEnd', async () => {
    await session('fresh', PROMPT('x'));
    await session('old', PROMPT('x'), { ageMs: LIVE_WINDOW_MS + 60_000 });
    const journal = createJournal();
    const now = Date.now();
    const [fresh, old] = ['fresh', 'old'].map((id) => (async () => (await findSessions(root)).find((s) => s.id === id)!)());
    expect(isLive(await fresh, journal, now)).toBe(true);
    expect(isLive(await old, journal, now)).toBe(false);
    journal.record({ conversation_id: 'old', hook_event_name: 'preToolUse' }, now);
    expect(isLive(await old, journal, now)).toBe(true);
    journal.record({ conversation_id: 'fresh', hook_event_name: 'sessionEnd' }, now);
    expect(isLive(await fresh, journal, now)).toBe(false);
  });
});

describe('what a session shows', () => {
  it('titles it by its first prompt, places it by its hooks or its tools, and says when a turn is open', async () => {
    await session('a', PROMPT('Fix the build') + READ);
    const [s] = await findSessions(root);
    const journal = createJournal();
    expect(await describeSession(s, journal)).toEqual({ title: 'Fix the build', folder: '/work/app', busy: true });
    journal.record({ conversation_id: 'a', workspace_roots: ['/real/place'] }, 1);
    expect((await describeSession(s, journal)).folder).toBe('/real/place');
  });

  it('falls back to session-<8> and no folder, and is idle once the turn ended', async () => {
    await session('abcdef0123', ENDED);
    const [s] = await findSessions(root);
    expect(await describeSession(s, createJournal())).toEqual({ title: 'session-abcdef01', folder: '', busy: false });
  });

  it('rows a live session under its key, with its mode', async () => {
    await session('a', PROMPT('x') + READ, { subagents: ['s1'] });
    const [s] = await findSessions(root);
    expect(await rowOf(s, createJournal(), 'cursor__a')).toEqual({
      id: 'cursor__a', harness: 'cursor', title: 'x', members: 1, folder: '/work/app', busy: true, current: true,
      observedMode: 'subagents', subagents: 1,
    });
  });

  it('rows an ended session with its resume folder and its end', async () => {
    await session('a', PROMPT('x') + READ + ENDED, { ageMs: LIVE_WINDOW_MS * 2 });
    const [s] = await findSessions(root);
    expect(await pastOf(s, createJournal())).toEqual({
      id: 'cursor__a', harness: 'cursor', title: 'x', folder: '/work/app', resumeFrom: '/work/app', observedMode: 'solo', endedAt: s.mtimeMs,
    });
  });

  it('resumes from its folder, quoted', () => {
    expect(resumeCommand("/w/it's", 'a')).toBe(`cd '/w/it'\\''s' && cursor-agent --resume a`);
    expect(resumeCommand('', 'a')).toBe('cursor-agent --resume a');
  });
});

describe('the look', () => {
  it('knows a session on disk, and names one that is not', async () => {
    await session('a', PROMPT('x'), { subagents: ['s1'] });
    const look = createCursorLook(root, createJournal(), Date.now);
    expect(await look.resolve('cursor__a')).toEqual({ key: 'cursor__a', session: 'cursor__a', about: 'cursor__a', members: 1, known: true });
    expect(await look.resolve('cursor__zz')).toMatchObject({ known: false });
    expect(await look.facts('cursor__a', 1)).toEqual({ sessionName: 'x', observedMode: 'subagents' });
    expect(await look.facts('cursor__zz', 1)).toEqual({});
    expect(await look.resolveTeam('t')).toHaveProperty('missing');
  });

  it('prefers the session on screen while it lives, else the newest live one, else nothing', async () => {
    await session('old', PROMPT('x'), { ageMs: 60_000 });
    await session('new', PROMPT('y'));
    await session('gone', PROMPT('z'), { ageMs: LIVE_WINDOW_MS * 2 });
    const read = await walk(root, Date.now());
    const look = createCursorLook(root, createJournal(), Date.now, read);
    expect((await look.preferred('cursor__old'))?.key).toBe('cursor__old');
    expect((await look.preferred(''))?.key).toBe('cursor__new');
    expect((await look.preferred('cursor__gone'))?.key).toBe('cursor__new');
    expect(await createCursorLook(path.join(root, 'none'), createJournal(), Date.now).preferred('')).toBeUndefined();
  });
});
