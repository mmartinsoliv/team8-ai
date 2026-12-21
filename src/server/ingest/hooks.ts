import type { Store, StoredEvent } from '../store';
import type { TaskPayload, TaskRemovedPayload } from '../project';
import { holdMsFor, type HeldPermit, type Permits } from '../control/permits';
import { logError } from '../log';
import type { HookEvent, HookTranslator } from '../harness/hooks';
import type { AskQuestion } from '../../shared/domain';

export const DEFAULT_PERMISSION_TIMEOUT_MS = 600_000;
// Executors left alone report progress only when they finish, so the card's
// fill sits at 0% for the whole task; one whose task hasn't moved this long is
// reminded after its next tool call, and at most this often.
export const PROGRESS_STALL_MS = 120_000;

export interface HookResponse {
  status: number;
  body: unknown;
}

export interface HookDeps {
  store: Store;
  permits: Permits;
  /** The translator for a route's harness value (none given: Claude Code); undefined for one nobody registered. */
  translatorFor: (harness: string | undefined) => HookTranslator | undefined;
  permissionTimeoutMs?: number;
  leadName?: string;
  readOnly?: boolean;
  /**
   * The lead's session id, read late: the console can start before any team
   * exists, so the ingest may only learn it once config.json lands.
   */
  leadSessionId?: () => string | undefined;
  /**
   * Read that agent's transcript now. A hook proves the agent just did
   * something, and the transcript is the one thing hooks never carry — so this
   * turns the push channel into a trigger for the pull one, instead of leaving
   * the line to an fs.watch event macOS drops under load.
   */
  onAgentActivity?: (agent: string) => void;
  /** A session ended, by its id. The console decides whether anything is left to watch. */
  onSessionEnd?: (sessionId: string) => void;
  /** The frame changed with no store append: a hold for a session this console is not showing came or went. */
  publish?: () => void;
}

export interface HookHandlers {
  hook(body: unknown, signal?: AbortSignal, harness?: string): Promise<HookResponse>;
  statusline(body: unknown, harness?: string): Promise<HookResponse>;
  substatus(body: unknown, harness?: string): Promise<HookResponse>;
}

export function stalledTask(events: StoredEvent[], agent: string, now: number): TaskPayload | undefined {
  const tasks = new Map<string, { task: TaskPayload; since: number }>();
  for (const ev of events) {
    if (ev.kind === 'task-removed') tasks.delete((ev.payload as TaskRemovedPayload).id);
    if (ev.kind !== 'task') continue;
    const task = ev.payload as TaskPayload;
    const prev = tasks.get(task.id);
    const moved =
      !prev || prev.task.status !== task.status || prev.task.metadata?.progress !== task.metadata?.progress;
    tasks.set(task.id, { task, since: moved ? ev.ts : prev.since });
  }
  for (const { task, since } of tasks.values()) {
    if (task.owner === agent && task.status === 'in_progress' && now - since >= PROGRESS_STALL_MS) return task;
  }
  return undefined;
}

export function createHookHandlers(deps: HookDeps): HookHandlers {
  const { store, permits } = deps;
  const leadName = deps.leadName ?? 'team-lead';
  const remindedAt = new Map<string, number>();
  // A foreign hold carries the lead's name too, so only its own session's
  // hooks — which reach here once that session is the lead — may settle it.
  const ownsHold = (p: HeldPermit, agent: string, sid: string | undefined) =>
    p.agent === agent && (p.session === undefined || p.session === sid);
  const touched = (agent: string) => {
    try {
      deps.onAgentActivity?.(agent);
    } catch (err) {
      logError('drain on hook', err); // never throw into the turn
    }
  };
  const NOTHING: HookResponse = { status: 200, body: {} };

  const questionsOf = (event: HookEvent): AskQuestion[] | undefined => {
    const input = event.input;
    const list =
      event.tool === 'AskUserQuestion' && input !== null && typeof input === 'object'
        ? (input as { questions?: unknown }).questions
        : undefined;
    return Array.isArray(list) ? (list as AskQuestion[]) : undefined;
  };

  /**
   * Holds a permission request until the operator decides or the hold expires.
   * `session` names a session the console is not showing: the card then rides
   * on the permit rather than this session's log, and index.ts surfaces it
   * once that session is on screen.
   */
  const holdPermission = async (
    translator: HookTranslator,
    event: HookEvent,
    signal: AbortSignal | undefined,
    session?: string,
  ): Promise<HookResponse> => {
    // Holding in read-only mode is the worst of both worlds: the card
    // renders with its buttons disabled, /api/permits 409s, and nobody can
    // resolve it, so the agent stalls for the full auto-deny window.
    // Answering with no decision hands the prompt back to the harness.
    if (deps.readOnly) return NOTHING;

    const timeoutMs = event.timeoutMs ?? deps.permissionTimeoutMs ?? DEFAULT_PERMISSION_TIMEOUT_MS;
    const questions = questionsOf(event);
    // Only a question with a history awaits here, so every other hold
    // still lands its card before hook() first yields.
    const context = questions && event.transcript ? await translator.askContext?.(event.transcript) : undefined;
    const card = {
      kind: 'permission' as const,
      agent: event.agent,
      reason: 'permission',
      detail: questions
        ? `AskUserQuestion — ${questions.length} question(s) for you`
        : `${event.tool ?? 'unknown'} — awaiting your decision`,
      expiresAt: Date.now() + holdMsFor(timeoutMs),
      ...(questions ? { questions } : {}),
      ...(context ? { context } : {}),
    };
    const held = permits.hold(event.agent, event.tool ?? 'unknown', event.input, timeoutMs, session ? { session, card } : undefined);
    if (session) deps.publish?.();
    else store.append('needsyou', { id: held.id, ...card }, event.agent);

    // The hook's curl being killed (interrupt, a terminal-side answer, a
    // dying session) closes the request while the hold is still up.
    const onGone = () => permits.withdraw(held.id);
    signal?.addEventListener('abort', onGone, { once: true });
    if (signal?.aborted) onGone();
    const decided = await held.promise;
    signal?.removeEventListener('abort', onGone);
    if (session) deps.publish?.();
    else store.append('needsyou-resolved', { id: held.id }, event.agent);
    return { status: 200, body: translator.answer(event, { kind: 'permission', outcome: decided }) };
  };

  return {
    async hook(body, signal, harness) {
      // A thrown error or a hang here is a 10-minute stall of the agent's turn,
      // so every path returns 200 and nothing escapes this try.
      try {
        const translator = deps.translatorFor(harness);
        const event = translator?.translate('hook', body, leadName);
        if (!translator || !event || event.route !== 'hook') return NOTHING;
        const { agent, tool, session: sid } = event;
        const lead = deps.leadSessionId?.();
        // Hooks are user-scope, so every session on the machine posts here. A
        // hook with no agent of its own is either the lead's or a foreign
        // session's own lead-shaped hooks — only the former belongs to this
        // console. Teammates always carry an agent.
        const foreign = !event.scoped && !!lead && !!sid && sid !== lead;
        // The band in plugin/hooks/team8-ai.tsx calls TaskList every 5s from the lead's process,
        // so these are not the lead working and would fill the hook retention in minutes.
        if (tool === 'TaskList' && !event.scoped) return NOTHING;
        // A foreign session's permission request is the one hook the console
        // answers for a session it is not showing: held and tagged with that
        // session, and kept off this session's log, so its card surfaces when
        // the operator switches there (see publish in index.ts).
        if (foreign && event.kind === 'permission') return holdPermission(translator, event, signal, sid);
        if (foreign && event.kind !== 'session-end') return NOTHING;
        store.append('hook', { event: event.name, agent, toolName: tool, text: event.text }, agent);
        if (event.kind === 'session-end' && sid) deps.onSessionEnd?.(sid);
        // Before the hold below, which can await the operator for ten minutes:
        // the history explaining why the agent is asking has to be on
        // screen while they decide.
        touched(agent);

        // A held permission request only clears when the console's own buttons
        // call permits.resolve(). If the operator answers the harness's native
        // terminal prompt instead — sitting right at the lead's keyboard rather
        // than the web UI — the tool still runs and a tool-done hook fires, but
        // our hold never hears about it and sits stuck until the auto-deny
        // timer. Treat "the tool already completed" as resolution regardless of
        // how it got answered.
        if (event.kind === 'tool-done') {
          for (const permit of permits.list()) {
            if (ownsHold(permit, agent, sid) && permit.toolName === tool) permits.resolve(permit.id, 'allow');
          }
          const now = Date.now();
          const stalled =
            event.scoped && !deps.readOnly && now - (remindedAt.get(agent) ?? -Infinity) >= PROGRESS_STALL_MS
              ? stalledTask(store.replay(), agent, now)
              : undefined;
          if (stalled) {
            remindedAt.set(agent, now);
            const progress = stalled.metadata?.progress ?? 0;
            return {
              status: 200,
              body: translator.answer(event, {
                kind: 'reminder',
                text: `team8-ai: Task ${stalled.id} has been at ${progress}% for over two minutes. If a step of your plan has landed since, TaskUpdate its metadata.progress to round(100 × steps done ÷ steps); otherwise carry on.`,
              }),
            };
          }
        }

        // A new prompt, or the session ending, means no call of this agent is
        // still waiting — it was answered in the terminal, interrupted, or its
        // process is gone — so its holds must not sit until the auto-deny.
        // The foreign-session filter above lets every session end through, and a
        // foreign one resolves to the lead's name, so it only counts here when
        // it is the lead's own session (or no lead is known yet).
        const sessionOver = event.kind === 'session-end' && (event.scoped || !lead || sid === lead);
        if (event.kind === 'prompt' || sessionOver) {
          for (const permit of permits.list()) if (ownsHold(permit, agent, sid)) permits.withdraw(permit.id);
        }

        if (event.kind !== 'permission') return NOTHING;
        return holdPermission(translator, event, signal);
      } catch (err) {
        logError('hook', err);
        return NOTHING;
      }
    },

    async statusline(body, harness) {
      try {
        const event = deps.translatorFor(harness)?.translate('statusline', body, leadName);
        if (event?.route === 'statusline') {
          const { route: _route, agent, ...fields } = event;
          store.append('statusline', fields, agent);
          touched(agent);
        }
      } catch (err) {
        logError('statusline hook', err); // never throw into the turn
      }
      return NOTHING;
    },

    async substatus(body, harness) {
      try {
        const event = deps.translatorFor(harness)?.translate('substatus', body, leadName);
        if (event?.route === 'substatus') {
          for (const row of event.rows) {
            store.append('substatus', row, row.agent);
            // The only push signal that names teammates on a contract this repo
            // has verified; the agent a /hook names for a teammate is not.
            touched(row.agent);
          }
        }
      } catch (err) {
        logError('substatus hook', err); // never throw into the turn
      }
      return NOTHING;
    },
  };
}
