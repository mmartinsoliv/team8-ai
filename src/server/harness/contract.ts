import type { DecidedMode, PastSession, SessionRow } from '../../shared/domain';
import type { HarnessInfo } from '../../shared/harness';
import type { SessionMode } from '../../shared/session-mode';

/** What a session opens as. Every session id here is a session key. */
export interface SessionTarget {
  /** Names its log and its resume marker: the team's name, or the session key without one. */
  key: string;
  team?: string;
  /** The lead. A re-keyed team's config names a session with no files; '' when nothing names one. */
  session: string;
  /** Whose own files give a read-only tab its name, branch and mode. */
  about: string;
  /** The team's roster, 1 without a team. */
  members: number;
  /** False when nothing on disk belongs to it. */
  known: boolean;
}

/** What the header says of a session when no hook has reported it. */
export interface TargetFacts {
  sessionName?: string;
  branch?: string;
  observedMode?: SessionMode;
  plannedMode?: DecidedMode;
}

export type TeamTarget = { target: SessionTarget } | { missing: string };

/** One read of the harness's files, which answers several questions without reading them again. */
export interface Look {
  resolve(key: string): Promise<SessionTarget>;
  /** A team picked by name, or why it cannot be opened. */
  resolveTeam(name: string): Promise<TeamTarget>;
  /** The team `auto` shows now: `current` while it still counts, or the best live one. */
  preferred(current: string): Promise<SessionTarget | undefined>;
  facts(session: string, members: number): Promise<TargetFacts>;
}

export interface LiveListing {
  rows: SessionRow[];
  /** Sessions running now. More than `rows` when one is headless, which gets no row. */
  running: number;
  /** The read these rows came from, so a follower tick reads the files once. */
  look: Look;
}

export interface WorkflowScript { source: 'as-executed' | 'snapshot'; path: string; script: string }

/**
 * What the server asks of a coding agent it can show. Hooks and controls join
 * as each moves behind an adapter (#5, #6).
 */
export interface Harness {
  readonly info: HarnessInfo;
  /** `current` is the session key or the team name on screen; its row is flagged. */
  listLive(current: string): Promise<LiveListing>;
  /** Sessions running now, leaving out `except`: one that is ending still looks alive. */
  running(except?: string): Promise<number>;
  /** Ended sessions, newest first. */
  listPast(): Promise<PastSession[]>;
  /** A fresh read, made when the first question is asked. */
  look(): Look;
  /** What a console shows at start. A named team comes first, and may not be written yet. */
  initial(asked: { team?: string; session?: string }): Promise<SessionTarget | undefined>;
  /** A run's script. `known` are the runs already shown: `runId` comes from the browser. */
  workflowScript?(session: string, runId: string, known: ReadonlySet<string>): Promise<WorkflowScript | null>;
}
