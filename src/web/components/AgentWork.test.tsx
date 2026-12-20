// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AgentWork } from './AgentWork';

afterEach(cleanup);

it('draws the work, and says where it came from', () => {
  render(<AgentWork work={{ text: 'Write the parser', source: 'task' }} />);
  const el = screen.getByTestId('agent-work');
  expect(el.textContent).toBe('Write the parser');
  expect(el.getAttribute('data-source')).toBe('task');
  expect(el.getAttribute('title')).toBe('the task it owns');
});

it('draws the running tool beside the work, never in its place', () => {
  render(<AgentWork work={{ text: 'Write the parser', source: 'task', tool: 'Edit parser.ts' }} />);
  expect(screen.getByTestId('agent-work-text').textContent).toBe('Write the parser');
  expect(screen.getByTestId('agent-work-tool').textContent).toBe('Edit parser.ts');
});

it('names each source in the hover text', () => {
  const sources = { dispatched: 'what it was dispatched with', prompt: 'its latest prompt', unreported: 'its label has not reached disk yet' } as const;
  for (const [source, note] of Object.entries(sources)) {
    render(<AgentWork work={{ text: 'x', source: source as keyof typeof sources }} />);
    expect(screen.getByTestId('agent-work').getAttribute('title')).toBe(note);
    cleanup();
  }
});

it('draws nothing for an agent with no work', () => {
  const { container } = render(<AgentWork work={undefined} />);
  expect(container.firstChild).toBeNull();
});
