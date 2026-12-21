import { createContext, useContext } from 'react';
import { CLAUDE_CAPABILITIES, type Capabilities, type HarnessId, type HarnessInfo } from '../../shared/harness';

/** The capabilities of the session on screen. A view asks this, never which harness it is. */
export const CapabilitiesContext = createContext<Capabilities>(CLAUDE_CAPABILITIES);

export function useCapabilities(): Capabilities {
  return useContext(CapabilitiesContext);
}

/**
 * What the frame says the session on screen supports. No harness on screen, or
 * one the frame does not list, reads as Claude Code, so the browser draws what
 * it drew before there were capabilities.
 */
export function capabilitiesOf(harnesses: readonly HarnessInfo[] | undefined, harness: HarnessId | undefined): Capabilities {
  return harnesses?.find((h) => h.id === harness)?.capabilities ?? CLAUDE_CAPABILITIES;
}
