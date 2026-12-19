import { expect, it } from 'vitest';
import { higherMode, observedModeOf, type ModeEvidence } from './session-mode';

const NONE: ModeEvidence = { members: 1, teammates: 0, workflow: false, subagents: 0 };
const of = (over: Partial<ModeEvidence>) => observedModeOf({ ...NONE, ...over });

it('names a session by what it has run', () => {
  expect(of({})).toBe('solo');
  expect(of({ members: 0 })).toBe('solo');
  expect(of({ subagents: 1 })).toBe('subagents');
  expect(of({ workflow: true })).toBe('workflow');
  expect(of({ members: 2 })).toBe('teammates');
  // Its members have left the config; their transcripts have not.
  expect(of({ teammates: 1 })).toBe('teammates');
});

it('takes the higher of two facts, in the order that picks the screen', () => {
  expect(of({ workflow: true, subagents: 3 })).toBe('workflow');
  expect(of({ members: 2, workflow: true })).toBe('teammates');
  expect(of({ members: 2, subagents: 3 })).toBe('teammates');
});

it('only ever moves up', () => {
  expect(higherMode('solo', undefined)).toBe('solo');
  expect(higherMode('solo', 'subagents')).toBe('subagents');
  expect(higherMode('workflow', 'subagents')).toBe('workflow');
  expect(higherMode('workflow', 'teammates')).toBe('teammates');
});
