import { createContext, useContext } from 'react';

/** `gone`: the server knows no such session. `failed`: anything else, a switch already running included. */
export type SwitchOutcome = 'ok' | 'gone' | 'failed';

/**
 * The one way this tab moves to another session, and the way to the page that
 * lists them all. A context for the reason WatchContext is one: the picker and
 * the header sit under two different shells that have no use for either.
 */
export interface SwitchState {
  switchTo(id: string): Promise<SwitchOutcome>;
  openSessions(): void;
}

// Inert outside a Provider, for components rendered standalone in tests.
export const SwitchContext = createContext<SwitchState>({
  switchTo: () => Promise.resolve('failed'),
  openSessions: () => {},
});

export function useSwitch(): SwitchState {
  return useContext(SwitchContext);
}
