import type { PastSession, Repo, SessionRow } from '../../shared/domain';
import { byRow, folderBase } from '../chrome/TeamSelect';

/** Waiting on the operator first, then the picker's own order. */
export function liveOrder(a: SessionRow, b: SessionRow): number {
  return Number(b.needsYou ?? false) - Number(a.needsYou ?? false) || byRow(a, b);
}

export function matches(row: { title: string; folder: string; branch?: string }, query: string): boolean {
  const q = query.trim().toLowerCase();
  return [row.title, row.folder, row.branch ?? ''].some((field) => field.toLowerCase().includes(q));
}

export function foldersAcross(live: readonly SessionRow[], past: readonly PastSession[]): string[] {
  return [...new Set([...live, ...past].map((r) => r.folder))].sort(
    (a, b) => folderBase(a).localeCompare(folderBase(b)) || a.localeCompare(b),
  );
}

/** Every repository in the sessions, once, worktrees of one repository together; by name, then key. */
export function reposAcross(live: readonly SessionRow[], past: readonly PastSession[]): Repo[] {
  const byKey = new Map<string, Repo>();
  for (const r of [...live, ...past]) if (r.repo && !byKey.has(r.repo.key)) byKey.set(r.repo.key, r.repo);
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** No repository chosen matches every row; a session outside git matches none that was chosen. */
export const matchesRepo = (row: { repo?: Repo }, key: string): boolean => key === '' || row.repo?.key === key;

/** `claude --resume` finds a session only from the folder it started in. */
export function resumeCommand(row: PastSession): string {
  return `cd '${row.resumeFrom.replaceAll("'", `'\\''`)}' && claude --resume ${row.id}`;
}

export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
