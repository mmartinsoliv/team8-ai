import { promises as fs } from 'node:fs';
import path from 'node:path';

const AGENT_FILE = /^(agent-.+?)\.(jsonl|meta\.json)$/;

/**
 * Sidecar path -> whether it describes a teammate. Written once per agent and
 * kept for good: the sessions page asks about every session on the machine.
 */
const verdicts = new Map<string, boolean>();

async function entriesOf(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

/** Undefined when the sidecar is missing or half-written, and then asked again next time. */
async function isTeammate(sidecar: string): Promise<boolean | undefined> {
  const known = verdicts.get(sidecar);
  if (known !== undefined) return known;
  try {
    const meta = JSON.parse(await fs.readFile(sidecar, 'utf8')) as { taskKind?: unknown };
    const verdict = meta.taskKind === 'in_process_teammate';
    verdicts.set(sidecar, verdict);
    return verdict;
  } catch {
    return undefined;
  }
}

/** Teammates and subagents write into one folder; only the sidecar tells them apart. */
export async function agentFilesOf(sessionDir: string | null): Promise<{ teammates: number; subagents: number }> {
  const count = { teammates: 0, subagents: 0 };
  if (!sessionDir) return count;
  const dir = path.join(sessionDir, 'subagents');
  const transcripts = new Set<string>();
  const sidecars = new Set<string>();
  for (const entry of await entriesOf(dir)) {
    const match = AGENT_FILE.exec(entry);
    if (match) (match[2] === 'jsonl' ? transcripts : sidecars).add(match[1]);
  }
  for (const agent of new Set([...transcripts, ...sidecars])) {
    const teammate = sidecars.has(agent) && (await isTeammate(path.join(dir, `${agent}.meta.json`)));
    if (teammate) count.teammates += 1;
    else if (transcripts.has(agent)) count.subagents += 1;
  }
  return count;
}

/** Its journal folder exists from the start of a run, its snapshot from the end. */
export async function ranWorkflow(sessionDir: string | null): Promise<boolean> {
  if (!sessionDir) return false;
  const journals = await entriesOf(path.join(sessionDir, 'subagents', 'workflows'));
  if (journals.some((e) => e.startsWith('wf_'))) return true;
  const snapshots = await entriesOf(path.join(sessionDir, 'workflows'));
  return snapshots.some((e) => /^wf_.*\.json$/.test(e));
}
