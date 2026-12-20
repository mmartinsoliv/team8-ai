import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { leanRun, parseWorkflowJournal, parseWorkflowRun } from './workflow-files';

const FIXTURES = path.resolve(process.cwd(), 'fixtures');

function snapshot(): unknown {
  return JSON.parse(readFileSync(path.join(FIXTURES, 'workflow-run.json'), 'utf8'));
}

describe('parseWorkflowRun', () => {
  it('reads a snapshot into a run carrying its phases and its agents', () => {
    const run = parseWorkflowRun(snapshot());

    expect(run?.runId).toBe('wf_d36b25c0-f96');
    expect(run?.name).toBe('team-selector');
    expect(run?.phases.map((p) => p.title)).toEqual(['Design', 'Build', 'Verify']);
    expect(run?.agents.map((a) => a.label)).toEqual([
      'design:S1-server',
      'design:S2-client',
      'build:S1-server',
      'build:S2-client',
    ]);
  });

  it('keeps a declared phase that never ran, holding no agents', () => {
    const run = parseWorkflowRun(snapshot());

    expect(run?.phases.map((p) => p.title)).toContain('Verify');
    expect(run?.agents.filter((a) => a.phaseTitle === 'Verify')).toEqual([]);
  });

  it('leaves duration and result absent on an agent that never finished', () => {
    const run = parseWorkflowRun(snapshot());
    const running = run?.agents.find((a) => a.label === 'build:S2-client');

    expect(running?.state).toBe('run');
    expect(running).not.toHaveProperty('durationMs');
    expect(running).not.toHaveProperty('result');
  });

  it('rejects a JSON file that is not a run snapshot', () => {
    expect(parseWorkflowRun({ agentType: 'workflow-subagent', spawnDepth: 1 })).toBeNull();
    expect(parseWorkflowRun(null)).toBeNull();
  });

  describe('the run\'s own result', () => {
    const withResult = (result: unknown) =>
      parseWorkflowRun({ runId: 'wf_x', workflowName: 'n', result })?.result;

    it('carries a string return as-is', () => {
      expect(withResult('a two word brief')).toBe('a two word brief');
    });

    // A script that returns an object rather than a string used to vanish
    // entirely — `str()` only ever kept a plain string — so the run looked
    // like it returned nothing when it plainly had.
    it('serializes a structured return rather than dropping it', () => {
      expect(withResult({ report: 'url', flags: ['a'] })).toBe('{"report":"url","flags":["a"]}');
    });

    it('leaves the result absent when the run returned null', () => {
      expect(withResult(null)).toBeUndefined();
    });
  });

  describe('agent state', () => {
    const withAgent = (rec: Record<string, unknown>) =>
      parseWorkflowRun({
        runId: 'wf_x',
        workflowName: 'n',
        workflowProgress: [{ type: 'workflow_agent', agentId: 'a1', label: 'l', ...rec }],
      })?.agents[0];

    it('reads a cache hit as cache, not as done', () => {
      expect(withAgent({ state: 'done', cached: true })?.state).toBe('cache');
    });

    it('separates an agent queued for a slot from one that has started', () => {
      expect(withAgent({ state: 'start' })?.state).toBe('wait');
      expect(withAgent({ state: 'start', startedAt: 5 })?.state).toBe('run');
    });

    // One rule across both sources: absent means the file did not carry it.
    // A zero here would render as a real measurement of nothing.
    it('leaves usage absent rather than zero when a record omits it', () => {
      const bare = withAgent({ state: 'done' });
      expect(bare).not.toHaveProperty('tokens');
      expect(bare).not.toHaveProperty('toolCalls');
      expect(bare).not.toHaveProperty('model');
    });

    it('reads an operator skip as null, keeping why', () => {
      const skipped = withAgent({ state: 'error', skipped: true, error: 'skipped by user' });
      expect(skipped?.state).toBe('null');
      expect(skipped?.error).toBe('skipped by user');
    });

    it('reads an agent that threw as a failure, not as a returned null', () => {
      const threw = withAgent({ state: 'error', error: 'Error: ENOENT' });
      expect(threw?.state).toBe('fail');
      expect(threw?.error).toBe('Error: ENOENT');
    });

    it('reads a classifier refusal as blocked, which is neither', () => {
      expect(withAgent({ state: 'error', blocked: true })?.state).toBe('block');
    });

    // The flags are orthogonal to `state`, so a skip that also errored is still
    // a decision the operator made — that is the reading that survives.
    it('lets a skip win over a failure when a record carries both', () => {
      expect(withAgent({ state: 'error', skipped: true, blocked: true })?.state).toBe('null');
    });
  });
});

// The journal is the ONLY source while a run is in flight: the snapshot does
// not exist until the run ends. These tests pin what a live run can honestly
// show, which is an agent list and nothing else.
describe('parseWorkflowJournal', () => {
  const line = (o: unknown) => JSON.stringify(o);
  const STARTED = line({ type: 'started', key: 'v2:aaa', agentId: 'a111' });
  const RESULT = line({ type: 'result', key: 'v2:aaa', agentId: 'a111', result: 'the text' });

  it('reports an agent that has started but not returned as running', () => {
    const run = parseWorkflowJournal('wf_live', [STARTED]);

    expect(run.live).toBe(true);
    expect(run.status).toBe('running');
    expect(run.agents).toEqual([{ agentId: 'a111', state: 'run' }]);
  });

  it('carries the full result text a returned agent wrote', () => {
    const run = parseWorkflowJournal('wf_live', [STARTED, RESULT]);

    expect(run.agents[0].state).toBe('done');
    expect(run.agents[0].result).toBe('the text');
  });

  it('serializes the object an agent with a schema returns', () => {
    const structured = line({
      type: 'result',
      key: 'v2:aaa',
      agentId: 'a111',
      result: { item: 'S1', status: 'ok' },
    });
    const run = parseWorkflowJournal('wf_live', [STARTED, structured]);

    expect(run.agents[0].result).toBe('{"item":"S1","status":"ok"}');
  });

  it('keeps an empty string, which is a return value and not a missing one', () => {
    const empty = line({ type: 'result', key: 'v2:aaa', agentId: 'a111', result: '' });
    const run = parseWorkflowJournal('wf_live', [STARTED, empty]);

    expect(run.agents[0].result).toBe('');
  });

  it('leaves the result absent when an agent returned null', () => {
    const returnedNull = line({ type: 'result', key: 'v2:aaa', agentId: 'a111', result: null });
    const run = parseWorkflowJournal('wf_live', [STARTED, returnedNull]);

    expect(run.agents[0]).not.toHaveProperty('result');
  });

  it('invents no phase, label or usage for a live agent', () => {
    const run = parseWorkflowJournal('wf_live', [STARTED, RESULT]);

    expect(run.phases).toEqual([]);
    expect(run.agents[0]).not.toHaveProperty('label');
    expect(run.agents[0]).not.toHaveProperty('phaseTitle');
    expect(run.agents[0]).not.toHaveProperty('tokens');
  });

  it('builds phases in first-seen order from the phase and label a started line carries, and keeps them past the result', () => {
    const run = parseWorkflowJournal('wf_live', [
      line({ type: 'started', key: 'v2:a', agentId: 'a1', label: 'review:x', phase: 'Review' }),
      line({ type: 'started', key: 'v2:b', agentId: 'a2', label: 'review:y', phase: 'Review' }),
      line({ type: 'result', key: 'v2:a', agentId: 'a1', result: 'ok' }),
      line({ type: 'started', key: 'v2:c', agentId: 'a3', label: 'verify', phase: 'Verify' }),
    ]);

    expect(run.phases).toEqual([
      { index: 1, title: 'Review' },
      { index: 2, title: 'Verify' },
    ]);
    expect(run.agents).toEqual([
      { agentId: 'a1', state: 'done', label: 'review:x', phaseIndex: 1, phaseTitle: 'Review', result: 'ok' },
      { agentId: 'a2', state: 'run', label: 'review:y', phaseIndex: 1, phaseTitle: 'Review' },
      { agentId: 'a3', state: 'run', label: 'verify', phaseIndex: 2, phaseTitle: 'Verify' },
    ]);
  });

  it('keeps one entry per agent when the journal repeats an id', () => {
    const retried = line({ type: 'started', key: 'v2:bbb', agentId: 'a111' });
    const run = parseWorkflowJournal('wf_live', [STARTED, retried, RESULT]);

    expect(run.agents).toHaveLength(1);
    expect(run.agents[0].state).toBe('done');
  });

  it('skips a line torn by a read landing mid-append', () => {
    const run = parseWorkflowJournal('wf_live', [STARTED, '{"type":"resu', '']);

    expect(run.agents).toHaveLength(1);
  });
});

describe('leanRun', () => {
  it('drops the script, which is 65% of a run\'s bytes and nothing reads', () => {
    const full = parseWorkflowRun(snapshot());
    expect(full).toHaveProperty('script');

    const lean = leanRun(full!);
    expect(lean).not.toHaveProperty('script');
    expect(lean.scriptPath).toBe(full!.scriptPath);
  });

  it('keeps everything a view does read', () => {
    const full = parseWorkflowRun(snapshot())!;
    const lean = leanRun(full);

    expect(lean.agents).toEqual(full.agents);
    expect(lean.phases).toEqual(full.phases);
    expect(lean.logs).toEqual(full.logs);
    expect(lean.totalTokens).toBe(full.totalTokens);
  });
});
