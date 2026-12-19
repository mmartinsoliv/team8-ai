import type { PastSession, SessionRow } from '../../shared/domain';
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
