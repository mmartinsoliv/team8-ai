import type { Work } from './domain';

/** One line is all the views have room for; the full text stays in the transcript. */
export const WORK_CAP = 120;
export const NOT_REPORTED = 'not reported yet';

export interface WorkParts {
  /** The in-progress task the agent owns (its active form, else its subject). */
  task?: string;
  /** The description it was dispatched with; for a workflow agent its label and phase. */
  dispatched?: string;
  /** Its latest prompt. */
  prompt?: string;
  /** The tool or command it is running now. */
  tool?: string;
  /** A live workflow agent whose label is not on disk yet. */
  unreported?: boolean;
}

const tidy = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const cap = (s: string): string => (s.length > WORK_CAP ? `${s.slice(0, WORK_CAP - 1)}…` : s);

/** What an agent is working on: the first source that has text. The tool rides beside it. */
export function workOf(parts: WorkParts): Work | undefined {
  const tool = tidy(parts.tool) || undefined;
  const beside = tool ? { tool } : {};
  const task = tidy(parts.task);
  if (task) return { text: cap(task), source: 'task', ...beside };
  const dispatched = tidy(parts.dispatched);
  if (dispatched) return { text: cap(dispatched), source: 'dispatched', ...beside };
  const prompt = tidy(parts.prompt);
  if (prompt) return { text: cap(prompt), source: 'prompt', ...beside };
  if (parts.unreported) return { text: NOT_REPORTED, source: 'unreported', ...beside };
  return undefined;
}
