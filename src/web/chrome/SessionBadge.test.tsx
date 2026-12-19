// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { HarnessInfo } from '../../shared/harness';
import { HarnessesContext } from '../state/useHarnesses';
import { SAMPLE_HARNESSES } from '../test/state-fixture';
import { plannedNote, SessionBadge, type SessionBadgeProps } from './SessionBadge';

afterEach(cleanup);

const show = (props: SessionBadgeProps, harnesses: readonly HarnessInfo[] = SAMPLE_HARNESSES) =>
  render(<HarnessesContext.Provider value={harnesses}><SessionBadge {...props} /></HarnessesContext.Provider>);

it.each(['solo', 'subagents', 'workflow', 'teammates'] as const)('writes the harness and the %s mode out', (mode) => {
  show({ harness: 'claude', mode });
  expect(screen.getByTestId('session-badge')).toHaveTextContent(`claude · ${mode}`);
});

it('draws a harness by the label it registered, or by its id when it registered none', () => {
  show({ harness: 'codex', mode: 'solo' }, [{ ...SAMPLE_HARNESSES[0], id: 'codex', label: 'fake codex' }]);
  expect(screen.getByTestId('session-harness')).toHaveTextContent('fake codex');
  cleanup();
  show({ harness: 'cursor', mode: 'solo' });
  expect(screen.getByTestId('session-harness')).toHaveTextContent('cursor');
});

it('draws the harness alone while nothing about the session has been read', () => {
  show({ harness: 'claude' });
  expect(screen.getByTestId('session-badge')).toHaveTextContent(/^claude$/);
  expect(screen.queryByTestId('session-mode')).toBeNull();
});

it('draws nothing for a frame that names neither', () => {
  const { container } = show({});
  expect(container).toBeEmptyDOMElement();
});

it('mentions a plan only when it is not what happened', () => {
  expect(plannedNote('solo', 'teammates')).toBe('planned teammates');
  expect(plannedNote('teammates', 'teammates')).toBeUndefined();
  expect(plannedNote('solo', undefined)).toBeUndefined();
  expect(plannedNote(undefined, 'teammates')).toBeUndefined();
});
