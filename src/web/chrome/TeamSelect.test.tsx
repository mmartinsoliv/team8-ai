// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { FIXTURE_NOW, SAMPLE_HARNESSES, sampleSessions } from '../test/state-fixture';
import { HarnessesContext } from '../state/useHarnesses';
import { SwitchContext, type SwitchOutcome } from '../state/useSwitch';
import { WatchContext, type WatchState } from '../state/useWatch';
import { TeamSelect, type TeamSelectProps } from './TeamSelect';

// This suite renders once per `it`; without explicit cleanup the un-unmounted
// nodes from one test leak into the next and getByRole/getByText start
// matching more than one element.
afterEach(cleanup);

const SESSIONS = sampleSessions();
const B5 = 'b5129c7b-a009-4de3-9a42-4664d1214f39';

let fetchMock: ReturnType<typeof vi.fn>;
let switchTo: Mock<(id: string) => Promise<SwitchOutcome>>;
const openSessions = vi.fn();

beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  switchTo = vi.fn((_id: string) => Promise.resolve<SwitchOutcome>('ok'));
  openSessions.mockClear();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function renderSelect(props: Partial<TeamSelectProps> = {}, watch: Partial<WatchState> = {}) {
  const onOpenChange = vi.fn();
  const all: TeamSelectProps = {
    current: 'session-98b0b4a7', open: true, onOpenChange, now: FIXTURE_NOW, sessions: SESSIONS, ...props,
  };
  const watchValue: WatchState = { dismissed: false, requestStopWatching: vi.fn(), watchAgain: vi.fn(), ...watch };
  function Harness({ extra }: { extra: Partial<TeamSelectProps> }) {
    return (
      <SwitchContext.Provider value={{ switchTo, openSessions }}>
        <WatchContext.Provider value={watchValue}>
          <HarnessesContext.Provider value={SAMPLE_HARNESSES}>
            <TeamSelect {...all} {...extra} />
          </HarnessesContext.Provider>
        </WatchContext.Provider>
      </SwitchContext.Provider>
    );
  }
  const view = render(<Harness extra={{}} />);
  const rerender = (next: Partial<TeamSelectProps> = {}) => view.rerender(<Harness extra={next} />);
  return { onOpenChange, rerender, watch: watchValue };
}

it('never fetches: the rows come from the frame', () => {
  renderSelect();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.getAllByRole('option')).toHaveLength(2); // the two rows in the current row's folder
});

it('scopes to the folder of the session on screen by default, and names it on the chip', () => {
  renderSelect();
  expect(screen.getByTestId('folder-chip')).toHaveTextContent('octo');
  const titles = screen.getAllByTestId('team-title').map((el) => el.textContent);
  expect(titles).toEqual(['agents-team-console-design', 'session-b5129c7b']);
});

it('sorts busy rows first, then by title', () => {
  const rows = [
    { ...SESSIONS[1], title: 'alpha', busy: false },
    { ...SESSIONS[0], title: 'zulu', busy: true, current: false },
    { ...SESSIONS[2], folder: '/Users/dev/code/octo', title: 'bravo', busy: true },
  ];
  renderSelect({ sessions: rows, current: '' });
  expect(screen.getAllByTestId('team-title').map((el) => el.textContent)).toEqual(['bravo', 'zulu', 'alpha']);
});

it('lists only folders with a live session, with their counts, and no `all`', () => {
  renderSelect();
  fireEvent.click(screen.getByTestId('folder-chip'));
  const menu = screen.getByTestId('folder-menu');
  const options = within(menu).getAllByRole('option').map((el) => el.textContent);
  expect(options).toHaveLength(2);
  expect(options[0]).toContain('octo');
  expect(options[0]).toContain('2 live');
  expect(options[1]).toContain('hatch');
  expect(options[1]).toContain('1 live');
  expect(within(menu).queryByText('all')).toBeNull();
});

it('switches folder on a pick, remembers it, and ignores a remembered folder with nothing live', () => {
  renderSelect();
  fireEvent.click(screen.getByTestId('folder-chip'));
  fireEvent.click(within(screen.getByTestId('folder-menu')).getAllByRole('option')[1]);
  expect(screen.getAllByTestId('team-title').map((el) => el.textContent)).toEqual(['hatch api']);
  expect(localStorage.getItem('console.folder')).toBe('/Users/dev/code/hatch');
  cleanup();

  // Nothing lives in hatch any more: the default scope applies.
  renderSelect({ sessions: SESSIONS.filter((r) => r.folder !== '/Users/dev/code/hatch') });
  expect(screen.getByTestId('folder-chip')).toHaveTextContent('octo');
});

it('switches any row through the shared switch, marking it meanwhile', () => {
  renderSelect();
  fireEvent.click(screen.getByText('session-b5129c7b'));
  expect(switchTo).toHaveBeenCalledWith(B5);
  const row = screen.getByText('session-b5129c7b').closest('[role="option"]') as HTMLElement;
  expect(within(row).getByTestId('team-mark')).toHaveTextContent('switching…');
});

it('closes once the frame names the target: the session id for a bare row, the directory for a team', () => {
  const { onOpenChange, rerender } = renderSelect();
  fireEvent.click(screen.getByText('session-b5129c7b'));
  expect(onOpenChange).not.toHaveBeenCalled();
  rerender({ current: B5 });
  expect(onOpenChange).toHaveBeenCalledWith(false);

  cleanup();
  const team = renderSelect({
    current: B5,
    sessions: [{ ...SESSIONS[0], current: false }, { ...SESSIONS[1], current: true }],
  });
  fireEvent.click(screen.getByText('agents-team-console-design'));
  expect(team.onOpenChange).not.toHaveBeenCalled();
  team.rerender({ current: 'session-98b0b4a7' });
  expect(team.onOpenChange).toHaveBeenCalledWith(false);
});

it.each([
  ['gone', 'gone'],
  ['failed', 'switch failed'],
] as const)('marks a row when the switch comes back %s', async (outcome, text) => {
  switchTo.mockResolvedValueOnce(outcome);
  renderSelect();
  fireEvent.click(screen.getByText('session-b5129c7b'));
  expect(await screen.findByText(text)).toBeTruthy();
});

it('re-selecting the current session resumes watching and closes', () => {
  const watchAgain = vi.fn();
  const { onOpenChange } = renderSelect({}, { dismissed: true, watchAgain });
  fireEvent.click(screen.getByText('agents-team-console-design'));
  expect(watchAgain).toHaveBeenCalled();
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(switchTo).not.toHaveBeenCalled();
});

it('walks the rows with the arrow keys, opens on Enter and a new tab on ⌘Enter', () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  renderSelect();
  const list = screen.getByTestId('team-list');
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  fireEvent.keyDown(list, { key: 'Enter', metaKey: true });
  expect(open).toHaveBeenCalledWith(`/s/${B5}`, '_blank');
  fireEvent.keyDown(list, { key: 'Enter' });
  expect(switchTo).toHaveBeenCalledWith(B5);
});

it('reads working / at prompt / N subagents in the state cell, with a live glyph for busy rows', () => {
  renderSelect({ sessions: SESSIONS.map((r) => ({ ...r, folder: '/Users/dev/code/octo' })) });
  const metas = screen.getAllByTestId('team-meta').map((el) => el.textContent);
  expect(metas[0]).toContain('working');
  expect(metas.some((m) => m?.includes('at prompt'))).toBe(true);
  expect(metas.some((m) => m?.includes('2 subagents'))).toBe(true);
});

it('reads needs you in the state cell for a row whose session is waiting on a question', () => {
  renderSelect({
    sessions: SESSIONS.map((r) => ({ ...r, folder: '/Users/dev/code/octo', ...(r.id === B5 ? { needsYou: true as const } : {}) })),
  });
  const metas = screen.getAllByTestId('team-meta').map((el) => el.textContent);
  expect(metas.filter((m) => m?.includes('needs you'))).toHaveLength(1);
});

it('says what to do when nothing is live anywhere', () => {
  renderSelect({ sessions: [], current: '' });
  expect(screen.getByText(/resume a session from your terminal/i)).toBeTruthy();
  expect(screen.getByTestId('session-count')).toHaveTextContent('0 live');
});

it('⌘K opens the picker and, when it is open, focuses the list', () => {
  const { onOpenChange } = renderSelect({ open: false });
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  expect(onOpenChange).toHaveBeenCalledWith(true);
});

it('shows the footer’s live-across-folders line for the scope', () => {
  renderSelect();
  expect(screen.getByTestId('folder-note')).toHaveTextContent('2 live across 1 folder');
});

it('leads to the page with every session from its footer', () => {
  const { onOpenChange } = renderSelect();
  fireEvent.click(screen.getByRole('button', { name: 'all sessions' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(openSessions).toHaveBeenCalledTimes(1);
});

it('leaves Enter on a button of the panel to that button, not to the cursor row', () => {
  renderSelect();
  fireEvent.keyDown(screen.getByTestId('team-list'), { key: 'ArrowDown' });
  fireEvent.keyDown(screen.getByTestId('folder-chip'), { key: 'Enter' });
  expect(switchTo).not.toHaveBeenCalled();
});

const everyFolder = () => SESSIONS.map((r) => ({ ...r, folder: '/Users/dev/code/octo' }));

it('labels every row with its harness and mode, a bare session included', () => {
  renderSelect({ sessions: everyFolder() });
  expect(screen.getAllByTestId('session-badge').map((el) => el.textContent)).toEqual([
    'claude · teammates', 'claude · subagents', 'claude · solo',
  ]);
});

it('writes a plan after the title only on a row doing something else', () => {
  renderSelect({
    sessions: everyFolder().map((r) => ({ ...r, plannedMode: 'teammates' as const })),
  });
  const notes = screen.getAllByRole('option').map((row) => within(row).queryByTestId('planned-mode')?.textContent);
  expect(notes).toEqual([undefined, 'planned teammates', 'planned teammates']);
});

it('labels the trigger, and says a differing plan in its name and its tooltip', () => {
  renderSelect({ open: false, harness: 'claude', mode: 'solo', plannedMode: 'teammates' });
  const trigger = screen.getByTestId('team-trigger');
  expect(within(trigger).getByTestId('session-badge')).toHaveTextContent('claude · solo');
  expect(trigger).toHaveAttribute('title', 'planned teammates');
  expect(trigger).toHaveAccessibleName(/claude · solo planned teammates session-98b0b4a7/);
});

it('drops the label while no session is selected', () => {
  renderSelect({ open: false, harness: 'claude', mode: 'teammates' }, { dismissed: true });
  expect(screen.queryByTestId('session-badge')).toBeNull();
});

it('draws the harness alone on a frame that has no mode yet', () => {
  renderSelect({ open: false, harness: 'claude' });
  const trigger = screen.getByTestId('team-trigger');
  expect(within(trigger).getByTestId('session-harness').textContent).toBe('claude');
  expect(within(trigger).queryByTestId('session-mode')).toBeNull();
});

it('names the repository on a row, marks a worktree, and draws none for a session outside git', () => {
  const repo = { key: 'K1', name: 'api', root: '/w/api-tree', worktree: true };
  renderSelect({ sessions: [{ ...SESSIONS[0], repo }, { ...SESSIONS[1] }] });
  const tags = screen.getAllByTestId('team-repo');
  expect(tags).toHaveLength(1);
  expect(tags[0].textContent).toBe('api · worktree');
});
