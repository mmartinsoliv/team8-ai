import type { NeedsYouItem } from '../../shared/domain';
import type { PermitOutcome } from '../control/permits';

export type HookRoute = 'hook' | 'statusline' | 'substatus';

/** What a hook reported, in no harness's own words. */
export type HookKind = 'permission' | 'prompt' | 'session-end' | 'tool-done' | 'other';

export interface HookEvent {
  route: 'hook';
  kind: HookKind;
  /** The harness's own name for the event, kept for the log. */
  name: string;
  agent: string;
  /** True when the harness named an agent of its own, that is, it is not the session's lead. */
  scoped: boolean;
  session?: string;
  tool?: string;
  input?: unknown;
  text?: string;
  /** Where the harness wrote the session's history, when the hook says. */
  transcript?: string;
  /** How long the hook will wait for an answer, in ms, when it says. */
  timeoutMs?: number;
}

export interface StatuslineEvent {
  route: 'statusline';
  agent: string;
  totalCostUsd?: number;
  contextTokens?: number;
  contextWindow?: number;
  branch?: string;
  fiveHourPct?: number;
  sevenDayPct?: number;
  resetsAt?: string;
}

export interface SubstatusRow {
  agent: string;
  tokenCount?: number;
  contextWindowSize?: number;
  status?: string;
  model?: string;
}
export interface SubstatusEvent { route: 'substatus'; rows: SubstatusRow[] }

export type HookInput = HookEvent | StatuslineEvent | SubstatusEvent;

/** What the console answers a hook with. The translator spells it the way the harness reads it. */
export type HookReply =
  | { kind: 'none' }
  | { kind: 'permission'; outcome: PermitOutcome }
  | { kind: 'reminder'; text: string };

export interface HookTranslator {
  /**
   * A payload as a normalised event, or undefined when it is not this
   * harness's (the caller then answers `{}` and stores nothing). Never throws.
   */
  translate(route: HookRoute, payload: unknown, leadName: string): HookInput | undefined;
  /** The body the harness expects back for `request`. */
  answer(request: HookEvent, reply: HookReply): unknown;
  /** Why an agent is asking: what it wrote before an AskUserQuestion, read from its history. */
  askContext?(transcript: string): Promise<NeedsYouItem['context'] | undefined>;
}
