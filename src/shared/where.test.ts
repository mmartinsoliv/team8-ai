import { describe, expect, it } from 'vitest';
import type { Repo } from './domain';
import type { TranscriptRecord } from './transcript';
import { EDITED_CAP, emptyFacts, foldFacts, touchOf, whereOf } from './where';

const assistant = (name: string, input: Record<string, unknown>, cwd?: string): TranscriptRecord => ({
  type: 'assistant',
  uuid: `u-${Math.random()}`,
  ...(cwd ? { cwd } : {}),
  message: { content: [{ type: 'tool_use', name, input }] },
});
const repo = (key: string): Repo => ({ key, name: key, root: `/r/${key}`, worktree: false });
const known: Record<string, Repo> = { '/a': repo('A'), '/a/sub': repo('A'), '/b': repo('B'), '/c': repo('C') };
const repoOf = (folder: string) => known[folder];

describe('touchOf', () => {
  it('reports the folder of a file an edit tool changed', () => {
    expect(touchOf(assistant('Edit', { file_path: '/a/sub/x.ts' }))).toEqual({ edited: ['/a/sub'] });
    expect(touchOf(assistant('Write', { file_path: '/b/y.md' }))).toEqual({ edited: ['/b'] });
    expect(touchOf(assistant('MultiEdit', { file_path: '/c/z.ts' }))).toEqual({ edited: ['/c'] });
    expect(touchOf(assistant('NotebookEdit', { notebook_path: '/c/n.ipynb' }))).toEqual({ edited: ['/c'] });
  });

  it('does not count reading, an unknown tool or a relative path as an edit', () => {
    expect(touchOf(assistant('Read', { file_path: '/a/x.ts' })).edited).toEqual([]);
    expect(touchOf(assistant('Grep', { path: '/a' })).edited).toEqual([]);
    expect(touchOf(assistant('Edit', { file_path: 'x.ts' })).edited).toEqual([]);
    expect(touchOf(assistant('Edit', {})).edited).toEqual([]);
  });

  it('reports the cwd a record carries, and none when it carries none', () => {
    expect(touchOf({ type: 'user', cwd: '/a' }).cwd).toBe('/a');
    expect(touchOf({ type: 'user' }).cwd).toBeUndefined();
    expect(touchOf({ type: 'user', cwd: '' }).cwd).toBeUndefined();
  });
});

describe('foldFacts', () => {
  it('keeps distinct edited folders, latest last, and the newest cwd', () => {
    const facts = emptyFacts();
    foldFacts(facts, [
      assistant('Edit', { file_path: '/a/x.ts' }, '/a'),
      assistant('Edit', { file_path: '/b/y.ts' }, '/b'),
      assistant('Edit', { file_path: '/a/z.ts' }, '/a'),
    ]);
    expect(facts).toEqual({ cwd: '/a', edited: ['/b', '/a'] });
  });

  it('drops the oldest folder past the cap', () => {
    const facts = emptyFacts();
    foldFacts(facts, Array.from({ length: EDITED_CAP + 3 }, (_, i) => assistant('Edit', { file_path: `/d${i}/f.ts` })));
    expect(facts.edited).toHaveLength(EDITED_CAP);
    expect(facts.edited[0]).toBe('/d3');
    expect(facts.edited.at(-1)).toBe(`/d${EDITED_CAP + 2}`);
  });
});

describe('whereOf', () => {
  it('prefers the repository of the last edited folder', () => {
    const facts = { cwd: '/b', edited: ['/c', '/a/sub'] };
    const where = whereOf(facts, '/session', repoOf);
    expect(where).toMatchObject({ folder: '/a/sub', source: 'edited', repo: { key: 'A' } });
  });

  it('lists the other repositories it edited, latest first, never the current one twice', () => {
    const facts = { edited: ['/c', '/b', '/a', '/a/sub'] };
    const where = whereOf(facts, '/session', repoOf);
    expect(where?.repo?.key).toBe('A');
    expect(where?.also.map((r) => r.key)).toEqual(['B', 'C']);
  });

  it('falls back to its own reported folder when it has edited nothing', () => {
    expect(whereOf({ cwd: '/b', edited: [] }, '/a', repoOf)).toMatchObject({ folder: '/b', source: 'reported', repo: { key: 'B' }, also: [] });
  });

  it('falls back to the session folder, marked inherited', () => {
    expect(whereOf(undefined, '/a', repoOf)).toMatchObject({ folder: '/a', source: 'inherited', repo: { key: 'A' } });
    expect(whereOf(emptyFacts(), '/a', repoOf)?.source).toBe('inherited');
  });

  it('shows the folder alone when it is not in a repository', () => {
    const where = whereOf({ edited: ['/tmp/scratch'] }, '/a', repoOf);
    expect(where).toEqual({ folder: '/tmp/scratch', source: 'edited', also: [] });
  });

  it('answers nothing when there is no fact and no session folder', () => {
    expect(whereOf(undefined, '', repoOf)).toBeUndefined();
  });
});
