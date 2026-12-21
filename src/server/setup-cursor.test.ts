import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CURSOR_HOOK_EVENTS, cursorHookCommand, mergeCursorHooks, removeCursorHooks, runCursorSetup } from './setup-cursor';

const RESTART = '/opt/team8-ai/plugin/bin/console-restart.sh';
const OTHER = { command: '/usr/local/bin/aicodemetricsd hook cursor --hook-input stdin', timeout: 10 };
const THEIRS = {
  version: 1,
  hooks: {
    afterFileEdit: [OTHER],
    preToolUse: [{ ...OTHER, matcher: 'Write|TabWrite' }],
    sessionStart: [OTHER],
  },
  extra: { keep: true },
};

let dir: string;
let hooksPath: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'cursor-setup-'));
  hooksPath = path.join(dir, 'hooks.json');
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const read = async () => JSON.parse(await readFile(hooksPath, 'utf8'));
const opts = (over: Partial<Parameters<typeof runCursorSetup>[0]> = {}) => ({
  hooksPath, port: 4823, confirm: true, uninstall: false, restartScript: RESTART, hasCli: async () => true, ...over,
});

describe('the hook command', () => {
  it('posts to the Cursor route, always exits 0 and always answers {}', () => {
    const cmd = cursorHookCommand(4823, RESTART);
    expect(cmd).toContain("'127.0.0.1:4823/hook?harness=cursor'");
    expect(cmd).toContain('-m 2');
    expect(cmd).toContain(`'${RESTART}'`);
    expect(cmd.endsWith("printf '{}'")).toBe(true);
  });

  it('holds no "://", which makes Cursor drop the whole hooks file it sits in', () => {
    expect(cursorHookCommand(4823, RESTART)).not.toContain('://');
  });

  it('observes only, and never sits in a permission path', () => {
    expect([...CURSOR_HOOK_EVENTS]).toEqual([
      'sessionStart', 'sessionEnd', 'beforeSubmitPrompt', 'preToolUse', 'postToolUse', 'postToolUseFailure', 'afterAgentResponse', 'stop',
    ]);
  });
});

describe('merging', () => {
  it('adds one entry per event beside the user’s own, which stay as they were', () => {
    const next = mergeCursorHooks(structuredClone(THEIRS), 4823, RESTART) as typeof THEIRS & { hooks: Record<string, { command: string }[]> };
    expect(next.extra).toEqual({ keep: true });
    expect(next.version).toBe(1);
    expect(next.hooks.afterFileEdit).toEqual([OTHER]);
    expect(next.hooks.preToolUse[0]).toEqual({ ...OTHER, matcher: 'Write|TabWrite' });
    for (const event of CURSOR_HOOK_EVENTS) {
      expect(next.hooks[event].filter((h) => h.command.includes('?harness=cursor'))).toHaveLength(1);
    }
  });

  it('replaces its own entries on a rerun instead of adding more', () => {
    const once = mergeCursorHooks(structuredClone(THEIRS), 4823, RESTART);
    const twice = mergeCursorHooks(structuredClone(once), 4900, RESTART) as { hooks: Record<string, { command: string }[]> };
    expect(twice.hooks.sessionStart.filter((h) => h.command.includes('?harness=cursor'))).toHaveLength(1);
    expect(twice.hooks.sessionStart.some((h) => h.command.includes(':4900/'))).toBe(true);
  });

  it('removes only its own entries, and events it alone used', () => {
    const merged = mergeCursorHooks(structuredClone(THEIRS), 4823, RESTART);
    expect(removeCursorHooks(merged)).toEqual(THEIRS);
  });

  it('starts a file that does not exist yet', () => {
    const next = mergeCursorHooks({}, 4823, RESTART) as { version: number; hooks: Record<string, unknown[]> };
    expect(next.version).toBe(1);
    expect(Object.keys(next.hooks).sort()).toEqual([...CURSOR_HOOK_EVENTS].sort());
  });
});

describe('runCursorSetup', () => {
  it('shows what it would write, and writes nothing without --yes', async () => {
    await writeFile(hooksPath, JSON.stringify(THEIRS, null, 2));
    const out = await runCursorSetup(opts({ confirm: false }));
    expect(out).toContain(hooksPath);
    expect(out).toContain('?harness=cursor');
    expect(out).toContain('nothing was written');
    expect(await read()).toEqual(THEIRS);
  });

  it('backs the file up, then writes', async () => {
    await writeFile(hooksPath, JSON.stringify(THEIRS, null, 2));
    await runCursorSetup(opts());
    expect(JSON.parse(await readFile(path.join(dir, 'team8-ai.backup.json'), 'utf8'))).toEqual(THEIRS);
    expect((await read()).hooks.stop).toHaveLength(1);
    await runCursorSetup(opts({ uninstall: true }));
    expect(await read()).toEqual(THEIRS);
  });

  it('writes nothing where Cursor’s CLI is not installed', async () => {
    const out = await runCursorSetup(opts({ hasCli: async () => false }));
    expect(out).toContain('cursor-agent');
    await expect(readFile(hooksPath, 'utf8')).rejects.toThrow();
  });
});
