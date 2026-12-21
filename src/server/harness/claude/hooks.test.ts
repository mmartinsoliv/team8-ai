import { describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAskContext } from './ask-context';
import type { HookEvent } from '../hooks';
import { agentNameFrom, claudeHooks, isForeign } from './hooks';

describe('agentNameFrom', () => {
  it('strips the a-prefix and 16-hex suffix of a subagent id', () => {
    expect(agentNameFrom('aprobe-alpha-84fd551b27de6433')).toBe('probe-alpha');
    expect(agentNameFrom('aprobe-charlie-12ee4cb1ed35cf7c')).toBe('probe-charlie');
  });

  it('takes the bare name from an agentId', () => {
    expect(agentNameFrom('probe-bravo@session-98b0b4a7')).toBe('probe-bravo');
  });

  it('falls back to the lead name', () => {
    expect(agentNameFrom(undefined)).toBe('team-lead');
    expect(agentNameFrom(null, 'lead')).toBe('lead');
  });
});

const event = (payload: unknown): HookEvent => {
  const out = claudeHooks.translate('hook', payload, 'team-lead');
  if (!out || out.route !== 'hook') throw new Error('not a hook event');
  return out;
};

describe('translating a Claude Code hook', () => {
  it('reads a permission request', () => {
    expect(
      event({
        hook_event_name: 'PermissionRequest', session_id: 's1', agent_id: 'probe@team', tool_name: 'Bash',
        tool_input: { command: 'ls' }, transcript_path: '/t.jsonl', timeout: 30,
      }),
    ).toMatchObject({
      route: 'hook', kind: 'permission', name: 'PermissionRequest', agent: 'probe', scoped: true, session: 's1',
      tool: 'Bash', input: { command: 'ls' }, transcript: '/t.jsonl', timeoutMs: 30,
    });
  });

  it('names the lead when no agent is given, and says the event is not scoped', () => {
    expect(event({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'hi' })).toMatchObject({
      kind: 'prompt', agent: 'team-lead', scoped: false, text: 'hi',
    });
  });

  it('takes an empty agent_id for the lead, and so not scoped', () => {
    expect(event({ hook_event_name: 'SessionEnd', session_id: 's1', agent_id: '' })).toMatchObject({
      agent: 'team-lead', scoped: false,
    });
  });

  it('wires the ask-context reader, which answers nothing for a missing file', async () => {
    expect(claudeHooks.askContext).toBeTypeOf('function');
    expect(await claudeHooks.askContext?.('/nonexistent/team8-ai-test.jsonl')).toBeUndefined();
  });

  it('answers with what readAskContext reads from a transcript', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-hooks-'));
    try {
      const file = path.join(dir, 't.jsonl');
      const ts = '2026-10-17T10:00:00.000Z';
      const line = (content: unknown[]) =>
        JSON.stringify({ type: 'assistant', uuid: 'a1', timestamp: ts, message: { role: 'assistant', content } });
      await fs.writeFile(
        file,
        [line([{ type: 'text', text: 'Which jobs block the release?' }, { type: 'tool_use', id: 'tu1', name: 'AskUserQuestion', input: { questions: [] } }])].join('\n') + '\n',
      );
      const expected = await readAskContext(file);
      expect(expected).toBe('Which jobs block the release?');
      expect(await claudeHooks.askContext?.(file)).toBe(expected);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['PostToolUse', 'tool-done'],
    ['SessionEnd', 'session-end'],
    ['PreToolUse', 'other'],
    ['', 'other'],
  ])('maps %s to %s', (name, kind) => {
    expect(event({ hook_event_name: name }).kind).toBe(kind);
  });

  it('prefers the message over the prompt as the text', () => {
    expect(event({ hook_event_name: 'Notification', message: 'm', prompt: 'p' }).text).toBe('m');
  });

  it('reads the statusline, tolerating both spellings of a rate limit', () => {
    expect(
      claudeHooks.translate(
        'statusline',
        {
          agent_id: 'aprobe-0123456789abcdef', cost: { total_cost_usd: 1.5 },
          context_window: { used_tokens: 10, max_tokens: 100 }, gitBranch: 'main',
          rate_limits: { five_hour: { used_pct: 40, resets_at: 'soon' }, seven_day: 7 },
        },
        'team-lead',
      ),
    ).toMatchObject({
      route: 'statusline', agent: 'probe',
      totalCostUsd: 1.5, contextTokens: 10, contextWindow: 100, branch: 'main', fiveHourPct: 40, sevenDayPct: 7, resetsAt: 'soon',
    });
  });

  it('keeps only teammates from the subagent status rows', () => {
    const out = claudeHooks.translate(
      'substatus',
      { tasks: [
        { type: 'in_process_teammate', name: 'probe', tokenCount: 5, status: 'running', model: 'm' },
        { type: 'local_agent', name: 'ignored' },
        { name: 'no type' },
      ] },
      'team-lead',
    );
    expect(out).toEqual({ route: 'substatus', rows: [{ agent: 'probe', tokenCount: 5, contextWindowSize: undefined, status: 'running', model: 'm' }] });
  });

  it('never throws on what is not a payload', () => {
    for (const junk of [null, undefined, 5, 'x', [], {}]) {
      for (const route of ['hook', 'statusline', 'substatus'] as const) {
        expect(() => claudeHooks.translate(route, junk, 'team-lead')).not.toThrow();
      }
    }
  });
});

describe('a payload from another harness', () => {
  it('is dropped, on every route', () => {
    for (const route of ['hook', 'statusline', 'substatus'] as const) {
      expect(claudeHooks.translate(route, { harness: 'cursor', hook_event_name: 'PermissionRequest' }, 'team-lead')).toBeUndefined();
    }
  });
  it('is told by a harness field that is not claude, and only by that', () => {
    expect(isForeign({ harness: 'codex' })).toBe(true);
    expect(isForeign({ harness: 'claude' })).toBe(false);
    expect(isForeign({ harness: 5 })).toBe(false);
    expect(isForeign({})).toBe(false);
  });
  it('reads a Cursor payload as foreign, since Cursor loads Claude Code hooks and plugins', () => {
    expect(isForeign({ cursor_version: '2026.12.15-99da7c2', hook_event_name: 'preToolUse' })).toBe(true);
    expect(isForeign({ cursor_version: 5 })).toBe(false);
    expect(claudeHooks.translate('hook', { cursor_version: '2026.12.15', hook_event_name: 'postToolUse', session_id: 's' }, 'lead')).toBeUndefined();
  });
});

describe('answering a Claude Code hook', () => {
  const request = event({ hook_event_name: 'PermissionRequest' });
  it('allows, with the input the operator changed', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'allow', updatedInput: { a: 1 } } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput: { a: 1 } } },
    });
  });
  it('allows without a changed input', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'allow' } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  });
  it('denies with the reason, or an empty one', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'deny', reason: 'no' } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'no' } },
    });
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'deny' } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: '' } },
    });
  });
  it('leaves the decision to the terminal when the call was withdrawn, and when there is nothing to say', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'withdrawn' } })).toEqual({});
    expect(claudeHooks.answer(request, { kind: 'none' })).toEqual({});
  });
  it('adds a reminder as context after a tool call', () => {
    expect(claudeHooks.answer(request, { kind: 'reminder', text: 'hello' })).toEqual({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'hello' },
    });
  });
});
