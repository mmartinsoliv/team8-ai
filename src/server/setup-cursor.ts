import { promises as fs } from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './atomic-write';

/** Observation only: no before*Execution or beforeReadFile, so team8-ai never sits in Cursor's permission path. */
export const CURSOR_HOOK_EVENTS = [
  'sessionStart', 'sessionEnd', 'beforeSubmitPrompt', 'preToolUse', 'postToolUse', 'postToolUseFailure', 'afterAgentResponse', 'stop',
] as const;

const MARK = '?harness=cursor';
export const CURSOR_BACKUP_FILE = 'team8-ai.backup.json';

type Entry = Record<string, unknown> & { command?: unknown };
const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const ours = (e: unknown) => typeof (e as Entry)?.command === 'string' && ((e as Entry).command as string).includes(MARK);

/**
 * POSTs the payload and always answers `{}` with exit 0: a console that is down
 * costs a refused connection, and a failed POST brings it back. The URL has no
 * scheme (curl defaults to http): Cursor 2026.12 ignores every hook in a
 * hooks.json where any command holds "://".
 */
export function cursorHookCommand(port: number, restartScript: string): string {
  return `curl -sS -m 2 -X POST -H 'content-type: application/json' --data-binary @- '127.0.0.1:${port}/hook${MARK}' >/dev/null 2>&1 || OCTO_PORT=${port} ${quote(restartScript)} >/dev/null 2>&1; printf '{}'`;
}

export function mergeCursorHooks(file: Record<string, unknown>, port: number, restartScript: string): Record<string, unknown> {
  const hooks = { ...((file.hooks ?? {}) as Record<string, unknown[]>) };
  for (const event of CURSOR_HOOK_EVENTS) {
    const theirs = (Array.isArray(hooks[event]) ? hooks[event] : []).filter((e) => !ours(e));
    hooks[event] = [...theirs, { command: cursorHookCommand(port, restartScript), timeout: 5 }];
  }
  return { ...file, version: file.version ?? 1, hooks };
}

export function removeCursorHooks(file: Record<string, unknown>): Record<string, unknown> {
  const hooks: Record<string, unknown[]> = {};
  for (const [event, entries] of Object.entries((file.hooks ?? {}) as Record<string, unknown[]>)) {
    const left = Array.isArray(entries) ? entries.filter((e) => !ours(e)) : entries;
    if (!Array.isArray(left) || left.length > 0) hooks[event] = left;
  }
  return { ...file, hooks };
}

export async function runCursorSetup(opts: {
  hooksPath: string; port: number; confirm: boolean; uninstall: boolean; restartScript: string; hasCli: () => Promise<boolean>;
}): Promise<string> {
  if (!opts.uninstall && !(await opts.hasCli())) {
    return 'cursor-agent is not on your PATH: install Cursor’s CLI first. Nothing was written.';
  }
  let text: string | undefined;
  try {
    text = await fs.readFile(opts.hooksPath, 'utf8');
  } catch {
    text = undefined;
  }
  let current: Record<string, unknown> = {};
  if (text !== undefined) {
    try {
      current = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return `${opts.hooksPath} is not valid JSON; fix it first. Nothing was written.`;
    }
  }
  const next = opts.uninstall ? removeCursorHooks(current) : mergeCursorHooks(current, opts.port, opts.restartScript);
  const lines = opts.uninstall
    ? [`This removes team8-ai's entries (commands holding ${MARK}) from ${opts.hooksPath}; every other entry stays.`, '']
    : [`These entries go into ${opts.hooksPath}, beside the ones already there:`, '',
      JSON.stringify(Object.fromEntries(CURSOR_HOOK_EVENTS.map((e) => [e, [{ command: cursorHookCommand(opts.port, opts.restartScript), timeout: 5 }]])), null, 2), ''];
  if (!opts.confirm) {
    lines.push('nothing was written — re-run with --yes to apply.');
    return lines.join('\n');
  }
  await fs.mkdir(path.dirname(opts.hooksPath), { recursive: true });
  if (text !== undefined) await atomicWrite(path.join(path.dirname(opts.hooksPath), CURSOR_BACKUP_FILE), text);
  await atomicWrite(opts.hooksPath, `${JSON.stringify(next, null, 2)}\n`);
  const backedUp = text !== undefined ? ` A copy of the file as it was is in ${CURSOR_BACKUP_FILE} beside it.` : '';
  lines.push(`${opts.uninstall ? 'removed.' : 'written.'}${backedUp}`);
  return lines.join('\n');
}
