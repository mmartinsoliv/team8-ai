import { describe, expect, it, vi } from 'vitest';
import { runConsole } from './console-cmd';

describe('team8-ai console', () => {
  it('opens a console that is already up, starting nothing', async () => {
    const start = vi.fn();
    const open = vi.fn();
    expect(await runConsole({ port: 4823, isUp: async () => true, start, open, logPath: '/l' })).toBe(0);
    expect(start).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith('http://127.0.0.1:4823/');
  });

  it('starts one that is down, waits for it, then opens it', async () => {
    let up = false;
    const start = vi.fn(() => { setTimeout(() => { up = true; }, 30); });
    const open = vi.fn();
    expect(await runConsole({ port: 4900, isUp: async () => up, start, open, waitMs: 2000, logPath: '/l' })).toBe(0);
    expect(start).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('http://127.0.0.1:4900/');
  });

  it('says so and fails when it never comes up', async () => {
    const log = vi.fn();
    const open = vi.fn();
    expect(await runConsole({ port: 4823, isUp: async () => false, start: () => {}, open, waitMs: 200, log, logPath: '/home/x/console.log' })).toBe(1);
    expect(open).not.toHaveBeenCalled();
    expect(log.mock.calls.join(' ')).toContain('see /home/x/console.log');
  });
});
