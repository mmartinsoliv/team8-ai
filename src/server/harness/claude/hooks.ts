import { readAskContext } from './ask-context';
import type { HookEvent, HookInput, HookKind, HookReply, HookRoute, HookTranslator, SubstatusRow } from '../hooks';

type Bag = Record<string, unknown>;

const bagOf = (v: unknown): Bag => (v !== null && typeof v === 'object' ? (v as Bag) : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const SUBAGENT_ID = /^a(.+)-[0-9a-f]{16}$/;

export function agentNameFrom(raw: unknown, leadName = 'team-lead'): string {
  const id = str(raw);
  if (!id) return leadName;
  const at = id.indexOf('@');
  if (at > 0) return id.slice(0, at);
  const m = SUBAGENT_ID.exec(id);
  return m ? m[1] : id;
}

/**
 * A payload that belongs to another harness. Cursor's CLI loads
 * ~/.claude/settings.json hooks and enabled Claude Code plugins, so a Cursor
 * event can reach this route; every Cursor payload carries `cursor_version`.
 * The hook the installer writes for another harness names itself in `harness`.
 */
export function isForeign(b: Bag): boolean {
  if (typeof b.cursor_version === 'string') return true;
  const harness = str(b.harness);
  return harness !== undefined && harness !== 'claude';
}

// The statusline rate-limit and context-window shapes are not pinned by the
// contract, so both readers below are tolerant: a bare number, or an object
// carrying any of the observed key spellings.
function pctOf(raw: unknown): number | undefined {
  const n = num(raw);
  if (n !== undefined) return n;
  const b = bagOf(raw);
  return num(b.used_pct) ?? num(b.utilization) ?? num(b.percent);
}

function resetOf(raw: unknown): string | undefined {
  const b = bagOf(raw);
  return str(b.resets_at) ?? str(b.reset_at) ?? str(b.resetsAt);
}

const KINDS: Record<string, HookKind> = {
  PermissionRequest: 'permission',
  UserPromptSubmit: 'prompt',
  SessionEnd: 'session-end',
  PostToolUse: 'tool-done',
};

function translateHook(b: Bag, leadName: string): HookEvent {
  const name = str(b.hook_event_name) ?? '';
  return {
    route: 'hook',
    kind: KINDS[name] ?? 'other',
    name,
    agent: agentNameFrom(b.agent_id, leadName),
    scoped: !!str(b.agent_id),
    session: str(b.session_id),
    tool: str(b.tool_name),
    input: b.tool_input,
    text: str(b.message) ?? str(b.prompt),
    transcript: str(b.transcript_path),
    timeoutMs: num(b.timeout),
  };
}

export const claudeHooks: HookTranslator = {
  translate(route: HookRoute, payload: unknown, leadName: string): HookInput | undefined {
    const b = bagOf(payload);
    if (isForeign(b)) return undefined;
    if (route === 'hook') return translateHook(b, leadName);
    if (route === 'statusline') {
      const cost = bagOf(b.cost);
      const window = bagOf(b.context_window);
      const limits = bagOf(b.rate_limits);
      return {
        route: 'statusline',
        agent: agentNameFrom(b.agent_id, leadName),
        totalCostUsd: num(cost.total_cost_usd),
        contextTokens: num(window.used_tokens) ?? num(window.input_tokens),
        contextWindow: num(window.max_tokens) ?? num(window.context_window_size),
        branch: str(b.gitBranch) ?? str(b.branch),
        fiveHourPct: pctOf(limits.five_hour),
        sevenDayPct: pctOf(limits.seven_day),
        resetsAt: resetOf(limits.five_hour),
      };
    }
    const rows: SubstatusRow[] = [];
    for (const raw of Array.isArray(b.tasks) ? b.tasks : []) {
      const t = bagOf(raw);
      // SCOPE RULE: agent teams only. subagentStatusLine reports a row for
      // EVERY subagent, including Agent-tool subagents and workflow
      // fan-outs. Only in_process_teammate rows are team members — a row
      // with no `type` at all is dropped, not treated as a teammate.
      if (str(t.type) !== 'in_process_teammate') continue;
      rows.push({
        agent: agentNameFrom(t.agentId ?? t.agent_id ?? t.name, leadName),
        tokenCount: num(t.tokenCount),
        contextWindowSize: num(t.contextWindowSize),
        status: str(t.status),
        model: str(t.model),
      });
    }
    return { route: 'substatus', rows };
  },

  answer(_request: HookEvent, reply: HookReply): unknown {
    if (reply.kind === 'reminder') {
      return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: reply.text } };
    }
    if (reply.kind !== 'permission' || reply.outcome.decision === 'withdrawn') return {};
    const { outcome } = reply;
    return {
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision:
          outcome.decision === 'allow'
            ? { behavior: 'allow', ...(outcome.updatedInput ? { updatedInput: outcome.updatedInput } : {}) }
            : { behavior: 'deny', message: outcome.reason ?? '' },
      },
    };
  },

  askContext: (transcript) => readAskContext(transcript),
};
