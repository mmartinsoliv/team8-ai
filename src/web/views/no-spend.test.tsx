// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCast } from '../../shared/cast';
import type { Brief } from '../../shared/domain';
import { CLAUDE_CAPABILITIES, CURSOR_CAPABILITIES } from '../../shared/harness';
import { FIXTURE_NOW, fixtureAgents } from '../agents.fixture';
import { CapabilitiesContext } from '../state/useCapabilities';
import { CastContext } from '../state/useCast';
import { sampleTeamState } from '../test/state-fixture';
import { LeftSession } from './LeftSession';
import { Overview } from './Overview';
import { TeamTrace } from './TeamTrace';
import { Trace } from './Trace';
import { Wall } from './Wall';

afterEach(cleanup);

const agents = fixtureAgents();
const state = sampleTeamState();
const brief: Brief = {
  generatedAt: FIXTURE_NOW - 60_000,
  model: 'm',
  inputs: { windowMin: 5, transcripts: 2, tasks: 1 },
  rows: [],
  usage: { in: 9_400, out: 210, costUsd: 0.0031 },
  pending: false,
  signature: 'sig',
} as unknown as Brief;
const sub = {
  toolUseId: 't1', name: 'a', agentType: 'Explore', depth: 1, startedAt: 0, endedAt: 1000,
  status: 'done', tokens: 4_000, children: [],
} as never;

const views: Record<string, () => ReactNode> = {
  trace: () => <Trace agent="team-lead" subagents={[sub]} now={60_000} selected={null} onSelect={vi.fn()} />,
  teamTrace: () => (
    <TeamTrace agents={state.agents} tasks={state.tasks} mail={state.mail} startedAt={state.startedAt} now={FIXTURE_NOW}
      focused={null} onFocus={vi.fn()} onOpenWall={vi.fn()} onOpenMail={vi.fn()} />
  ),
  wall: () => <Wall agents={agents} focused="probe-alpha" onFocus={vi.fn()} now={FIXTURE_NOW} />,
  overview: () => (
    <Overview agents={agents} tasks={[]} mail={[]} needsYou={[]} brief={brief} sessionId="s" startedAt={FIXTURE_NOW - 3_600_000}
      focused={null} onOpenWall={vi.fn()} now={FIXTURE_NOW} readOnly={false} />
  ),
  leftSession: () => (
    <LeftSession state={state} now={FIXTURE_NOW} awaySince={{ at: FIXTURE_NOW - 90_000, cost: 0 }} elsewhere={[]}
      onWatchAgain={vi.fn()} onEndForReal={vi.fn()} onSwitchTo={vi.fn()} />
  ),
};

function drawn(name: string, capabilities: typeof CLAUDE_CAPABILITIES): string {
  const { container } = render(
    <CapabilitiesContext.Provider value={capabilities}>
      <CastContext value={buildCast(agents, 'none')}>{views[name]()}</CastContext>
    </CapabilitiesContext.Provider>,
  );
  return container.textContent ?? '';
}

describe.each(Object.keys(views))('%s', (name) => {
  it('draws no dollar figure when the harness reports no cost', () => {
    expect(drawn(name, CURSOR_CAPABILITIES)).not.toMatch(/\$/);
  });
  it('still draws spend for Claude Code', () => {
    expect(drawn(name, CLAUDE_CAPABILITIES)).toMatch(/\$/);
  });
});
