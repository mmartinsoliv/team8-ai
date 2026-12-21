import type { DecidedMode, PastSession, SessionRow } from '../../shared/domain';
import type { HarnessInfo } from '../../shared/harness';
import type { SessionMode } from '../../shared/session-mode';
import type { Store } from '../store';
import type { HookTranslator } from './hooks';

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
 * Where a feed writes, and what the target's log already holds: a deleted task is found by comparing.
 * A transcript record needs `uuid` and `timestamp`, or nothing is drawn for it.
 */
export type EventSink = Pick<Store, 'append' | 'replay'>;

/**
 * Where a feed stopped reading. Only the adapter that made it knows what is inside.
 * It covers only what was in the sink when `close()` returned: a read still in
 * flight is fenced off by the caller, so counting it would lose its records.
 */
export type ResumeMarker = unknown;

export interface OpenOptions {
  /** What the last feed of this same target left on close. Its events must still be in the log. */
  marker?: ResumeMarker;
  /**
   * The target turned out to be another one: a team formed after the start, or
   * the real lead of a re-keyed team. Without `team`, only the session changes.
   */
  onTarget?(changed: { team?: string; session: string }): void;
}

export interface Feed {
  /** Reads the history; resolves when it is in the sink. */
  load(): Promise<void>;
  /**
   * Reads that agent now: a hook is proof it just did something. Resolves once
   * that read, and any already running, is in the sink. An unknown agent is a no-op.
   */
  activity(agent: string): Promise<void>;
  /**
   * Stops. Work in flight may still write, so a caller that moves on fences its
   * sink. `load` and `activity` still resolve afterwards, and read nothing new.
   */
  close(): ResumeMarker;
}

/** What the server asks of a coding agent it can show: its hooks, its messaging and its resume command included. */
export interface Harness {
  readonly info: HarnessInfo;
  /** Reads this harness's hooks and answers them in its own words. */
  readonly hooks: HookTranslator;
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
  /**
   * Follows `target`, waiting for its files when it is not `known` yet. Without
   * a target, waits for the first team formed from now on; an adapter without
   * teams shows nothing.
   */
  open(target: SessionTarget | undefined, sink: EventSink, options?: OpenOptions): Feed;
  /** A run's script. `known` are the runs already shown: `runId` comes from the browser. */
  workflowScript?(session: string, runId: string, known: ReadonlySet<string>): Promise<WorkflowScript | null>;
  /** Present exactly when `capabilities.messaging` is true: writes to a teammate's inbox. */
  readonly messaging?: {
    send(team: string, to: string, message: { text: string; summary?: string; from?: string }): Promise<unknown>;
  };
  /** The command that resumes an ended session in the harness's own terminal; none when it has no such command. */
  resume?(row: PastSession): string;
}
