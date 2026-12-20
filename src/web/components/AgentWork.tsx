import type { CSSProperties } from 'react';
import type { Work, WorkSource } from '../../shared/domain';

const NOTE: Record<WorkSource, string> = {
  task: 'the task it owns',
  dispatched: 'what it was dispatched with',
  prompt: 'its latest prompt',
  unreported: 'its label has not reached disk yet',
};

const CLIP: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

/** What an agent is working on. The tool it is running rides beside the text and never replaces it. */
export function AgentWork({ work, lines, unless = [] }: { work: Work | undefined; lines?: number; unless?: (string | undefined)[] }) {
  if (!work) return null;
  const repeated = unless.some((shown) => shown !== undefined && shown.trim() === work.text.trim());
  if (repeated && !work.tool) return null;
  const clamp: CSSProperties | undefined = lines
    ? { whiteSpace: 'normal', display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere' }
    : undefined;
  return (
    <span
      data-testid="agent-work"
      data-source={work.source}
      title={lines ? `${work.text}\n${NOTE[work.source]}` : NOTE[work.source]}
      style={{ display: 'flex', gap: '6px', alignItems: 'baseline', fontSize: '10.5px', ...CLIP }}
    >
      {!repeated && <span
        data-testid="agent-work-text"
        style={{ ...CLIP, ...clamp, color: work.source === 'unreported' ? 'var(--color-neutral-600)' : 'var(--color-neutral-300)', fontStyle: work.source === 'unreported' ? 'italic' : undefined }}
      >
        {work.text}
      </span>}
      {work.tool && (
        <span data-testid="agent-work-tool" style={{ ...CLIP, flex: 'none', maxWidth: '45%', color: 'var(--color-neutral-600)' }}>
          {work.tool}
        </span>
      )}
    </span>
  );
}
