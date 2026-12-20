import type { CSSProperties } from 'react';
import type { Repo, Where } from '../../shared/domain';

const CLIP: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const MARK: CSSProperties = { flex: 'none', fontSize: '9.5px', color: 'var(--color-neutral-600)' };

const WRAP: CSSProperties = { whiteSpace: 'normal', overflowWrap: 'anywhere', textOverflow: 'clip', flexWrap: 'wrap' };

const base = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** `name:branch`, or the name alone on a detached HEAD. */
export const repoLabel = (repo: Repo): string => (repo.branch ? `${repo.name}:${repo.branch}` : repo.name);

/**
 * Where an agent works: repository and branch, a mark for a linked worktree and
 * for a folder it only inherited from its session, `+N` when it edited more than
 * one repository (the others on hover) and the full path on hover. Outside git
 * the folder is shown.
 */
export function AgentWhere({ where, wrap }: { where: Where | undefined; wrap?: boolean }) {
  if (!where) return null;
  const { repo, also } = where;
  return (
    <span
      data-testid="agent-where"
      title={[where.folder, ...also.map(repoLabel)].join('\n')}
      style={{ display: 'flex', gap: '6px', alignItems: 'baseline', fontSize: '10.5px', ...CLIP, ...(wrap ? WRAP : undefined) }}
    >
      <span data-testid="agent-where-repo" style={{ ...CLIP, ...(wrap ? WRAP : undefined), color: 'var(--color-neutral-400)' }}>
        {repo ? repoLabel(repo) : base(where.folder)}
      </span>
      {!repo && <span data-testid="agent-where-folder" title="a folder, not a repository" style={MARK}>folder</span>}
      {repo?.worktree && <span data-testid="agent-where-worktree" style={MARK}>worktree</span>}
      {where.source === 'inherited' && <span data-testid="agent-where-inherited" style={MARK}>inherited</span>}
      {also.length > 0 && (
        <span data-testid="agent-where-also" title={also.map(repoLabel).join('\n')} style={MARK}>
          {`+${also.length}`}
        </span>
      )}
    </span>
  );
}
