import { afterEach, expect, it, vi } from 'vitest';
import type { ServerResponse } from 'node:http';
import { createStream } from './stream';

const client = () => {
  const res = { writeHead: vi.fn(), write: vi.fn(), end: vi.fn(), on: vi.fn() };
  return { res, as: res as unknown as ServerResponse };
};
const state = (teamName: string) => ({ teamName }) as unknown as Parameters<typeof createStream>[0] extends () => infer S ? S : never;

afterEach(() => vi.useRealTimers());

it('hands a released client to another hub on its open socket, with that hub\'s snapshot', () => {
  vi.useFakeTimers();
  const a = createStream(() => state('alpha'), 10);
  const b = createStream(() => state('beta'), 10);
  const tagged = client();
  const bare = client();
  a.subscribe(tagged.as, { session: 'other-session', tab: 't1' });
  a.subscribe(bare.as);
  expect(a.clients).toBe(2);

  const released = a.release((who) => who.session === undefined);
  expect(released.map((r) => r.who)).toEqual([{ session: 'other-session', tab: 't1' }]);
  expect(a.clients).toBe(1);

  b.adopt(released[0].res, released[0].who);
  expect(b.clients).toBe(1);
  // No second set of headers: the socket already has them from `a`.
  expect(tagged.res.writeHead).toHaveBeenCalledTimes(1);
  expect(tagged.res.write).toHaveBeenLastCalledWith(expect.stringContaining('event: snapshot\ndata: {"teamName":"beta"}'));

  a.publish();
  vi.advanceTimersByTime(20);
  expect(bare.res.write).toHaveBeenLastCalledWith(expect.stringContaining('"teamName":"alpha"'));
  expect(tagged.res.write).toHaveBeenCalledTimes(2);
  a.close();
  b.close();
});

it('retags the one client a tab id names, and says when there is none', () => {
  const hub = createStream(() => state('alpha'), 10);
  const one = client();
  const two = client();
  hub.subscribe(one.as, { session: 'a', tab: 't1' });
  hub.subscribe(two.as, { session: 'a', tab: 't2' });
  expect(hub.retag('t1', 'b')).toBe(true);
  expect(hub.retag('nobody', 'b')).toBe(false);
  expect(hub.release((who) => who.session === 'b').map((r) => r.who)).toEqual([{ session: 'a', tab: 't2' }]);
  hub.close();
});

it('retags every client a tab id names, so a duplicate is never left behind', () => {
  const hub = createStream(() => state('alpha'), 10);
  hub.subscribe(client().as, { session: 'a', tab: 't1' });
  hub.subscribe(client().as, { session: 'a', tab: 't1' });
  expect(hub.retag('t1', 'b')).toBe(true);
  expect(hub.release(() => false).map((r) => r.who.session)).toEqual(['b', 'b']);
  hub.close();
});

it('does not count a socket that died before it was subscribed or adopted', () => {
  const hub = createStream(() => state('alpha'), 10);
  const dead = client();
  Object.assign(dead.res, { destroyed: true });
  hub.subscribe(dead.as, { session: 'a', tab: 't1' });
  expect(hub.clients).toBe(0);
  hub.adopt(dead.as, { session: 'a', tab: 't1' });
  expect(hub.clients).toBe(0);
  expect(dead.res.write).not.toHaveBeenCalled();
  hub.close();
});
