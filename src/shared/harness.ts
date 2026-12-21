export const HARNESS_IDS = ['claude', 'codex', 'cursor'] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];

/** What a harness can do or report. A view asks this, never which harness it is. */
export interface Capabilities {
  teams: boolean;
  workflows: boolean;
  messaging: boolean;
  approvals: boolean;
  tasks: boolean;
  tokenUsage: boolean;
  cost: boolean;
  exactTimestamps: boolean;
  brief: boolean;
}

/** What Claude Code supports: the set the browser assumes when the frame names no harness. */
export const CLAUDE_CAPABILITIES: Capabilities = {
  teams: true, workflows: true, messaging: true, approvals: true, tasks: true,
  tokenUsage: true, cost: true, exactTimestamps: true, brief: true,
};

export interface HarnessInfo {
  id: HarnessId;
  label: string;
  capabilities: Capabilities;
}

// Letters, digits, `-` and `_` are all a route segment may hold (SAFE_SEGMENT,
// http.ts), and a session id holds no double underscore.
const SEPARATOR = '__';

/** What `/s/<key>` and the select route take. Claude Code's is the bare id, as it always was. */
export function sessionKey(harness: HarnessId, id: string): string {
  return harness === 'claude' ? id : `${harness}${SEPARATOR}${id}`;
}

export function parseSessionKey(key: string): { harness: HarnessId; id: string } {
  const at = key.indexOf(SEPARATOR);
  const harness = HARNESS_IDS.find((h) => h !== 'claude' && h === key.slice(0, at));
  const id = key.slice(at + SEPARATOR.length);
  return at > 0 && harness && id !== '' ? { harness, id } : { harness: 'claude', id: key };
}
