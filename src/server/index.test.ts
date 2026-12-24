import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { parseArgs, fencedSink, harnessesFor, consoleStartArgs, main, DEFAULT_PORT } from './index';
import type { EventKind, StoredEvent, Store } from './store';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cli-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('parseArgs', () => {
  it('binds DEFAULT_PORT to 4823, matching the vite proxy and lifecycle probe', () => {
    expect(DEFAULT_PORT).toBe(4823);
  });

  it('defaults to running the console on 4823', () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '');
    const cli = parseArgs([]);
    expect(cli.command).toBe('run');
    expect(cli.port).toBe(DEFAULT_PORT);
    expect(DEFAULT_PORT).toBe(4823);
    expect(cli.readOnly).toBe(false);
    expect(cli.confirm).toBe(false);
    expect(cli.claudeHome.endsWith(path.join('.claude'))).toBe(true);
  });

  it('reads the setup command with an explicit port and confirmation', () => {
    const cli = parseArgs(['setup', '--port', '4400', '--yes']);
    expect(cli.command).toBe('setup');
    expect(cli.port).toBe(4400);
    expect(cli.confirm).toBe(true);
  });

  it('reads uninstall and --read-only', () => {
    expect(parseArgs(['uninstall']).command).toBe('uninstall');
    expect(parseArgs(['--read-only']).readOnly).toBe(true);
    expect(parseArgs(['--read-only']).command).toBe('run');
  });

  it('follows CLAUDE_CONFIG_DIR, which the launcher already resolves the team through', () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/tmp/elsewhere-claude');
    expect(parseArgs([]).claudeHome).toBe('/tmp/elsewhere-claude');
    // An explicit flag still wins.
    expect(parseArgs(['--claude-home', '/tmp/flag']).claudeHome).toBe('/tmp/flag');
  });

  it('accepts --port=NNNN and an overridden claude home', () => {
    const cli = parseArgs(['--port=4500', '--claude-home', '/tmp/fake-claude']);
    expect(cli.port).toBe(4500);
    expect(cli.claudeHome).toBe('/tmp/fake-claude');
    expect(cli.settingsPath).toBe('/tmp/fake-claude/settings.json');
    expect(cli.dbPath).toBe('/tmp/fake-claude/team8-ai/events.db');
  });

  it('reads --team, so the launcher can tell the server which team it announced', () => {
    expect(parseArgs([]).team).toBeUndefined();
    expect(parseArgs(['--team', 'session-98b0b4a7']).team).toBe('session-98b0b4a7');
    expect(parseArgs(['--team=session-98b0b4a7']).team).toBe('session-98b0b4a7');
  });

  it('reads measure with its session id, --json and --since', () => {
    const cli = parseArgs(['measure', 'sid1', '--json', '--since', '2026-09-30T08:00:00Z']);
    expect([cli.command, cli.session, cli.json, cli.since]).toEqual(['measure', 'sid1', true, '2026-09-30T08:00:00Z']);
    expect(parseArgs([]).json).toBe(false);
  });

  it('reads where Cursor keeps its sessions, ~/.cursor unless told', () => {
    expect(parseArgs([]).cursorHome).toBe(path.join(os.homedir(), '.cursor'));
    expect(parseArgs(['--cursor-home', '/tmp/c']).cursorHome).toBe('/tmp/c');
    expect(parseArgs(['--cursor-home=/tmp/d']).cursorHome).toBe('/tmp/d');
  });

  it('reads which harness setup is for, Claude Code unless told, and the console command', () => {
    expect(parseArgs(['setup']).harness).toBe('claude');
    expect(parseArgs(['setup', '--harness', 'cursor']).harness).toBe('cursor');
    expect(parseArgs(['uninstall', '--harness=cursor']).harness).toBe('cursor');
    expect(parseArgs(['console']).command).toBe('console');
  });

  it('refuses a harness it does not know instead of setting up Claude Code', async () => {
    expect(parseArgs(['setup', '--harness', 'codex']).invalid).toContain('codex');
    expect(parseArgs(['setup', '--harness=cursr']).invalid).toContain('cursr');
    expect(parseArgs(['setup', '--harness', 'claude']).invalid).toBeUndefined();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const settings = path.join(dir, 'settings.json');
    expect(await main(['setup', '--harness', 'codex', '--claude-home', dir, '--yes'])).toBe(1);
    expect(err.mock.calls.join(' ')).toContain('codex');
    expect(log).not.toHaveBeenCalled();
    expect(existsSync(settings)).toBe(false);
    err.mockRestore();
    log.mockRestore();
  });

  it('starts the console it opens on the same homes it was given', () => {
    const cli = parseArgs(['console', '--port', '4900', '--claude-home', '/c', '--cursor-home', '/u']);
    expect(consoleStartArgs(cli, '/srv/index.js')).toEqual(['/srv/index.js', '--port', '4900', '--claude-home', '/c', '--cursor-home', '/u']);
  });
});

describe('fencedSink', () => {
  function recorder(): { live: Store; kinds: string[]; teams: string[] } {
    const kinds: string[] = [];
    const teams: string[] = [];
    const live: Store = {
      append(kind: EventKind, payload: unknown, agent?: string): StoredEvent {
        kinds.push(kind);
        return { seq: kinds.length, ts: 0, kind, agent, payload };
      },
      replay: () => [],
      setTeam: (name: string) => void teams.push(name),
      close: () => {},
    };
    return { live, kinds, teams };
  }

  it('drops what a retired ingest writes after the switch has moved past it', () => {
    const { live, kinds, teams } = recorder();
    let generation = 0;
    const boot = fencedSink(live, 0, () => generation);
    boot.append('roster', {});
    expect(kinds).toEqual(['roster']);

    // The switch revokes the licence BEFORE ingest.close(), so a sweep already
    // awaiting a file and a debounce that has already fired are both inert.
    generation = 1;
    const next = fencedSink(live, 1, () => generation);

    boot.append('roster', {});
    boot.append('mail', {});
    expect(kinds).toEqual(['roster']);

    next.append('task', {});
    expect(kinds).toEqual(['roster', 'task']);
  });

  it("refuses a retired ingest's setTeam, which would yank the console back unannounced", () => {
    const { live, teams } = recorder();
    let generation = 0;
    const boot = fencedSink(live, 0, () => generation);
    generation = 1;
    const next = fencedSink(live, 1, () => generation);

    // main() wires onTeam to store.setTeam, so this is the dangerous one: the
    // operator is on team B and the store silently goes back to team A.
    boot.setTeam('session-98b0b4a7');
    expect(teams).toEqual([]);

    next.setTeam('session-b5129c7b');
    expect(teams).toEqual(['session-b5129c7b']);
  });
});

describe('--session', () => {
  it('carries the session a console was pointed at', () => {
    expect(parseArgs(['--session', 'abc-123']).session).toBe('abc-123');
    expect(parseArgs(['--session=abc-123']).session).toBe('abc-123');
  });

  it('is absent when nothing named one', () => {
    expect(parseArgs([]).session).toBeUndefined();
  });
});

describe('harnessesFor', () => {
  const cli = parseArgs(['--claude-home', '/c', '--cursor-home', '/u']);
  const ids = (exists: (d: string) => boolean) => harnessesFor(cli, exists).map((h) => h.info.id);

  it('registers each harness whose home exists, Claude Code first', () => {
    expect(ids(() => true)).toEqual(['claude', 'cursor']);
    expect(ids((d) => d === '/u')).toEqual(['cursor']);
    expect(ids((d) => d === '/c/projects')).toEqual(['claude']);
    expect(ids((d) => d === '/c/settings.json' || d === '/u')).toEqual(['claude', 'cursor']);
  });

  it('does not take a ~/.claude the console made for itself for Claude Code', async () => {
    const claudeHome = path.join(dir, 'claude');
    const cursorHome = path.join(dir, 'cursor');
    await fs.mkdir(path.join(claudeHome, 'team8-ai', 'runs'), { recursive: true });
    await fs.mkdir(cursorHome);
    const only = parseArgs(['--claude-home', claudeHome, '--cursor-home', cursorHome]);
    expect(harnessesFor(only, existsSync).map((h) => h.info.id)).toEqual(['cursor']);
  });

  it('keeps Claude Code when neither exists, so a fresh machine behaves as before', () => {
    expect(ids(() => false)).toEqual(['claude']);
  });
});
