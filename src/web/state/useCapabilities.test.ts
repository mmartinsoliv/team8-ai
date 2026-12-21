import { describe, expect, it } from 'vitest';
import { CLAUDE_CAPABILITIES } from '../../shared/harness';
import { MINIMAL_CAPABILITIES } from '../test/state-fixture';
import { capabilitiesOf } from './useCapabilities';
import { VIEW_IDS, soloViews, withCapabilities } from './useTeamState';

const harnesses = [
  { id: 'claude' as const, label: 'claude', capabilities: CLAUDE_CAPABILITIES },
  { id: 'codex' as const, label: 'codex', capabilities: MINIMAL_CAPABILITIES },
];

describe('capabilitiesOf', () => {
  it("reads the session on screen's harness off the frame", () => {
    expect(capabilitiesOf(harnesses, 'codex')).toBe(MINIMAL_CAPABILITIES);
  });
  it('reads as Claude Code when nothing is on screen, the frame lists no harnesses, or the harness is unknown', () => {
    expect(capabilitiesOf(harnesses, undefined)).toBe(CLAUDE_CAPABILITIES);
    expect(capabilitiesOf(undefined, 'codex')).toBe(CLAUDE_CAPABILITIES);
    expect(capabilitiesOf([], 'cursor')).toBe(CLAUDE_CAPABILITIES);
  });
});

describe('the views a session offers', () => {
  it("are exactly Claude Code's today, for a full capability set", () => {
    expect(withCapabilities(VIEW_IDS, CLAUDE_CAPABILITIES)).toEqual(['wall', 'overview', 'comms', 'tasks', 'trace', 'grid', 'usage']);
    expect(withCapabilities(soloViews(true), CLAUDE_CAPABILITIES)).toEqual(['wall', 'overview', 'trace', 'tasks', 'usage']);
    expect(withCapabilities(soloViews(false), CLAUDE_CAPABILITIES)).toEqual(['wall', 'overview', 'tasks', 'usage']);
  });
  it('lose comms without messaging and tasks without a task list', () => {
    expect(withCapabilities(VIEW_IDS, { ...CLAUDE_CAPABILITIES, messaging: false })).not.toContain('comms');
    expect(withCapabilities(VIEW_IDS, { ...CLAUDE_CAPABILITIES, tasks: false })).not.toContain('tasks');
    expect(withCapabilities(VIEW_IDS, MINIMAL_CAPABILITIES)).toEqual(['wall', 'overview', 'trace', 'grid', 'usage']);
  });
});
