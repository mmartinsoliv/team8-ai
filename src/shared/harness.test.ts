import { expect, it } from 'vitest';
import { CURSOR_CAPABILITIES, parseSessionKey, sessionKey } from './harness';

const ID = '0199a3f2-1c00-7a11-9e55-aa01bb02cc03';

it('keeps a Claude Code id bare, so every URL written before still opens', () => {
  expect(sessionKey('claude', ID)).toBe(ID);
  expect(parseSessionKey(ID)).toEqual({ harness: 'claude', id: ID });
});

it('prefixes any other harness, and reads it back', () => {
  expect(sessionKey('codex', ID)).toBe(`codex__${ID}`);
  expect(parseSessionKey(`codex__${ID}`)).toEqual({ harness: 'codex', id: ID });
  expect(parseSessionKey(`cursor__${ID}`)).toEqual({ harness: 'cursor', id: ID });
});

it('fits the allowlist the routes already apply to a segment', () => {
  expect(sessionKey('codex', ID)).toMatch(/^[A-Za-z0-9_-]+$/);
});

it('reads a prefix it does not know, or one with no id after it, as a Claude Code id', () => {
  for (const key of [`other__${ID}`, 'codex__', '__x', 'claude__x', '']) {
    expect(parseSessionKey(key)).toEqual({ harness: 'claude', id: key });
  }
});

it('declares what Cursor reports: tokens, and nothing it cannot honour', () => {
  expect(CURSOR_CAPABILITIES).toEqual({
    teams: false, workflows: false, messaging: false, approvals: false, tasks: false,
    tokenUsage: true, cost: false, exactTimestamps: false, brief: false,
    usageNote: 'Tokens counted while the console was running',
  });
});
