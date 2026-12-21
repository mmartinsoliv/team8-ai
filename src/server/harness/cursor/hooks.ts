import { sessionKey } from '../../../shared/harness';
import type { HookInput, HookKind, HookTranslator } from '../hooks';
import type { Journal } from './journal';

export const MIN_CURSOR_VERSION = '2026.09.10';

type Bag = Record<string, unknown>;
const bagOf = (v: unknown): Bag => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Bag) : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

const KINDS: Record<string, HookKind> = {
  beforeSubmitPrompt: 'prompt',
  sessionEnd: 'session-end',
  postToolUse: 'tool-done',
  postToolUseFailure: 'tool-done',
};

/**
 * The names the console's log keys an agent's lifecycle on (`Stop` idles it,
 * `SessionEnd` is no work of its own, `PreToolUse`/`PostToolUse` frame its
 * current tool). Under Cursor's own names a lead never went idle: every one of
 * its hooks, its turn's end and its session's end included, read as work.
 */
const NAMES: Record<string, string> = {
  sessionStart: 'SessionStart',
  sessionEnd: 'SessionEnd',
  beforeSubmitPrompt: 'UserPromptSubmit',
  preToolUse: 'PreToolUse',
  postToolUse: 'PostToolUse',
  postToolUseFailure: 'PostToolUseFailure',
  stop: 'Stop',
};

/** Cursor versions are dates, `YYYY.MM.DD-<build>`; one that does not parse is not called old. */
export function isOlderCursor(version: string): boolean {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(version);
  if (!m) return false;
  return `${m[1]}.${m[2]}.${m[3]}` < MIN_CURSOR_VERSION;
}

/**
 * Cursor's hooks, observed and never answered: its permission hooks fire before
 * every matching action, so holding one would stall work that needs no approval
 * and answering allow could bypass the user's own settings.
 */
export function createCursorHooks(
  journal: Journal,
  opts: { now?: () => number; warn?: (message: string) => void } = {},
): HookTranslator {
  const now = opts.now ?? Date.now;
  const warn = opts.warn ?? ((m: string) => console.warn(`warning: ${m}`));
  const warned = new Set<string>();

  return {
    translate(route, payload, leadName): HookInput | undefined {
      const b = bagOf(payload);
      const version = str(b.cursor_version);
      // A Cursor payload always names its version; anything else is not ours.
      if (route !== 'hook' || !version) return undefined;
      const harness = str(b.harness);
      if (harness !== undefined && harness !== 'cursor') return undefined;
      const id = str(b.conversation_id) ?? str(b.session_id);
      if (!id) return undefined;
      if (isOlderCursor(version) && !warned.has(version)) {
        warned.add(version);
        warn(`Cursor CLI ${version} is older than ${MIN_CURSOR_VERSION}, the oldest tested; its sessions may read wrong`);
      }
      journal.record(b, now());
      const parent = journal.parentOf(id);
      const name = str(b.hook_event_name) ?? '';
      // Any other hook reads as work: one that answers a turn already stopped must not reopen it.
      const after = name === 'afterAgentResponse' && journal.get(id)?.turnEnded !== undefined;
      return {
        route: 'hook',
        kind: KINDS[name] ?? 'other',
        name: after ? 'Stop' : (NAMES[name] ?? name),
        agent: parent ? id : leadName,
        scoped: parent !== undefined,
        session: sessionKey('cursor', parent ?? id),
        tool: str(b.tool_name),
        input: b.tool_input,
        text: str(b.prompt),
        transcript: str(b.transcript_path),
      };
    },
    answer: () => ({}),
  };
}
