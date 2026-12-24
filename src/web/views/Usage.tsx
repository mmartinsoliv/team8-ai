import type { TeamState, WorkflowRun } from '../../shared/domain';
import { formatTokens } from '../format';
import { useCapabilities } from '../state/useCapabilities';
import type { SpendSample } from './usage-team';
import { UsageSolo } from './UsageSolo';
import { PANEL, PANEL_CAPTION, PANEL_HEAD, PANEL_TITLE, UsageTeam } from './UsageTeam';
import { WorkflowUsage } from './WorkflowUsage';

// The one thing every switcher mounts at the `usage` pill. It only dispatches —
// the team-mode, solo-mode and workflow-mode bodies are owned by separate
// tasks, and this is the seam that lets them be built (and later edited)
// without touching one another.
export type UsageProps =
  | {
      mode: 'team';
      state: TeamState;
      now: number;
      focused: string | null;
      onFocus: (name: string) => void;
      spendSamples: readonly SpendSample[];
    }
  | { mode: 'solo'; state: TeamState; now: number; onOpenCall: (toolUseId: string) => void }
  | { mode: 'workflow'; run: WorkflowRun; now: number };

/**
 * What a harness that reports no tokens or no spend gets instead of the figures:
 * every one of them would read zero, and zero is a claim the harness never made.
 */
function NotReported({ missing }: { missing: 'tokens' | 'spend' }) {
  return (
    <div
      data-testid="usage-not-reported"
      className="tscroll"
      style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px 16px' }}
    >
      <div style={PANEL}>
        <div style={PANEL_HEAD}>
          <span style={PANEL_TITLE}>
            {missing === 'tokens' ? 'Token usage: not reported by this harness' : 'Spend: not reported by this harness'}
          </span>
        </div>
        <span style={PANEL_CAPTION}>Nothing here is zero: the harness does not say.</span>
      </div>
    </div>
  );
}

/** Tokens without spend: what a harness that reports usage but bills on its own plan gets. */
function TokensOnly({ state, note }: { state: TeamState; note?: string }) {
  return (
    <div
      data-testid="usage-tokens-only"
      className="tscroll"
      style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px 16px' }}
    >
      <div style={PANEL}>
        <div style={PANEL_HEAD}>
          <span style={PANEL_TITLE}>{`Tokens · ${formatTokens(state.totalTokens)}`}</span>
        </div>
        {note && <span style={PANEL_CAPTION}>{note}</span>}
        {state.agents.map((a) => {
          const s = a.tokenSplit;
          const n = s ? s.in + s.out + s.cacheWrite : 0;
          return (
            <div key={a.name} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{a.name}</span>
              <span>{formatTokens(n)}</span>
            </div>
          );
        })}
      </div>
      <div style={PANEL}>
        <div style={PANEL_HEAD}>
          <span style={PANEL_TITLE}>Spend: not reported by this harness</span>
        </div>
      </div>
    </div>
  );
}

export function Usage(props: UsageProps) {
  const { tokenUsage, cost, usageNote } = useCapabilities();
  // The figures below carry spend in nearly every cell, so a harness without
  // tokens gets nothing, and one without spend gets its tokens alone.
  if (!tokenUsage) return <NotReported missing="tokens" />;
  if (!cost) return props.mode === 'workflow' ? <NotReported missing="spend" /> : <TokensOnly state={props.state} note={usageNote} />;
  const partial = props.mode !== 'workflow' && props.state.costPartial
    ? <span data-testid="usage-partial" style={{ ...PANEL_CAPTION, padding: '8px 16px 0' }}>Partial: some models have no price, so the spend leaves their tokens out.</span>
    : null;
  if (props.mode === 'team') {
    return (
      <>
        {partial}
        <UsageTeam
          state={props.state}
          now={props.now}
          focused={props.focused}
          onFocus={props.onFocus}
          spendSamples={props.spendSamples}
        />
      </>
    );
  }
  if (props.mode === 'solo') {
    return (
      <>
        {partial}
        <UsageSolo state={props.state} now={props.now} onOpenCall={props.onOpenCall} />
      </>
    );
  }
  return <WorkflowUsage run={props.run} now={props.now} />;
}
