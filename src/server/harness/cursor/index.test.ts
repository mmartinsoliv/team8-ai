import { readFileSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseSessionKey, sessionKey } from '../../../shared/harness';
import { harnessContract } from '../contract.testkit';
import { createCursorHarness } from './index';
import { LIVE_WINDOW_MS } from './discovery';

const HOOKS = path.resolve(__dirname, '../../../../fixtures/cursor/hooks');
const hook = (name: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(HOOKS, `${name}.json`), 'utf8'));
const PROMPT = `${JSON.stringify({ role: 'user', message: { content: [{ type: 'text', text: '<user_query>\nhello\n</user_query>' }] } })}\n`;

harnessContract('the Cursor adapter', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'cursor-home-'));
  const fileOf = (key: string) => {
    const { id } = parseSessionKey(key);
    return path.join(home, 'projects', 'work-app', 'agent-transcripts', id, `${id}.jsonl`);
  };
  const write = async (key: string, raw: string) => {
    await mkdir(path.dirname(fileOf(key)), { recursive: true });
    await appendFile(fileOf(key), raw);
  };
  let made = 0;
  const harness = createCursorHarness({ home, pollMs: 50 });
  return {
    harness,
    async live() {
      const key = sessionKey('cursor', `live${++made}`);
      await write(key, PROMPT);
      return key;
    },
    async ended() {
      const key = sessionKey('cursor', `ended${++made}`);
      await write(key, PROMPT);
      const t = (Date.now() - LIVE_WINDOW_MS * 2) / 1000;
      await utimes(fileOf(key), t, t);
      return key;
    },
    record: (text) => `${JSON.stringify({ role: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`,
    strange: `${JSON.stringify({ type: 'something_new', x: 1 })}\n`,
    write,
    hookSamples: {
      permission: hook('preToolUse'),
      prompt: hook('beforeSubmitPrompt'),
      foreign: { ...hook('stop'), harness: 'claude' },
    },
    close: () => rm(home, { recursive: true, force: true }),
  };
});
