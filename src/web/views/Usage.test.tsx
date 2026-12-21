// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { WorkflowRun } from '../../shared/domain';
import { CLAUDE_CAPABILITIES, type Capabilities } from '../../shared/harness';
import { CapabilitiesContext } from '../state/useCapabilities';
import { MINIMAL_CAPABILITIES, sampleTeamState } from '../test/state-fixture';
import { Usage } from './Usage';

afterEach(cleanup);

const RUN: WorkflowRun = {
  runId: 'wf_d36b25c0-f96',
  status: 'completed',
  live: false,
  logs: [],
  phases: [],
  agents: [],
};

it('renders the team-mode body for mode="team"', () => {
  render(
    <Usage
      mode="team"
      state={sampleTeamState()}
      now={0}
      focused={null}
      onFocus={vi.fn()}
      spendSamples={[]}
    />,
  );
  expect(screen.getByTestId('usage')).toBeTruthy();
  expect(screen.queryByTestId('workflow-usage')).toBeNull();
});

it('renders the solo-mode body for mode="solo"', () => {
  render(<Usage mode="solo" state={sampleTeamState()} now={0} onOpenCall={vi.fn()} />);
  expect(screen.getByTestId('usage-solo')).toBeTruthy();
  expect(screen.queryByTestId('usage')).toBeNull();
});

it('renders the workflow-mode body for mode="workflow"', () => {
  render(<Usage mode="workflow" run={RUN} now={0} />);
  expect(screen.getByTestId('workflow-usage')).toBeTruthy();
  expect(screen.queryByTestId('usage')).toBeNull();
});

function usageUnder(capabilities: Capabilities, mode: 'team' | 'solo') {
  render(
    <CapabilitiesContext.Provider value={capabilities}>
      {mode === 'team' ? (
        <Usage mode="team" state={sampleTeamState()} now={0} focused={null} onFocus={vi.fn()} spendSamples={[]} />
      ) : (
        <Usage mode="solo" state={sampleTeamState()} now={0} onOpenCall={vi.fn()} />
      )}
    </CapabilitiesContext.Provider>,
  );
}

it.each(['team', 'solo'] as const)('says the %s figures are not reported, never zero, for a harness that reports none', (mode) => {
  usageUnder(MINIMAL_CAPABILITIES, mode);
  expect(screen.getByText('Token usage: not reported by this harness')).toBeTruthy();
  expect(screen.getByText('Nothing here is zero: the harness does not say.')).toBeTruthy();
  expect(screen.queryByText('Where the tokens go')).toBeNull();
  expect(screen.queryByText(/\$0/)).toBeNull();
});

it.each(['team', 'solo'] as const)("draws the %s figures under Claude Code's capabilities", (mode) => {
  usageUnder(CLAUDE_CAPABILITIES, mode);
  expect(screen.getByText('Where the tokens go')).toBeTruthy();
  expect(screen.queryByText(/not reported/)).toBeNull();
});

it('names spend, not tokens, as missing for a harness with tokens but no spend', () => {
  usageUnder({ ...CLAUDE_CAPABILITIES, cost: false }, 'team');
  expect(screen.getByText('Spend: not reported by this harness')).toBeTruthy();
  expect(screen.queryByText('Token usage: not reported by this harness')).toBeNull();
  expect(screen.queryByTestId('usage')).toBeNull();
});

it('names tokens as missing for a harness with spend but no tokens', () => {
  usageUnder({ ...CLAUDE_CAPABILITIES, tokenUsage: false }, 'solo');
  expect(screen.getByText('Token usage: not reported by this harness')).toBeTruthy();
  expect(screen.queryByText('Spend: not reported by this harness')).toBeNull();
  expect(screen.queryByTestId('usage-solo')).toBeNull();
});
