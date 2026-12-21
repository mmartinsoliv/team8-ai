import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createCursorHooks, isOlderCursor } from './hooks';
import { createJournal } from './journal';

const HOOKS = path.resolve(__dirname, '../../../../fixtures/cursor/hooks');
const hook = (name: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(HOOKS, `${name}.json`), 'utf8'));
const MAIN = 'cursor__00000000-0000-4000-8000-000000000001';

describe('the Cursor translator', () => {
  it('names each event in no harness’s words, and never as a permission', () => {
    const t = createCursorHooks(createJournal());
    const kinds = Object.fromEntries(
      ['sessionStart', 'beforeSubmitPrompt', 'preToolUse', 'postToolUse', 'postToolUseFailure', 'afterAgentResponse', 'stop', 'sessionEnd']
        .map((n) => [n, (t.translate('hook', hook(n), 'team-lead') as { kind: string }).kind]),
    );
    expect(kinds).toEqual({
      sessionStart: 'other', beforeSubmitPrompt: 'prompt', preToolUse: 'other', postToolUse: 'tool-done',
      postToolUseFailure: 'tool-done', afterAgentResponse: 'other', stop: 'other', sessionEnd: 'session-end',
    });
  });

  it('files each event under the name the console reads an agent’s lifecycle by', () => {
    const t = createCursorHooks(createJournal());
    const names = Object.fromEntries(
      ['sessionStart', 'beforeSubmitPrompt', 'preToolUse', 'postToolUse', 'postToolUseFailure', 'afterAgentResponse', 'stop', 'sessionEnd']
        .map((n) => [n, (t.translate('hook', hook(n), 'team-lead') as { name: string }).name]),
    );
    expect(names).toEqual({
      sessionStart: 'SessionStart', beforeSubmitPrompt: 'UserPromptSubmit', preToolUse: 'PreToolUse', postToolUse: 'PostToolUse',
      postToolUseFailure: 'PostToolUseFailure', afterAgentResponse: 'afterAgentResponse', stop: 'Stop', sessionEnd: 'SessionEnd',
    });
  });

  it('carries the session key, the lead, the tool and the prompt', () => {
    const t = createCursorHooks(createJournal());
    expect(t.translate('hook', hook('postToolUse'), 'team-lead')).toEqual({
      route: 'hook', kind: 'tool-done', name: 'PostToolUse', agent: 'team-lead', scoped: false, session: MAIN,
      tool: 'Shell', input: { command: 'echo probe-ok', cwd: '', timeout: 30000 }, text: undefined,
      transcript: expect.stringContaining('.jsonl'),
    });
    expect(t.translate('hook', hook('beforeSubmitPrompt'), 'team-lead')).toMatchObject({ kind: 'prompt', text: 'List the files and say done.' });
  });

  it('files a subagent’s hook under its parent session, as that subagent', () => {
    const t = createCursorHooks(createJournal());
    expect(t.translate('hook', hook('subagent-postToolUse'), 'team-lead')).toMatchObject({
      session: MAIN, agent: '00000000-0000-4000-8000-000000000002', scoped: true,
    });
  });

  it('writes every payload into the journal as it translates it', () => {
    const journal = createJournal();
    const t = createCursorHooks(journal, { now: () => 42 });
    t.translate('hook', hook('stop'), 'team-lead');
    expect(journal.get('00000000-0000-4000-8000-000000000001')?.usage).toHaveLength(1);
  });

  it('answers nothing, whatever it is asked, so Cursor decides as it would have', () => {
    const t = createCursorHooks(createJournal());
    const request = t.translate('hook', hook('preToolUse'), 'team-lead');
    if (!request || request.route !== 'hook') throw new Error('no request');
    expect(t.answer(request, { kind: 'permission', outcome: { decision: 'allow' } })).toEqual({});
    expect(t.answer(request, { kind: 'permission', outcome: { decision: 'deny', reason: 'x' } })).toEqual({});
    expect(t.answer(request, { kind: 'reminder', text: 'x' })).toEqual({});
  });

  it('takes no statusline or substatus, nor a payload that is not Cursor’s, and survives junk', () => {
    const t = createCursorHooks(createJournal());
    expect(t.translate('statusline', hook('stop'), 'team-lead')).toBeUndefined();
    expect(t.translate('substatus', hook('stop'), 'team-lead')).toBeUndefined();
    expect(t.translate('hook', { hook_event_name: 'PostToolUse', session_id: 's' }, 'team-lead')).toBeUndefined();
    expect(t.translate('hook', { ...hook('stop'), harness: 'claude' }, 'team-lead')).toBeUndefined();
    for (const junk of [null, undefined, 5, 'x', [], {}]) expect(() => t.translate('hook', junk, 'team-lead')).not.toThrow();
  });

  it('warns once per Cursor version older than the one tested', () => {
    const warn = vi.fn();
    const t = createCursorHooks(createJournal(), { warn });
    const old = { ...hook('stop'), cursor_version: '2026.08.01-abc' };
    t.translate('hook', old, 'team-lead');
    t.translate('hook', old, 'team-lead');
    t.translate('hook', hook('stop'), 'team-lead');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('2026.08.01');
  });

  it('compares versions by date', () => {
    expect(isOlderCursor('2026.09.09-x')).toBe(true);
    expect(isOlderCursor('2026.09.10-fd3934a')).toBe(false);
    expect(isOlderCursor('2026.12.15-99da7c2')).toBe(false);
    expect(isOlderCursor('nonsense')).toBe(false);
  });
});
