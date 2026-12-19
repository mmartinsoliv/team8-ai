/** Lowest first. The order that picks the screen (`modeOf`, workflow.ts), so a label never contradicts it. */
const RANKED = ['solo', 'subagents', 'workflow', 'teammates'] as const;
export type SessionMode = (typeof RANKED)[number];

/** Things that have happened in a session. None can un-happen, so a mode never moves down. */
export interface ModeEvidence {
  /** The team's roster, the lead included. */
  members: number;
  /** Teammates that left files behind, whether or not the roster still names them. */
  teammates: number;
  workflow: boolean;
  subagents: number;
}

export function observedModeOf(e: ModeEvidence): SessionMode {
  if (e.members >= 2 || e.teammates > 0) return 'teammates';
  if (e.workflow) return 'workflow';
  return e.subagents > 0 ? 'subagents' : 'solo';
}

export function higherMode(a: SessionMode, b: SessionMode | undefined): SessionMode {
  return b !== undefined && RANKED.indexOf(b) > RANKED.indexOf(a) ? b : a;
}
