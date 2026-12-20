import type { Repo, Where, WhereSource } from './domain';
import type { TranscriptRecord } from './transcript';

/** What is known about where one agent works, folded off its records. */
export interface WhereFacts {
  /** The newest folder a record said the agent was in. */
  cwd?: string;
  /** Distinct folders of files it edited, latest last. */
  edited: string[];
}

export const EDITED_CAP = 20;

/** What a fold needs to place an agent: how a folder resolves, and the session's own folder. */
export interface WhereDeps {
  repoOf?: (folder: string) => Repo | undefined;
  sessionFolder?: string;
}

export const emptyFacts = (): WhereFacts => ({ edited: [] });

/** The tool calls that change a file. Reading, searching and running never count. */
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

const ABSOLUTE = /^(\/|[A-Za-z]:[\\/])/;

const folderOf = (file: string): string => {
  const at = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return at <= 0 ? file.slice(0, at + 1) || '/' : file.slice(0, at);
};

/** The two facts one record carries. Pure, so the fold can run it on every record. */
export function touchOf(rec: TranscriptRecord): { cwd?: string; edited: string[] } {
  const cwd = typeof rec.cwd === 'string' && rec.cwd !== '' ? rec.cwd : undefined;
  const edited: string[] = [];
  const content = rec.message?.content;
  if (rec.type === 'assistant' && Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as { type?: string; name?: string; input?: unknown };
      if (b.type !== 'tool_use' || !b.name || !EDIT_TOOLS.has(b.name)) continue;
      const input = (b.input && typeof b.input === 'object' ? b.input : {}) as Record<string, unknown>;
      const file = input.file_path ?? input.notebook_path;
      if (typeof file === 'string' && ABSOLUTE.test(file)) edited.push(folderOf(file));
    }
  }
  return { ...(cwd ? { cwd } : {}), edited };
}

/** Folds records into `facts` in order. Mutates, like the subagent fold. */
export function foldFacts(facts: WhereFacts, records: readonly TranscriptRecord[]): void {
  for (const rec of records) {
    const touched = touchOf(rec);
    if (touched.cwd) facts.cwd = touched.cwd;
    for (const folder of touched.edited) {
      const at = facts.edited.indexOf(folder);
      if (at !== -1) facts.edited.splice(at, 1);
      facts.edited.push(folder);
      if (facts.edited.length > EDITED_CAP) facts.edited.shift();
    }
  }
}

/**
 * Where an agent works: the repository of the last file it edited, else its own
 * last reported folder, else the session's folder, marked inherited. `repoOf`
 * answers for a folder and walks up to the nearest repository itself.
 */
export function whereOf(
  facts: WhereFacts | undefined,
  sessionFolder: string,
  repoOf: (folder: string) => Repo | undefined,
): Where | undefined {
  const edited = facts?.edited ?? [];
  let folder: string;
  let source: WhereSource;
  if (edited.length > 0) {
    folder = edited[edited.length - 1];
    source = 'edited';
  } else if (facts?.cwd) {
    folder = facts.cwd;
    source = 'reported';
  } else if (sessionFolder) {
    folder = sessionFolder;
    source = 'inherited';
  } else return undefined;

  const repo = repoOf(folder);
  const seen = new Set<string>(repo ? [repo.key] : []);
  const also: Repo[] = [];
  for (const f of [...edited].reverse()) {
    const other = repoOf(f);
    if (!other || seen.has(other.key)) continue;
    seen.add(other.key);
    also.push(other);
  }
  return { folder, ...(repo ? { repo } : {}), source, also };
}
