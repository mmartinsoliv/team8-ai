import { afterEach, beforeEach, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentFilesOf, ranWorkflow } from './agent-files';

let session: string;
beforeEach(async () => {
  session = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-files-'));
  await fs.mkdir(path.join(session, 'subagents'));
});
afterEach(() => fs.rm(session, { recursive: true, force: true }));

const write = (name: string, body: string) => fs.writeFile(path.join(session, 'subagents', name), body);
const TEAMMATE = JSON.stringify({ taskKind: 'in_process_teammate', teamName: 't' });
const SUBAGENT = JSON.stringify({ toolUseId: 'toolu_1' });

it('tells teammates from subagents by their sidecars', async () => {
  await write('agent-aprobe-1111222233334444.jsonl', '');
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE);
  await write('agent-a5555666677778888.jsonl', '');
  await write('agent-a5555666677778888.meta.json', SUBAGENT);
  expect(await agentFilesOf(session)).toEqual({ teammates: 1, subagents: 1 });
});

it('counts a teammate whose transcript has not landed yet', async () => {
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE);
  expect(await agentFilesOf(session)).toEqual({ teammates: 1, subagents: 0 });
});

it('takes a transcript with no readable sidecar for a subagent, and looks again next time', async () => {
  await write('agent-aprobe-1111222233334444.jsonl', '');
  expect(await agentFilesOf(session)).toEqual({ teammates: 0, subagents: 1 });
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE.slice(0, 12));
  expect(await agentFilesOf(session)).toEqual({ teammates: 0, subagents: 1 });
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE);
  expect(await agentFilesOf(session)).toEqual({ teammates: 1, subagents: 0 });
});

it('finds nothing without a session folder', async () => {
  expect(await agentFilesOf(null)).toEqual({ teammates: 0, subagents: 0 });
  expect(await agentFilesOf(path.join(session, 'nowhere'))).toEqual({ teammates: 0, subagents: 0 });
  expect(await ranWorkflow(null)).toBe(false);
  expect(await ranWorkflow(session)).toBe(false);
});

it('knows a workflow ran from its journal folder, or from the snapshot it left', async () => {
  await fs.mkdir(path.join(session, 'subagents', 'workflows', 'wf_live'), { recursive: true });
  expect(await ranWorkflow(session)).toBe(true);
  await fs.rm(path.join(session, 'subagents'), { recursive: true });
  expect(await ranWorkflow(session)).toBe(false);
  await fs.mkdir(path.join(session, 'workflows', 'scripts'), { recursive: true });
  expect(await ranWorkflow(session)).toBe(false);
  await fs.writeFile(path.join(session, 'workflows', 'wf_done.json'), '{}');
  expect(await ranWorkflow(session)).toBe(true);
});
