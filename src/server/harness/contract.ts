import type { PastSession, SessionRow } from '../../shared/domain';
import type { HarnessInfo } from '../../shared/harness';

export interface LiveListing {
  rows: SessionRow[];
  /** Sessions running now. More than `rows` when one is headless, which gets no row. */
  running: number;
}

/**
 * What the server asks of a coding agent it can show. Opening a session, hooks
 * and controls join as each moves behind an adapter (#4, #5, #6).
 */
export interface Harness {
  readonly info: HarnessInfo;
  /** `current` is the session key or the team name on screen; its row is flagged. */
  listLive(current: string): Promise<LiveListing>;
  /** Sessions running now, leaving out `except`: one that is ending still looks alive. */
  running(except?: string): Promise<number>;
  /** Ended sessions, newest first. */
  listPast(): Promise<PastSession[]>;
}
