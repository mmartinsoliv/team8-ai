// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { PastSession, SessionRow } from '../../shared/domain';
import { HarnessesContext } from '../state/useHarnesses';
import { useSettings } from '../state/useSettings';
import { SwitchContext, type SwitchOutcome } from '../state/useSwitch';
import { FIXTURE_NOW, SAMPLE_HARNESSES, sampleSessions } from '../test/state-fixture';
import { Sessions, type SessionsProps } from './Sessions';

const LIVE = sampleSessions();
const pastId = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;
const past = (n: number, over: Partial<PastSession> = {}): PastSession => ({
  id: pastId(n),
  harness: 'claude',
  observedMode: 'solo',
  title: `ended ${n}`,
  folder: '/Users/dev/code/octo',
  resumeFrom: '/Users/dev/code/octo',
  branch: 'main',
  endedAt: FIXTURE_NOW - n * 3_600_000,
  // The Claude adapter's words: the browser only copies them.
  resume: `cd '/Users/dev/code/octo' && claude --resume ${pastId(n)}`,
  ...over,
});

let listing: PastSession[];
let fetchMock: Mock<() => Promise<Response>>;
let switchTo: Mock<(id: string) => Promise<SwitchOutcome>>;
let onLeave: Mock<() => void>;

beforeEach(() => {
  localStorage.clear();
  listing = [past(1), past(2, { title: 'hatch work', folder: '/Users/dev/code/hatch' })];
  fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ sessions: listing }), { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  switchTo = vi.fn((_id: string) => Promise.resolve<SwitchOutcome>('ok'));
  onLeave = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(over: Partial<SessionsProps> = {}) {
  const appearance = renderHook(() => useSettings(undefined)).result.current;
  const page = (extra: Partial<SessionsProps>) => (
    <HarnessesContext.Provider value={SAMPLE_HARNESSES}>
      <SwitchContext.Provider value={{ switchTo, openSessions: vi.fn() }}>
        <Sessions live={LIVE} here={LIVE[0].id} now={FIXTURE_NOW} appearance={appearance} onLeave={onLeave} {...over} {...extra} />
      </SwitchContext.Provider>
    </HarnessesContext.Provider>
  );
  const view = render(page({}));
  await waitFor(() => expect(screen.queryByText('reading sessions…')).toBeNull());
  return { rerender: (extra: Partial<SessionsProps>) => view.rerender(page(extra)) };
}

const titles = (section: string) =>
  within(screen.getByTestId(section)).queryAllByTestId('session-title').map((el) => el.textContent);

const badges = (section: string) =>
  within(screen.getByTestId(section)).queryAllByTestId('session-badge').map((el) => el.textContent);

it('labels every session with its harness and mode, live and ended', async () => {
  listing = [past(1, { observedMode: 'workflow' }), past(2)];
  await show();
  expect(badges('sessions-live')).toEqual(['claude · teammates', 'claude · subagents', 'claude · solo']);
  expect(badges('sessions-ended')).toEqual(['claude · workflow', 'claude · solo']);
});

it('writes a plan after the title only when the session did something else', async () => {
  listing = [past(1, { observedMode: 'subagents', plannedMode: 'subagents' }), past(2, { plannedMode: 'teammates' })];
  await show();
  expect(screen.getAllByTestId('planned-mode').map((el) => el.textContent)).toEqual(['planned teammates']);
  expect(titles('sessions-ended')).toEqual(['ended 1', 'ended 2']);
});

it('lists live sessions above ended ones, and marks the one on screen', async () => {
  await show();
  expect(titles('sessions-live')).toEqual(['agents-team-console-design', 'hatch api', 'session-b5129c7b']);
  expect(titles('sessions-ended')).toEqual(['ended 1', 'hatch work']);
  expect(screen.getAllByText('on screen')).toHaveLength(1);
  expect(within(screen.getByTestId('sessions-ended')).getByText('1h ago')).toBeInTheDocument();
});

it('never lists a live session as ended, and reads again when one ends', async () => {
  listing = [past(1), past(3, { id: LIVE[1].id, title: 'twice' })];
  const { rerender } = await show();
  expect(titles('sessions-ended')).toEqual(['ended 1']);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  rerender({ live: LIVE.map((r) => ({ ...r, busy: !r.busy })) });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  rerender({ live: LIVE.filter((r) => r.id !== LIVE[1].id) });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(titles('sessions-ended')).toEqual(['ended 1', 'twice']));
});

it('draws fifty ended rows at a time and searches all of them', async () => {
  listing = Array.from({ length: 120 }, (_, i) => past(i + 1));
  await show();
  expect(titles('sessions-ended')).toHaveLength(50);
  fireEvent.click(screen.getByRole('button', { name: 'show 50 more' }));
  expect(titles('sessions-ended')).toHaveLength(100);
  fireEvent.click(screen.getByRole('button', { name: 'show 20 more' }));
  expect(titles('sessions-ended')).toHaveLength(120);

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ENDED 117' } });
  expect(titles('sessions-ended')).toEqual(['ended 117']);
  expect(titles('sessions-live')).toEqual([]);
});

it('filters both sections by folder', async () => {
  await show();
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/Users/dev/code/hatch' } });
  expect(titles('sessions-live')).toEqual(['hatch api']);
  expect(titles('sessions-ended')).toEqual(['hatch work']);
});

it('says when nothing matches', async () => {
  await show();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
  expect(screen.getByText('nothing matches "zzz"')).toBeInTheDocument();
});

it('switches on a click, and says why when it cannot', async () => {
  switchTo.mockResolvedValueOnce('gone');
  await show();
  const row = screen.getByText('ended 1').closest('[role="option"]') as HTMLElement;
  fireEvent.click(row);
  expect(switchTo).toHaveBeenCalledWith(listing[0].id);
  expect(row).toHaveTextContent('switching…');
  await waitFor(() => expect(row).toHaveTextContent('gone'));
});

it('walks both sections with the arrows and opens with enter', async () => {
  await show();
  for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: 'ArrowDown' });
  expect(screen.getByText('ended 1').closest('[role="option"]')).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(window, { key: 'Enter' });
  expect(switchTo).toHaveBeenCalledWith(listing[0].id);
});

it('opens a new tab with cmd-enter', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  await show();
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(open).toHaveBeenCalledWith(`/s/${LIVE[0].id}`, '_blank');
  expect(switchTo).not.toHaveBeenCalled();
});

it('focuses the search with slash; escape clears it, then leaves', async () => {
  await show();
  const search = screen.getByRole('searchbox');
  fireEvent.keyDown(window, { key: '/' });
  expect(search).toHaveFocus();
  fireEvent.change(search, { target: { value: 'hatch' } });
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(search).toHaveValue('');
  expect(onLeave).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(onLeave).toHaveBeenCalledTimes(1);
});

it('copies the resume command without opening the session', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  await show();
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'copy resume' })[0]); });
  expect(writeText).toHaveBeenCalledWith(`cd '/Users/dev/code/octo' && claude --resume ${listing[0].id}`);
  expect(screen.getByRole('button', { name: 'copied' })).toBeInTheDocument();
  expect(switchTo).not.toHaveBeenCalled();
});

it('shows the command when the clipboard refuses', async () => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
  await show();
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'copy resume' })[0]); });
  expect(screen.getByRole('textbox', { name: 'resume command' })).toHaveValue(
    `cd '/Users/dev/code/octo' && claude --resume ${listing[0].id}`,
  );
});

it('draws no copy-resume button for an ended session whose harness gave no command', async () => {
  listing = [past(1, { resume: undefined })];
  await show();
  expect(titles('sessions-ended')).toEqual(['ended 1']);
  expect(screen.queryByRole('button', { name: 'copy resume' })).toBeNull();
});

it('keeps the live rows when the listing fails, and retries', async () => {
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
  await show();
  expect(titles('sessions-live')).toHaveLength(3);
  expect(screen.getByText('could not read ended sessions')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'retry' }));
  await waitFor(() => expect(titles('sessions-ended')).toHaveLength(2));
});

it('says when nothing is live', async () => {
  await show({ live: [], here: null });
  expect(screen.getByText('nothing live on this machine')).toBeInTheDocument();
});

it('keeps the arrows working after a click left the focus on a button', async () => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.resolve() } });
  await show();
  const copy = screen.getAllByRole('button', { name: 'copy resume' })[0];
  copy.focus();
  fireEvent.keyDown(copy, { key: 'ArrowDown' });
  expect(screen.getByText('hatch api').closest('[role="option"]')).toHaveAttribute('aria-selected', 'true');
  // Enter stays the button's own.
  fireEvent.keyDown(copy, { key: 'Enter' });
  expect(switchTo).not.toHaveBeenCalled();
});

it('keeps the cursor on its session when the live rows reorder under it', async () => {
  const { rerender } = await show();
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  rerender({ live: LIVE.map((r) => ({ ...r, busy: r.id === LIVE[1].id })) });
  expect(titles('sessions-live')[0]).toBe('session-b5129c7b');
  fireEvent.keyDown(window, { key: 'Enter' });
  expect(switchTo).toHaveBeenCalledWith(LIVE[2].id);
});

it('still offers the resume command for an ended session that is on screen', async () => {
  const live = LIVE.map((r) => ({ ...r, current: false }));
  await show({ live, here: past(1).id });
  const row = screen.getByText('ended 1').closest('[role="option"]') as HTMLElement;
  expect(row).toHaveTextContent('on screen');
  expect(within(row).getByRole('button', { name: 'copy resume' })).toBeInTheDocument();
});

it('takes another pick once the last one is answered, even if its frame never comes', async () => {
  let answer: (o: SwitchOutcome) => void = () => {};
  switchTo.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
  await show();
  fireEvent.click(screen.getByText('ended 1'));
  fireEvent.click(screen.getByText('hatch work'));
  expect(switchTo).toHaveBeenCalledTimes(1);

  await act(async () => answer('ok'));
  await act(async () => { fireEvent.click(screen.getByText('hatch work')); });
  expect(switchTo).toHaveBeenLastCalledWith(listing[1].id);
  expect(screen.getAllByText('switching…')).toHaveLength(1);
});

it('reads on screen, not switching, for a pick that landed with the list still open', async () => {
  const { rerender } = await show();
  await act(async () => { fireEvent.click(screen.getByText('ended 1')); });
  expect(screen.getByText('switching…')).toBeInTheDocument();
  rerender({ here: listing[0].id, live: LIVE.map((r) => ({ ...r, current: false })) });
  expect(screen.queryByText('switching…')).toBeNull();
  expect(screen.getByText('on screen')).toBeInTheDocument();
});

it('owns its rows through named groups, so they reach assistive tech as options', async () => {
  await show();
  const list = screen.getByRole('listbox', { name: 'sessions' });
  const groups = within(list).getAllByRole('group');
  expect(groups[0]).toHaveAccessibleName('LIVE · 3');
  expect(groups[1]).toHaveAccessibleName('ENDED · 2');
  // An option counts only when nothing but a group stands between it and its listbox.
  for (const option of within(list).getAllByRole('option')) {
    expect(option.parentElement).toHaveAttribute('role', 'group');
    expect(option.parentElement?.parentElement).toBe(list);
  }
});

it('names the cursor row from the list and from the search', async () => {
  await show();
  const list = screen.getByRole('listbox', { name: 'sessions' });
  const search = screen.getByRole('searchbox');
  const cursorRow = () => within(list).getByRole('option', { selected: true }).id;
  expect(list).toHaveFocus();
  expect(cursorRow()).not.toBe('');
  expect(list).toHaveAttribute('aria-activedescendant', cursorRow());
  const first = cursorRow();
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  expect(cursorRow()).not.toBe(first);
  expect(list).toHaveAttribute('aria-activedescendant', cursorRow());
  expect(search).toHaveAttribute('aria-activedescendant', cursorRow());
  fireEvent.change(search, { target: { value: 'zzz' } });
  expect(list).not.toHaveAttribute('aria-activedescendant');
});

it('says in LIVE that no live row matches while the listing is still out', async () => {
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
  await show();
  expect(screen.queryByText('no live session matches')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ended' } });
  expect(within(screen.getByTestId('sessions-live')).getByText('no live session matches')).toBeInTheDocument();
});

const API = { key: 'K1', name: 'api', root: '/w/api', worktree: false };
const API_TREE = { key: 'K1', name: 'api', root: '/w/api-tree', branch: 'feat', worktree: true };
const WEB = { key: 'K2', name: 'web', root: '/w/web', worktree: false };
const liveRow = (title: string, folder: string, repo?: SessionRow['repo']): SessionRow => ({
  ...LIVE[0], id: `live-${title}`, title, folder, current: false, ...(repo ? { repo } : {}),
});
const REPO_LIVE = [liveRow('api main', '/w/api', API), liveRow('api tree', '/w/api-tree', API_TREE), liveRow('web live', '/w/web', WEB), liveRow('plain live', '/tmp/plain')];
const repoPast = () => [
  past(1, { title: 'api old', folder: '/w/api', repo: API }),
  past(2, { title: 'web old', folder: '/w/web', repo: WEB }),
  past(3, { title: 'loose old', folder: '/tmp/loose' }),
];
const repoSelect = () => screen.getByRole('combobox', { name: 'repository' });

it('offers each repository once, worktrees together', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  expect(within(repoSelect()).getAllByRole('option').map((o) => o.textContent)).toEqual(['all repositories', 'api', 'web']);
});

it('narrows live and ended sessions to one repository, and its worktrees come with it', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(repoSelect(), { target: { value: 'K1' } });
  expect(titles('sessions-live')).toEqual(['api main', 'api tree']);
  expect(titles('sessions-ended')).toEqual(['api old']);
});

it('combines the repository with the search and the folder, and a clear puts everything back', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(repoSelect(), { target: { value: 'K1' } });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tree' } });
  expect(titles('sessions-live')).toEqual(['api tree']);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/w/api' } });
  expect(titles('sessions-live')).toEqual(['api main']);
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '' } });
  fireEvent.change(repoSelect(), { target: { value: '' } });
  expect(titles('sessions-live')).toEqual(['api main', 'api tree', 'plain live', 'web live']);
});

it('still finds a session outside git by its folder', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/tmp/plain' } });
  expect(titles('sessions-live')).toEqual(['plain live']);
});

it('says when the filters leave nothing, and clears them on a click', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(repoSelect(), { target: { value: 'K1' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/w/web' } });
  expect(screen.getByText('nothing matches these filters')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'clear filters' }));
  expect(titles('sessions-live')).toHaveLength(4);
  expect(screen.queryByText('nothing matches these filters')).toBeNull();
});

it('shows the repository on each row, marks a worktree, and the folder outside git', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  const where = within(screen.getByTestId('sessions-live')).getAllByTestId('session-where').map((el) => el.textContent);
  expect(where).toEqual(['api', 'api · worktree', 'plain', 'web']);
});

it('tells two repositories with one name apart by their path', async () => {
  listing = [];
  const twin = { key: 'K9', name: 'api', root: '/other/api', worktree: false };
  await show({ live: [liveRow('a', '/w/api', API), liveRow('b', '/other/api', twin)], here: 'live-a' });
  const labels = within(repoSelect()).getAllByRole('option').map((o) => o.textContent);
  expect(labels.slice(1).every((l) => l?.includes('·'))).toBe(true);
  expect(new Set(labels).size).toBe(labels.length);
});
