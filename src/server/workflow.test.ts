import { describe, it, expect } from 'vitest';
import { foldWorkflows, modeOf } from './workflow';
import type { StoredEvent } from './store';
import type { Repo, WorkflowAgent, WorkflowRun } from '../shared/domain';
import { emptySplit } from '../shared/workflow-usage';

describe('foldWorkflows', () => {
  const ev = (payload: unknown, seq: number): StoredEvent =>
    ({ seq, ts: seq, kind: 'workflow', payload }) as StoredEvent;
  const run = (runId: string, over: Partial<WorkflowRun> = {}): WorkflowRun => ({
    runId, status: 'completed', agents: [], phases: [], logs: [], live: false, ...over,
  });

  it('lets the terminal snapshot replace the live run it supersedes', () => {
    const runs = foldWorkflows([
      ev(run('wf_a', { status: 'running', live: true }), 1),
      ev(run('wf_a', { status: 'completed', startedAt: 10 }), 2),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0].live).toBe(false);
    expect(runs[0].status).toBe('completed');
  });

  it('never lets a late journal read overwrite a snapshot already folded', () => {
    const runs = foldWorkflows([
      ev(run('wf_a', { status: 'completed' }), 1),
      ev(run('wf_a', { status: 'running', live: true }), 2),
    ]);

    expect(runs[0].status).toBe('completed');
  });

  it('orders runs newest first, and a run with no start time last', () => {
    const runs = foldWorkflows([
      ev(run('wf_old', { startedAt: 100 }), 1),
      ev(run('wf_new', { startedAt: 900 }), 2),
      ev(run('wf_live', { live: true }), 3),
    ]);

    expect(runs.map((r) => r.runId)).toEqual(['wf_new', 'wf_old', 'wf_live']);
  });

  it('ignores events of every other kind', () => {
    expect(foldWorkflows([{ seq: 1, ts: 1, kind: 'task', payload: { id: '1' } } as StoredEvent]))
      .toEqual([]);
  });
});

describe('modeOf', () => {
  const run = (runId: string): WorkflowRun =>
    ({ runId, status: 'completed', agents: [], phases: [], logs: [], live: false });

  it('stays in team mode whenever a REAL team is there, runs or not', () => {
    expect(modeOf(2, [run('wf_a')])).toBe('team');
    expect(modeOf(2, [])).toBe('team');
    expect(modeOf(4, [run('wf_a')])).toBe('team');
  });

  // One agent is a session's own lead, not a team: Claude Code writes a team
  // directory for every session. Keyed on zero this never fired on a real
  // machine — the console ingested the runs and drew the empty wall anyway.
  it('switches to workflow mode for a lead-only session with runs', () => {
    expect(modeOf(1, [run('wf_a')])).toBe('workflow');
    expect(modeOf(0, [run('wf_a')])).toBe('workflow');
  });

  it('stays in team mode when there are no runs, so an empty console is unchanged', () => {
    expect(modeOf(0, [])).toBe('team');
    expect(modeOf(1, [])).toBe('team');
  });
});

// A run's real token traffic arrives on its own rows, read from the agent
// transcripts under subagents/workflows/wf_<runId>/. The run model is what
// knows which phase an agent ran in, so the rollup happens here rather than in
// the ingest — see CONSOLE-NOTES.md §24.
describe('folding measured workflow usage into a run', () => {
  const split = (n: number) => ({
    in: n,
    out: n,
    cacheWrite: n,
    cacheWrite1h: 0,
    cacheRead: n * 10,
  });

  const usageRow = (runId: string, agentIds: string[]): StoredEvent => ({
    seq: 2,
    ts: 2,
    kind: 'workflow-usage',
    payload: {
      runId,
      agents: agentIds.map((agentId, i) => ({ agentId, split: split(i + 1), model: 'claude-opus-5' })),
      split: split(agentIds.length),
      burn: { startedAt: 1000, stepMs: 10, cumulative: [10, 30] },
    },
  });

  const runRow = (run: Partial<WorkflowRun> & { runId: string }): StoredEvent => ({
    seq: 1,
    ts: 1,
    kind: 'workflow',
    payload: { status: 'completed', live: false, agents: [], phases: [], logs: [], ...run },
  });

  it('puts each agent’s measured split on its row and rolls up per phase', () => {
    const run = foldWorkflows([
      runRow({
        runId: 'wf_a',
        agents: [
          { agentId: 'a1', state: 'done', phaseIndex: 1 },
          { agentId: 'a2', state: 'done', phaseIndex: 1 },
        ],
      }),
      usageRow('wf_a', ['a1', 'a2']),
    ])[0];

    expect(run.agents.map((a) => a.tokenSplit?.in)).toEqual([1, 2]);
    expect(run.usage?.byPhase).toEqual([{ phaseIndex: 1, split: split(3) }]);
    expect(run.usage?.agentsMeasured).toBe(2);
  });

  it('joins whichever row arrived first', () => {
    const rows = [
      runRow({ runId: 'wf_a', agents: [{ agentId: 'a1', state: 'done' }] }),
      usageRow('wf_a', ['a1']),
    ];
    const forwards = foldWorkflows(rows);
    const backwards = foldWorkflows([rows[1], rows[0]]);
    expect(backwards[0].usage).toEqual(forwards[0].usage);
  });

  it('survives the snapshot landing after the usage, which is the ordinary order', () => {
    // The agents write their transcripts during the run; the snapshot is
    // written once, at termination. So usage almost always lands first.
    const run = foldWorkflows([
      { seq: 1, ts: 1, kind: 'workflow', payload: { runId: 'wf_a', status: 'running', live: true, agents: [{ agentId: 'a1', state: 'run' }], phases: [], logs: [] } },
      usageRow('wf_a', ['a1']),
      runRow({ runId: 'wf_a', agents: [{ agentId: 'a1', state: 'done', phaseIndex: 2 }] }),
    ])[0];
    expect(run.live).toBe(false);
    expect(run.usage?.byPhase).toEqual([{ phaseIndex: 2, split: split(1) }]);
  });

  it('leaves a run with no measured usage exactly as it was', () => {
    const run = foldWorkflows([runRow({ runId: 'wf_a', agents: [{ agentId: 'a1', state: 'done' }] })])[0];
    expect(run.usage).toBeUndefined();
    expect(run.agents[0].tokenSplit).toBeUndefined();
  });

  it('ignores a usage row for a run it has never seen', () => {
    expect(foldWorkflows([usageRow('wf_ghost', ['a1'])])).toEqual([]);
  });

  it('keeps the snapshot’s totalTokens beside the measured split, never merged', () => {
    const run = foldWorkflows([
      runRow({ runId: 'wf_a', totalTokens: 698551, agents: [{ agentId: 'a1', state: 'done' }] }),
      usageRow('wf_a', ['a1']),
    ])[0];
    // Two different quantities: context occupancy, and what was actually spent.
    expect(run.totalTokens).toBe(698551);
    expect(run.usage?.split).toEqual(split(1));
  });
});

describe('foldWorkflows: what an agent works on, and where', () => {
  const row = (payload: unknown, seq: number, kind: 'workflow' | 'workflow-usage' = 'workflow'): StoredEvent =>
    ({ seq, ts: seq, kind, payload }) as StoredEvent;
  const wfRun = (over: Partial<WorkflowRun>): WorkflowRun => ({
    runId: 'wf_a', status: 'completed', agents: [], phases: [], logs: [], live: false, ...over,
  });
  const agent = (over: Partial<WorkflowAgent>): WorkflowAgent => ({ agentId: 'a1111111111111111', state: 'done', ...over });
  const only = (events: StoredEvent[], deps = {}) => foldWorkflows(events, deps)[0].agents[0];
  const repo: Repo = { key: 'A', name: 'api', root: '/r/a', worktree: true };

  it('reads its label and phase as what it was dispatched with', () => {
    const a = only([row(wfRun({ agents: [agent({ label: 'first', phaseTitle: 'Read', prompt: 'Read the files' })] }), 1)]);
    expect(a.work).toEqual({ text: 'first · Read', source: 'dispatched' });
  });

  it('falls back to its prompt, and shows the tool only while it runs', () => {
    const running = only([row(wfRun({ live: false, agents: [agent({ state: 'run', prompt: 'Read the files', lastTool: 'Grep foo' })] }), 1)]);
    expect(running.work).toEqual({ text: 'Read the files', source: 'prompt', tool: 'Grep foo' });
    const done = only([row(wfRun({ agents: [agent({ state: 'done', prompt: 'Read the files', lastTool: 'Grep foo' })] }), 1)]);
    expect(done.work).toEqual({ text: 'Read the files', source: 'prompt' });
  });

  it('says not reported yet for an agent of a live run whose label is not on disk', () => {
    const a = only([row(wfRun({ live: true, status: 'running', agents: [agent({ state: 'run' })] }), 1)]);
    expect(a.work).toEqual({ text: 'not reported yet', source: 'unreported' });
  });

  it('shows nothing for a finished agent with no label and no prompt', () => {
    expect(only([row(wfRun({ agents: [agent({})] }), 1)]).work).toBeUndefined();
  });

  it('places an agent from its own transcript, and inherits the session folder without one', () => {
    const measured = { runId: 'wf_a', agents: [{ agentId: 'a1111111111111111', split: emptySplit(), where: { edited: ['/r/a/src'] } }], split: emptySplit(), burn: { startedAt: 0, stepMs: 1, cumulative: [] } };
    const events = [row(wfRun({ agents: [agent({})] }), 1), row(measured, 2, 'workflow-usage')];
    const deps = { repoOf: (f: string) => (f.startsWith('/r/a') ? repo : undefined), sessionFolder: '/r/a' };
    expect(only(events, deps).where).toMatchObject({ folder: '/r/a/src', source: 'edited', repo: { name: 'api', worktree: true } });
    expect(only([row(wfRun({ agents: [agent({})] }), 1)], deps).where).toMatchObject({ source: 'inherited', repo: { name: 'api' } });
    expect(only([row(wfRun({ agents: [agent({})] }), 1)]).where).toBeUndefined();
  });
});
