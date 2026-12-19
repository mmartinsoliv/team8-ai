import type { DecidedMode } from '../../shared/domain';
import type { HarnessId } from '../../shared/harness';
import type { SessionMode } from '../../shared/session-mode';
import { useHarnesses } from '../state/useHarnesses';

/** The canvas's own `KIND` table. `solo` is ours, and borrows its quietest pair. */
const MODE_STYLE: Record<SessionMode, { color: string; edge: string }> = {
  teammates: { color: 'var(--color-accent-300)', edge: 'var(--color-accent-700)' },
  subagents: { color: 'var(--color-neutral-400)', edge: 'var(--color-neutral-700)' },
  workflow: { color: 'var(--warn)', edge: 'var(--warn-edge)' },
  solo: { color: 'var(--color-neutral-400)', edge: 'var(--color-neutral-700)' },
};

export interface SessionBadgeProps {
  harness?: HarnessId;
  mode?: SessionMode;
  /** The trigger's badge is the larger of the canvas's two sizes. */
  size?: 'trigger' | 'row';
}

/** Which harness runs a session and which mode it is in: one label, the same on every screen. */
export function SessionBadge({ harness, mode, size = 'row' }: SessionBadgeProps) {
  const harnesses = useHarnesses();
  const label = harnesses.find((h) => h.id === harness)?.label ?? harness;
  if (!label && !mode) return null;
  const { color, edge } = MODE_STYLE[mode ?? 'solo'];
  return (
    <span
      data-testid="session-badge"
      style={{
        fontSize: size === 'trigger' ? 9.5 : 9,
        border: `1px solid ${edge}`,
        borderRadius: 8,
        padding: size === 'trigger' ? '0 7px' : '0 6px',
        whiteSpace: 'nowrap',
        flex: 'none',
        color: 'var(--color-neutral-500)',
      }}
    >
      {label && <span data-testid="session-harness">{label}</span>}
      {label && mode && ' · '}
      {mode && <span data-testid="session-mode" style={{ color }}>{mode}</span>}
    </span>
  );
}

/** What to say about a plan that is not what the session is doing; nothing when it is. */
export function plannedNote(observed?: SessionMode, planned?: DecidedMode): string | undefined {
  return observed && planned && planned !== observed ? `planned ${planned}` : undefined;
}
