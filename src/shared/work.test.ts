import { describe, expect, it } from 'vitest';
import { NOT_REPORTED, WORK_CAP, workOf } from './work';

describe('workOf', () => {
  it('takes the task first, then the dispatched description, then the latest prompt', () => {
    expect(workOf({ task: 'Write the parser', dispatched: 'Explore', prompt: 'hi' })).toEqual({ text: 'Write the parser', source: 'task' });
    expect(workOf({ dispatched: 'Explore the repo', prompt: 'hi' })).toEqual({ text: 'Explore the repo', source: 'dispatched' });
    expect(workOf({ prompt: 'fix the flaky test' })).toEqual({ text: 'fix the flaky test', source: 'prompt' });
  });

  it('skips a source that is blank', () => {
    expect(workOf({ task: '   ', dispatched: '', prompt: 'go' })?.source).toBe('prompt');
  });

  it('shortens a long prompt on one line', () => {
    const work = workOf({ prompt: `first line\nsecond ${'x'.repeat(300)}` });
    expect(work?.text.startsWith('first line second x')).toBe(true);
    expect(work?.text).toHaveLength(WORK_CAP);
    expect(work?.text.endsWith('…')).toBe(true);
  });

  it('shows the running tool beside the work and never in its place', () => {
    expect(workOf({ task: 'Write the parser', tool: 'Edit x.ts' })).toEqual({ text: 'Write the parser', source: 'task', tool: 'Edit x.ts' });
    expect(workOf({ tool: 'Edit x.ts' })).toBeUndefined();
  });

  it('says not reported yet only when a live agent has nothing else', () => {
    expect(workOf({ unreported: true })).toEqual({ text: NOT_REPORTED, source: 'unreported' });
    expect(workOf({ unreported: true, dispatched: 'first · Read' })?.source).toBe('dispatched');
  });

  it('answers nothing when an agent has none of the sources', () => {
    expect(workOf({})).toBeUndefined();
  });
});
