import { createContext, useContext } from 'react';
import type { HarnessInfo } from '../../shared/harness';

/**
 * The harnesses the server has adapters for, off the frame. A context because
 * the label is drawn on rows under three different shells, none of which has
 * another use for it.
 */
export const HarnessesContext = createContext<readonly HarnessInfo[]>([]);

export function useHarnesses(): readonly HarnessInfo[] {
  return useContext(HarnessesContext);
}
