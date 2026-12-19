import { expect, it } from 'vitest';
import type { PastSession, SessionRow } from '../../shared/domain';
import { ago, foldersAcross, liveOrder, matches, resumeCommand } from './sessions-list';

const live = (over: Partial<SessionRow>): SessionRow => ({
  id: 'l1', harness: 'claude', title: 'live', observedMode: 'solo', members: 1, folder: '/code/octo', busy: false, current: false, ...over,
});
const past = (over: Partial<PastSession>): PastSession => ({
  id: 'p1', harness: 'claude', title: 'past', observedMode: 'solo', folder: '/code/octo', resumeFrom: '/code/octo', endedAt: 0, ...over,
});

it('puts the sessions waiting on the operator first, then the busy ones, then by title', () => {
  const rows = [
    live({ id: '1', title: 'b idle' }),
    live({ id: '2', title: 'a idle' }),
    live({ id: '3', title: 'busy', busy: true }),
    live({ id: '4', title: 'waiting', needsYou: true }),
  ];
  expect([...rows].sort(liveOrder).map((r) => r.id)).toEqual(['4', '3', '2', '1']);
});

it('matches title, folder and branch, ignoring case', () => {
  const row = past({ title: 'Fix Switch', folder: '/code/octo', branch: 'feat/Login' });
  expect(matches(row, 'switch')).toBe(true);
  expect(matches(row, 'OCTO')).toBe(true);
  expect(matches(row, 'login')).toBe(true);
  expect(matches(row, '  ')).toBe(true);
  expect(matches(row, 'nope')).toBe(false);
});

it('lists every folder once, by name', () => {
  expect(foldersAcross([live({ folder: '/code/octo' })], [past({ folder: '/code/hatch' }), past({})]))
    .toEqual(['/code/hatch', '/code/octo']);
});

it('quotes the folder for a POSIX shell', () => {
  expect(resumeCommand(past({ id: 'x', resumeFrom: "/code/it's here" })))
    .toBe("cd '/code/it'\\''s here' && claude --resume x");
});

it('says how long ago in one unit', () => {
  const min = 60_000;
  expect(ago(20_000)).toBe('just now');
  expect(ago(5 * min)).toBe('5m ago');
  expect(ago(3 * 60 * min)).toBe('3h ago');
  expect(ago(26 * 60 * min)).toBe('1d ago');
  expect(ago(-5)).toBe('just now');
});
