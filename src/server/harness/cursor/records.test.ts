import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  folderOf, parseCursorLine, promptTimeOf, recordId, taskCallsOf, titleOf, toolInputOf, toolKey, toolNameOf, toRecord,
  type CursorLine,
} from './records';

const FIXTURES = path.resolve(__dirname, '../../../../fixtures/cursor');
const raw = (name: string) => readFileSync(path.join(FIXTURES, name), 'utf8').split('\n').filter(Boolean);
const AT = '2026-12-21T12:00:00.000Z';

describe('parseCursorLine', () => {
  it('reads messages and the turn-ended marker, and nothing else', () => {
    const lines = raw('session.jsonl').map(parseCursorLine);
    expect(lines[0]).toMatchObject({ kind: 'message', role: 'user' });
    expect(lines[1]).toMatchObject({ kind: 'message', role: 'assistant' });
    expect((lines[1] as Extract<CursorLine, { kind: 'message' }>).blocks).toHaveLength(3);
    expect(lines[4]).toEqual({ kind: 'turn-ended' });
    expect(lines[5]).toBeUndefined();
    // An unknown block is dropped; a message left with none is not a message.
    expect(lines[6]).toBeUndefined();
  });

  it('survives junk and half a line', () => {
    for (const junk of ['', '{', 'null', '5', '[]', '{"role":"user"}', '{"role":"x","message":{"content":[]}}']) {
      expect(parseCursorLine(junk)).toBeUndefined();
    }
  });
});

describe('tools', () => {
  const dyn = { name: 'CallDynamicTool', input: { namespace: 'cursor', toolName: 'Task', arguments: { description: 'd' } } };

  it('draws CallDynamicTool as the tool it calls', () => {
    expect(toolNameOf(dyn)).toBe('Task');
    expect(toolInputOf(dyn)).toEqual({ description: 'd' });
    expect(toolNameOf({ name: 'Shell', input: {} })).toBe('Shell');
  });

  it('keys a call by its name and main argument, whichever spelling the input uses', () => {
    expect(toolKey('Shell', { command: 'ls', cwd: '' })).toBe('Shell\u0000ls');
    expect(toolKey('Read', { path: '/a' })).toBe(toolKey('Read', { file_path: '/a' }));
    expect(toolKey('Write', { path: '/a', contents: 'x' })).toBe(toolKey('Write', { file_path: '/a', content: 'y' }));
    expect(toolKey('Grep', { pattern: 'p', path: '/a' })).toBe('Grep\u0000p');
    expect(toolKey('Glob', { glob_pattern: '*.ts' })).toBe('Glob\u0000*.ts');
    expect(toolKey('Task', { description: 'd', prompt: 'p' })).toBe('Task\u0000d');
    expect(toolKey('Mystery', { a: 1 })).toBe('Mystery');
    expect(toolKey('Shell', null)).toBe('Shell');
  });
});

describe('toRecord', () => {
  const lines = raw('session.jsonl').map(parseCursorLine);

  it('makes a user prompt a user record, timed by its own timestamp tag', () => {
    const rec = toRecord('s1', 1, lines[0]!, AT);
    expect(rec).toEqual({
      type: 'user',
      uuid: 'cursor:s1:1:0',
      timestamp: '2026-12-21T12:52:00.000Z',
      message: { role: 'user', content: 'List the files and say done.' },
    });
  });

  it('makes an assistant turn an assistant record with stable tool ids', () => {
    const rec = toRecord('s1', 3, lines[2]!, AT);
    expect(rec).toMatchObject({ type: 'assistant', uuid: 'cursor:s1:3:0', timestamp: AT });
    expect(rec!.message!.content).toEqual([
      { type: 'tool_use', id: recordId('s1', 3, 0), name: 'Write', input: { path: '/work/app/hello.txt', contents: 'hi' } },
      { type: 'tool_use', id: recordId('s1', 3, 1), name: 'Task', input: { description: 'List folder files', prompt: 'List the files in /work/app.', subagent_type: 'explore' } },
    ]);
    expect(toRecord('s1', 3, lines[2]!, AT)).toEqual(rec);
  });

  it('writes nothing for the turn-ended marker', () => {
    expect(toRecord('s1', 5, lines[4]!, AT)).toBeUndefined();
  });
});

describe('what a session says about itself', () => {
  const lines = raw('session.jsonl').map(parseCursorLine).filter((l): l is CursorLine => l !== undefined);

  it('titles it by its first prompt, without the tags', () => {
    expect(titleOf(lines)).toBe('List the files and say done.');
    expect(titleOf([])).toBeUndefined();
  });

  it('finds its folder from the first absolute path a tool was given', () => {
    expect(folderOf(lines)).toBe('/work/app');
    expect(folderOf([{ kind: 'message', role: 'assistant', blocks: [{ type: 'tool_use', name: 'Shell', input: { command: 'ls' } }] }])).toBeUndefined();
  });

  it('lists the Task calls a line makes, under their record ids', () => {
    expect(taskCallsOf('s1', 3, lines[2])).toEqual([
      { id: 'cursor:s1:3:1', description: 'List folder files', subagentType: 'explore' },
    ]);
    expect(taskCallsOf('s1', 2, lines[1])).toEqual([]);
  });

  it('reads the time of a prompt from its tag, and nothing from a tag it cannot read', () => {
    expect(promptTimeOf('<timestamp>Monday, Dec 21, 2026, 9:52 AM (UTC-3)</timestamp>\nx')).toBe('2026-12-21T12:52:00.000Z');
    expect(promptTimeOf('<timestamp>Tuesday, Jan 5, 2027, 12:05 PM (UTC+5:30)</timestamp>')).toBe('2027-01-05T06:35:00.000Z');
    expect(promptTimeOf('<timestamp>Friday, Jan 1, 2027, 12:00 AM (UTC)</timestamp>')).toBe('2027-01-01T00:00:00.000Z');
    expect(promptTimeOf('no tag')).toBeUndefined();
    expect(promptTimeOf('<timestamp>soon</timestamp>')).toBeUndefined();
  });
});
