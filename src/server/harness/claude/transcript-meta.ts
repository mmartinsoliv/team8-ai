import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DecidedMode } from '../../../shared/domain';

/**
 * A session's own title and branch, read from its transcript: the last
 * `custom-title` is the latest /rename, the last `ai-title` Claude Code's own
 * title for it, the last `gitBranch` where the session was when it last wrote.
 * The live-process sidecar carries a name only while the process runs, so an
 * ended session was a bare `session-…` without this, and every row showed the
 * folder's CURRENT branch rather than its own.
 *
 * Searched from the end with a native byte search rather than parsed line by
 * line, and remembered with the byte offset reached: an ended transcript is read
 * once, a live one only for what it appended since. A quoted mention of these
 * records inside a message is stored escaped, so the markers only match real
 * records; a stray unescaped one on some other record is skipped by type.
 */
interface TranscriptFacts {
  customTitle?: string;
  aiTitle?: string;
  branch?: string;
  entrypoint?: string;
  mode?: DecidedMode;
  cwd?: string;
  lastCwd?: string;
  /** What {@link firstAsk} found. */
  prompt?: string;
  command?: string;
  spoke?: boolean;
  /** Read from its first byte, so a prompt found in an append is the first one. */
  fromTop?: boolean;
}
const transcriptFacts = new Map<string, { offset: number; facts: TranscriptFacts }>();

function lastRecordField(buf: Buffer, type: string, key: string): string | undefined {
  const marker = `"type":"${type}"`;
  for (let at = buf.lastIndexOf(marker); at >= 0; at = at > 0 ? buf.lastIndexOf(marker, at - 1) : -1) {
    const start = buf.lastIndexOf(0x0a, at) + 1;
    const end = buf.indexOf(0x0a, at);
    try {
      const record = JSON.parse(buf.subarray(start, end < 0 ? buf.length : end).toString('utf8')) as Record<string, unknown>;
      const value = record[key];
      if (record.type === type && typeof value === 'string' && value !== '') return value;
    } catch {
      // Not a whole record; keep looking further back.
    }
  }
  return undefined;
}

function firstEntrypoint(buf: Buffer): string | undefined {
  const marker = '"entrypoint":"';
  const at = buf.indexOf(marker);
  if (at < 0) return undefined;
  const from = at + marker.length;
  const end = buf.indexOf(0x22, from);
  return end > from ? buf.subarray(from, end).toString('utf8') : undefined;
}

// `undefined` means this chunk had no `gitBranch` marker at all — the caller
// keeps whatever branch an earlier chunk already found. `null` means it did,
// and the tree was in a detached HEAD when it wrote — same as `branchOf`'s own
// read of .git/HEAD, not a name worth showing, but a real answer that must
// replace a stale branch from before the session went detached.
function lastBranch(buf: Buffer): string | null | undefined {
  const marker = '"gitBranch":"';
  const at = buf.lastIndexOf(marker);
  if (at < 0) return undefined;
  const from = at + marker.length;
  const end = buf.indexOf(0x22, from);
  const branch = end > from ? buf.subarray(from, end).toString('utf8') : undefined;
  return branch === 'HEAD' ? null : branch;
}

/**
 * The cwds this transcript records, walking backwards: `last` is the newest
 * record's — where the session last worked, which is the folder its row lists
 * under — and `filedUnder` the newest whose slug is the project dir's own name.
 *
 * Every record carries the LIVE cwd, which moves when the session `cd`s, while
 * the dir is named for where it started — so a record can name another folder
 * entirely (a worktree session opens with dozens naming the parent checkout).
 * Only a cwd that slugs back to `slug` can be the one this dir stands for.
 */
function lastCwds(buf: Buffer, slug: string): { last?: string; filedUnder?: string } {
  const marker = '"cwd":"';
  let last: string | undefined;
  for (let at = buf.lastIndexOf(marker); at >= 0; at = at > 0 ? buf.lastIndexOf(marker, at - 1) : -1) {
    const from = at + marker.length;
    const end = buf.indexOf(0x22, from);
    if (end <= from) continue;
    const cwd = buf.subarray(from, end).toString('utf8');
    last ??= cwd;
    if (cwd.replace(/[^a-zA-Z0-9]/g, '-') === slug) return { last, filedUnder: cwd };
  }
  return { last };
}

/**
 * The mode `team8-ai:tasks` decided, read off the lead's own write of the run
 * log: the `mode: <x> — <reason>` line of `docs/team8-ai/runs/<batch>.md`. Only a
 * tool_use record counts — the skill text arrives as a user record and quotes
 * the same line as an example — and the template's `mode: subagents | teammates …`
 * has no dash after the first word, so an unfilled log decides nothing.
 */
const DECIDED_MODE = /mode: (subagents|teammates|workflow) —/g;

function lastDecidedMode(buf: Buffer): DecidedMode | undefined {
  const marker = 'docs/team8-ai/runs/';
  let at = buf.lastIndexOf(marker);
  while (at >= 0) {
    const start = buf.lastIndexOf(0x0a, at) + 1;
    const end = buf.indexOf(0x0a, at);
    const line = buf.subarray(start, end < 0 ? buf.length : end).toString('utf8');
    if (line.includes('"tool_use"')) {
      let found: DecidedMode | undefined;
      for (const m of line.matchAll(DECIDED_MODE)) found = m[1] as DecidedMode;
      if (found) return found;
    }
    at = start > 0 ? buf.lastIndexOf(marker, start - 1) : -1;
  }
  return undefined;
}

const PROMPT_LENGTH = 80;

/**
 * What the operator first asked, for a session nothing ever titled, the way
 * /resume names it. Claude Code's own wrappers (`<command-name>`, caveats) all
 * open with a tag, so those are not prompts; the first command is kept for a
 * session that was only ever commands. `spoke` is the marker alone, so one
 * record too big for the window still counts as somebody having spoken.
 */
function firstAsk(buf: Buffer): { prompt?: string; command?: string; spoke: boolean } {
  const marker = '"type":"user"';
  let command: string | undefined;
  let spoke = false;
  for (const line of buf.toString('utf8').split('\n')) {
    if (!line.includes(marker)) continue;
    spoke = true;
    let record: { type?: unknown; isMeta?: unknown; toolUseResult?: unknown; message?: { content?: unknown } };
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.type !== 'user' || record.isMeta || record.toolUseResult !== undefined) continue;
    const content = record.message?.content;
    const text = Array.isArray(content)
      ? (content as { type?: unknown; text?: unknown }[]).find((b) => b?.type === 'text')?.text
      : content;
    if (typeof text !== 'string' || text.trim() === '') continue;
    if (!text.trimStart().startsWith('<')) {
      const flat = text.replace(/\s+/g, ' ').trim();
      return { prompt: flat.length > PROMPT_LENGTH ? `${flat.slice(0, PROMPT_LENGTH - 1)}…` : flat, command, spoke };
    }
    command ??= /<command-name>([^<]+)</.exec(text)?.[1].trim();
  }
  return { command, spoke };
}

/** First read of a transcript: this much from the end, plus HEAD_WINDOW from the start. */
export const TAIL_WINDOW = 256 * 1024;
/** `entrypoint` sits on the first record, so the head is read once, separately. */
export const HEAD_WINDOW = 64 * 1024;

export async function transcriptMeta(
  file: string,
): Promise<{
  title?: string;
  branch?: string;
  entrypoint?: string;
  mode?: DecidedMode;
  cwd?: string;
  lastCwd?: string;
  prompt?: string;
  command?: string;
  spoke?: boolean;
}> {
  let size: number;
  try {
    size = (await fs.stat(file)).size;
  } catch {
    return {};
  }
  const known = transcriptFacts.get(file);
  const first = !known || known.offset > size;
  // A first read of a big file starts TAIL_WINDOW from the end, at the next
  // record boundary; a title or branch written earlier and never rewritten is
  // not seen, and the row falls back to the sidecar name or the session id.
  let offset = first ? Math.max(0, size - TAIL_WINDOW) : known.offset;
  const facts: TranscriptFacts = first ? {} : { ...known.facts };
  // Once a prompt is found nothing later can change it, so a live session's
  // appends are never searched again.
  const learnAsk = (buf: Buffer) => {
    if (facts.prompt) return;
    const ask = firstAsk(buf);
    facts.prompt = ask.prompt;
    facts.command ??= ask.command;
    facts.spoke = facts.spoke || ask.spoke;
  };
  if (size > offset) {
    const handle = await fs.open(file, 'r');
    try {
      if (first && offset > 0) {
        // Written on the first record, so only a read from the top can see it.
        const head = Buffer.alloc(Math.min(HEAD_WINDOW, size));
        await handle.read(head, 0, head.length, 0);
        facts.entrypoint = firstEntrypoint(head);
        learnAsk(head);
        // The tail of a session that moved never names the folder it is filed
        // under; its first records do. A newer match below still wins.
        facts.cwd = lastCwds(head, path.basename(path.dirname(file))).filedUnder;
      }
      let read = Buffer.alloc(size - offset);
      await handle.read(read, 0, read.length, offset);
      if (first && offset > 0) {
        // Skip the partial record the window landed inside.
        const cut = read.indexOf(0x0a) + 1;
        offset += cut;
        read = read.subarray(cut);
      }
      // Whole lines only: a record being written right now is read next time.
      const whole = read.subarray(0, read.lastIndexOf(0x0a) + 1);
      if (first) facts.fromTop = offset === 0;
      // Past a gap nobody read, the next prompt is a later one, not the first.
      if (facts.fromTop) learnAsk(whole);
      // The only user record can sit past the head of a big file.
      facts.spoke = facts.spoke || whole.includes('"type":"user"');
      facts.customTitle = lastRecordField(whole, 'custom-title', 'customTitle') ?? facts.customTitle;
      facts.aiTitle = lastRecordField(whole, 'ai-title', 'aiTitle') ?? facts.aiTitle;
      const foundBranch = lastBranch(whole);
      facts.branch = foundBranch === null ? undefined : (foundBranch ?? facts.branch);
      facts.mode = lastDecidedMode(whole) ?? facts.mode;
      // `file` is `<projectsRoot>/<slug>/<id>.jsonl` at every call site, so the
      // parent's name is the slug the cwd has to match.
      const cwds = lastCwds(whole, path.basename(path.dirname(file)));
      facts.cwd = cwds.filedUnder ?? facts.cwd;
      facts.lastCwd = cwds.last ?? facts.lastCwd;
      if (first && offset === 0) facts.entrypoint = firstEntrypoint(whole);
      transcriptFacts.set(file, { offset: offset + whole.length, facts });
    } finally {
      await handle.close();
    }
  }
  return {
    title: facts.customTitle ?? facts.aiTitle,
    branch: facts.branch,
    entrypoint: facts.entrypoint,
    mode: facts.mode,
    cwd: facts.cwd,
    lastCwd: facts.lastCwd,
    prompt: facts.prompt,
    command: facts.command,
    spoke: facts.spoke,
  };
}
