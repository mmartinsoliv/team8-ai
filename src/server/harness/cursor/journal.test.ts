import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createJournal } from './journal';

const HOOKS = path.resolve(__dirname, '../../../../fixtures/cursor/hooks');
const hook = (name: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(HOOKS, `${name}.json`), 'utf8'));
const MAIN = '00000000-0000-4000-8000-000000000001';
const SUB = '00000000-0000-4000-8000-000000000002';

describe('the journal', () => {
  it('remembers when a session started and ended, where it works and on which model', () => {
    const j = createJournal();
    j.record(hook('sessionStart'), 100);
    expect(j.get(MAIN)).toMatchObject({ id: MAIN, started: 100, lastSeen: 100, folder: '/work/app', model: 'composer-2.5' });
    j.record(hook('sessionEnd'), 300);
    expect(j.get(MAIN)).toMatchObject({ started: 100, ended: 300, lastSeen: 300 });
    j.record(hook('sessionStart'), 400);
    expect(j.get(MAIN)?.ended).toBeUndefined();
  });

  it('keeps a result per finished call, keyed as the file keys it', () => {
    const j = createJournal();
    j.record(hook('postToolUse'), 10);
    j.record(hook('postToolUseFailure'), 20);
    expect(j.get(MAIN)?.results).toEqual([
      { key: 'Shell\u0000echo probe-ok', name: 'Shell', output: '{"output":"probe-ok\\n","exitCode":0}', durationMs: 897.086, at: 10 },
      { key: 'Read\u0000/work/app/missing.txt', name: 'Read', error: 'File not found: /work/app/missing.txt', durationMs: 1.4, at: 20 },
    ]);
  });

  it('counts one turn once, though stop and afterAgentResponse both report it', () => {
    const j = createJournal();
    j.record(hook('afterAgentResponse'), 10);
    j.record(hook('stop'), 11);
    expect(j.get(MAIN)?.usage).toEqual([{ input: 47354, output: 600, cacheRead: 23424, cacheWrite: 0, at: 11 }]);
  });

  it('files a subagent under its own id and knows its parent from where it writes', () => {
    const j = createJournal();
    j.record(hook('subagent-postToolUse'), 10);
    expect(j.parentOf(SUB)).toBe(MAIN);
    expect(j.parentOf(MAIN)).toBeUndefined();
    expect(j.get(SUB)?.results).toHaveLength(1);
    expect(j.ids()).toEqual([SUB]);
  });

  it('ignores a payload with no conversation id', () => {
    const j = createJournal();
    j.record({ hook_event_name: 'stop' }, 10);
    expect(j.ids()).toEqual([]);
  });
});
