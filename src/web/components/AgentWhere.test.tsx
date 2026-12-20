// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Repo, Where } from '../../shared/domain';
import { AgentWhere, repoLabel } from './AgentWhere';

afterEach(cleanup);

const repo = (name: string, over: Partial<Repo> = {}): Repo => ({ key: name, name, root: `/r/${name}`, worktree: false, ...over });
const where = (over: Partial<Where> = {}): Where => ({ folder: '/r/api/src', repo: repo('api', { branch: 'feat/x' }), source: 'edited', also: [], ...over });

it('labels a repository with its branch', () => {
  expect(repoLabel(repo('api', { branch: 'main' }))).toBe('api:main');
  expect(repoLabel(repo('api'))).toBe('api');
});

it('draws repository and branch, with the full path on demand', () => {
  render(<AgentWhere where={where()} />);
  expect(screen.getByTestId('agent-where-repo').textContent).toBe('api:feat/x');
  expect(screen.getByTestId('agent-where').getAttribute('title')).toContain('/r/api/src');
});

it('marks a worktree, and a folder it only inherited', () => {
  render(<AgentWhere where={where({ repo: repo('api', { worktree: true }), source: 'inherited' })} />);
  expect(screen.getByTestId('agent-where-worktree')).toBeTruthy();
  expect(screen.getByTestId('agent-where-inherited')).toBeTruthy();
});

it('does not mark an ordinary clone or an edited folder', () => {
  render(<AgentWhere where={where()} />);
  expect(screen.queryByTestId('agent-where-worktree')).toBeNull();
  expect(screen.queryByTestId('agent-where-inherited')).toBeNull();
  expect(screen.queryByTestId('agent-where-also')).toBeNull();
});

it('counts the other repositories it edited and lists them on demand', () => {
  render(<AgentWhere where={where({ also: [repo('web', { branch: 'main' }), repo('docs')] })} />);
  const more = screen.getByTestId('agent-where-also');
  expect(more.textContent).toBe('+2');
  expect(more.getAttribute('title')).toBe('web:main\ndocs');
});

it('shows the folder alone outside git', () => {
  render(<AgentWhere where={{ folder: '/tmp/scratch/play', source: 'reported', also: [] }} />);
  expect(screen.getByTestId('agent-where-repo').textContent).toBe('play');
  expect(screen.getByTestId('agent-where').getAttribute('title')).toContain('/tmp/scratch/play');
});

it('draws nothing for an agent with no where', () => {
  const { container } = render(<AgentWhere where={undefined} />);
  expect(container.firstChild).toBeNull();
});

it('marks a bare folder as a folder, and a repository as none', () => {
  const { unmount } = render(<AgentWhere where={{ folder: '/tmp/scratch/play', source: 'reported', also: [] }} />);
  expect(screen.getByTestId('agent-where-folder').getAttribute('title')).toMatch(/folder/);
  unmount();
  render(<AgentWhere where={where()} />);
  expect(screen.queryByTestId('agent-where-folder')).toBeNull();
});

it('lets the repository wrap instead of cutting it when asked to', () => {
  render(<AgentWhere where={where()} wrap />);
  expect(screen.getByTestId('agent-where-repo').style.whiteSpace).toBe('normal');
  expect(screen.getByTestId('agent-where-repo').style.textOverflow).toBe('clip');
});
