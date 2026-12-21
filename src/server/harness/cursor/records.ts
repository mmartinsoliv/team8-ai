import type { TranscriptRecord } from '../../../shared/transcript';

export type CursorBlock = { type: 'text'; text: string } | { type: 'tool_use'; name: string; input: unknown };
export type CursorLine =
  | { kind: 'message'; role: 'user' | 'assistant'; blocks: CursorBlock[] }
  | { kind: 'turn-ended' };
export interface TaskCall { id: string; description?: string; subagentType?: string }

type Bag = Record<string, unknown>;
const bagOf = (v: unknown): Bag => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Bag) : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** One line of a Cursor session file, or undefined for anything it does not know or cannot finish reading. */
export function parseCursorLine(raw: string): CursorLine | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const b = bagOf(value);
  if (b.type === 'turn_ended') return { kind: 'turn-ended' };
  if (b.role !== 'user' && b.role !== 'assistant') return undefined;
  const content = bagOf(b.message).content;
  if (!Array.isArray(content)) return undefined;
  const blocks: CursorBlock[] = [];
  for (const raw of content) {
    const c = bagOf(raw);
    if (c.type === 'text' && typeof c.text === 'string') blocks.push({ type: 'text', text: c.text });
    else if (c.type === 'tool_use' && typeof c.name === 'string') blocks.push({ type: 'tool_use', name: c.name, input: c.input });
  }
  return blocks.length > 0 ? { kind: 'message', role: b.role, blocks } : undefined;
}

export const recordId = (session: string, line: number, block: number): string => `cursor:${session}:${line}:${block}`;

/** Cursor wraps some tools in CallDynamicTool; the console draws the tool it calls. */
export function toolNameOf(block: { name: string; input: unknown }): string {
  return block.name === 'CallDynamicTool' ? (str(bagOf(block.input).toolName) ?? block.name) : block.name;
}

export function toolInputOf(block: { name: string; input: unknown }): unknown {
  return block.name === 'CallDynamicTool' ? bagOf(block.input).arguments : block.input;
}

/**
 * What joins a call in the file to the hook that reported its result. The hook
 * and the file spell inputs differently (file_path against path), so only the
 * argument that names the call counts.
 */
export function toolKey(name: string, input: unknown): string {
  const i = bagOf(input);
  const main =
    name === 'Shell' ? str(i.command)
      : name === 'Grep' ? str(i.pattern)
        : name === 'Glob' ? (str(i.glob_pattern) ?? str(i.pattern))
          : name === 'Task' ? str(i.description)
            : (str(i.path) ?? str(i.file_path) ?? str(i.target_file));
  return main === undefined ? name : `${name}\u0000${main}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAMP = /<timestamp>[A-Za-z]+, ([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}) (AM|PM) \(UTC(?:([+-])(\d{1,2})(?::(\d{2}))?)?\)<\/timestamp>/;

/** The time a prompt was sent, from the tag Cursor puts in front of it: minute precision. */
export function promptTimeOf(text: string): string | undefined {
  const m = STAMP.exec(text);
  if (!m) return undefined;
  const month = MONTHS.indexOf(m[1]);
  if (month < 0) return undefined;
  let hour = Number(m[4]) % 12;
  if (m[6] === 'PM') hour += 12;
  const offsetMin = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9] ?? 0)) : 0;
  const ms = Date.UTC(Number(m[3]), month, Number(m[2]), hour, Number(m[5])) - offsetMin * 60_000;
  return new Date(ms).toISOString();
}

/** The words of a prompt, without the tags Cursor adds around them. */
function promptTextOf(text: string): string {
  const query = /<user_query>\n?([\s\S]*?)\n?<\/user_query>/.exec(text);
  return (query ? query[1] : text.replace(/<timestamp>[\s\S]*?<\/timestamp>\n?/, '')).trim();
}

/** One line as the store's transcript record. `at` is when the reader first saw it. */
export function toRecord(session: string, line: number, parsed: CursorLine, at: string): TranscriptRecord | undefined {
  if (parsed.kind !== 'message') return undefined;
  const uuid = recordId(session, line, 0);
  if (parsed.role === 'user') {
    const text = parsed.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    return { type: 'user', uuid, timestamp: promptTimeOf(text) ?? at, message: { role: 'user', content: promptTextOf(text) } };
  }
  const content = parsed.blocks.map((b, i) =>
    b.type === 'text'
      ? { type: 'text', text: b.text }
      : { type: 'tool_use', id: recordId(session, line, i), name: toolNameOf(b), input: toolInputOf(b) },
  );
  return { type: 'assistant', uuid, timestamp: at, message: { role: 'assistant', content } };
}

export function titleOf(lines: CursorLine[]): string | undefined {
  for (const l of lines) {
    if (l.kind !== 'message' || l.role !== 'user') continue;
    const text = l.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    const title = promptTextOf(text).split('\n')[0].slice(0, 120);
    if (title) return title;
  }
  return undefined;
}

/** The folder of the first absolute path a tool was given: the slug of the session's folder cannot be reversed. */
export function folderOf(lines: CursorLine[]): string | undefined {
  for (const l of lines) {
    if (l.kind !== 'message') continue;
    for (const b of l.blocks) {
      if (b.type !== 'tool_use') continue;
      const i = bagOf(toolInputOf(b));
      const p = str(i.path) ?? str(i.file_path) ?? str(i.target_directory);
      if (p?.startsWith('/')) return /\.[A-Za-z0-9]+$/.test(p) ? p.slice(0, p.lastIndexOf('/')) || '/' : p;
    }
  }
  return undefined;
}

export function taskCallsOf(session: string, line: number, parsed: CursorLine | undefined): TaskCall[] {
  if (!parsed || parsed.kind !== 'message' || parsed.role !== 'assistant') return [];
  return parsed.blocks.flatMap((b, i) => {
    if (b.type !== 'tool_use' || toolNameOf(b) !== 'Task') return [];
    const input = bagOf(toolInputOf(b));
    return [{ id: recordId(session, line, i), description: str(input.description), subagentType: str(input.subagent_type) }];
  });
}
