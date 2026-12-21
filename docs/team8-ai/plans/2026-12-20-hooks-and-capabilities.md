# Hooks and capabilities behind the adapter Implementation Plan

> **For agentic workers:** this plan is executed by agents that `team8-ai:run` dispatches from the shared task list. Read your own task section. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hooks and approvals go through the adapter, and the browser draws its tabs and controls from the session's capabilities, with no change a Claude Code user can see.

**Architecture:** `Harness` gains `hooks` (a translator: payload → normalised event, outcome → the harness's reply) plus `messaging` and `resume`. The ingest keeps only what is not about a harness, the browser reads capabilities through one hook off fields the frame already carries, and a boundary test keeps Claude Code's files and fields inside the adapter.

**Tech Stack:** TypeScript (Node 22), React 19, vitest, Vite. Server on 127.0.0.1:4823 (never touch it).

**Spec:** `docs/team8-ai/specs/2026-12-20-hooks-and-capabilities-design.md`

## Global Constraints

- A Claude Code session looks and behaves exactly as today. Existing tests pass unchanged, except for an import, a constructor argument or the hook URL.
- A hook whose payload names no harness is Claude Code's: hooks installed before this change keep working. The route takes the harness as the query value `harness` (`/hook?harness=claude`).
- Every hook path answers status 200 and never throws into the agent's turn; a hook that finds no console still exits 0. Read-only mode answers `{}` to a permission request.
- A payload that shows it came from another harness is dropped on the Claude route (answered `{}`, nothing stored).
- No code outside `src/server/harness/**` names Claude Code's directories or payload fields, except the named allowlist in Task 7: `src/server/measure/**`, `src/server/setup.ts`, `src/server/lifecycle.ts`, `src/server/build-info.ts`, the `--claude-home` handling in `src/server/index.ts`, and `src/hooks/**` (the plugin's own hook scripts).
- No process is started to write a brief for a session whose harness lacks the `brief` capability.
- `plugin/dist` is rebuilt by `npm ci`: restore it with `git checkout -- plugin/dist`, never commit it, never bump the plugin version.
- Commit by path (message first, paths after `--`). Never `git add -A`.
- Public repository: no personal data, paths of a real home folder or tokens in code, tests or fixtures.

---

## File Structure

New:
- `src/server/harness/hooks.ts` — the normalised hook types and the `HookTranslator` interface.
- `src/server/harness/claude/hooks.ts` (+ `.test.ts`) — Claude Code's translator: payload fields in, `hookSpecificOutput` out, foreign-payload markers.
- `src/server/harness/claude/ask-context.ts` (+ `.test.ts`) — moved from `src/server/ingest/`.
- `src/server/harness/claude/mailbox.ts` (+ `.test.ts`) — the teammate inbox writer, moved from `src/server/control/mailbox.ts`.
- `src/server/atomic-write.ts` — `atomicWrite`, which `setup.ts` and `src/hooks/inbox-deliver.ts` also use and is not Claude-specific.
- `src/web/state/useCapabilities.ts` (+ test) — the capabilities of the session on screen.
- `src/server/harness/boundary.test.ts` — the boundary test.

Modified:
- `src/server/harness/contract.ts` — `Harness.hooks`, `Harness.messaging?`, `Harness.resume?`.
- `src/server/harness/contract.testkit.ts`, `fake.testkit.ts`, `fake-server.testkit.ts`, `registry.ts` (+ test) — hook cases, a fake translator, lookup by harness id.
- `src/server/ingest/hooks.ts` (+ tests), `src/server/http.ts` (+ tests), `src/server/index.ts` (+ wiring test).
- `src/server/setup.ts` (+ test), `plugin/hooks/hooks.json`, `plugin/settings.json` — `?harness=claude`.
- `src/shared/domain.ts` — `PastSession.resume?`.
- `src/web/views/sessions-list.ts`, `Sessions.tsx`, `App.tsx`, `Composer.tsx`, `Comms.tsx`, `QuestionModal.tsx`, `Overview.tsx`, `UsageSolo.tsx`, `UsageTeam.tsx`, `src/web/state/useTeamState.ts`, `src/web/test/state-fixture.ts` and their tests.

---

### Task 1: The hook contract and Claude Code's translator

**Files:**
- Create: `src/server/harness/hooks.ts`, `src/server/harness/claude/hooks.ts`, `src/server/harness/claude/hooks.test.ts`
- Modify: `src/server/harness/contract.ts`, `src/server/harness/claude/index.ts`, `src/server/harness/fake.testkit.ts`, `src/server/harness/contract.testkit.ts`, `src/server/harness/registry.ts`, `src/server/harness/registry.test.ts`
- Test: the files above.

**Interfaces:**
- Consumes: `PermitOutcome` from `src/server/control/permits.ts`.
- Produces: in `harness/hooks.ts`: `HookRoute`, `HookKind`, `HookEvent`, `StatuslineEvent`, `SubstatusEvent`, `HookInput`, `HookReply`, `HookTranslator`. `Harness.hooks: HookTranslator`. `claudeHooks: HookTranslator` and `agentNameFrom(raw, leadName?)` exported from `harness/claude/hooks.ts`. `Registry.translatorFor(harness: string | undefined): HookTranslator | undefined`.

- [ ] **Step 1: Write the contract types**

Create `src/server/harness/hooks.ts`:

```ts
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
```

- [ ] **Step 2: Write the failing translator tests**

Create `src/server/harness/claude/hooks.test.ts`. The first block pins `agentNameFrom` exactly as `src/server/ingest/hooks.test.ts` pins it today (copy those cases from the `agentNameFrom` describe there). Then:

```ts
import { describe, expect, it } from 'vitest';
import type { HookEvent } from '../hooks';
import { agentNameFrom, claudeHooks, isForeign } from './hooks';

const event = (payload: unknown): HookEvent => {
  const out = claudeHooks.translate('hook', payload, 'team-lead');
  if (!out || out.route !== 'hook') throw new Error('not a hook event');
  return out;
};

describe('translating a Claude Code hook', () => {
  it('reads a permission request', () => {
    expect(
      event({
        hook_event_name: 'PermissionRequest', session_id: 's1', agent_id: 'probe@team', tool_name: 'Bash',
        tool_input: { command: 'ls' }, transcript_path: '/t.jsonl', timeout: 30,
      }),
    ).toMatchObject({
      route: 'hook', kind: 'permission', name: 'PermissionRequest', agent: 'probe', scoped: true, session: 's1',
      tool: 'Bash', input: { command: 'ls' }, transcript: '/t.jsonl', timeoutMs: 30,
    });
  });

  it('names the lead when no agent is given, and says the event is not scoped', () => {
    expect(event({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'hi' })).toMatchObject({
      kind: 'prompt', agent: 'team-lead', scoped: false, text: 'hi',
    });
  });

  it.each([
    ['PostToolUse', 'tool-done'],
    ['SessionEnd', 'session-end'],
    ['PreToolUse', 'other'],
    ['', 'other'],
  ])('maps %s to %s', (name, kind) => {
    expect(event({ hook_event_name: name }).kind).toBe(kind);
  });

  it('prefers the message over the prompt as the text', () => {
    expect(event({ hook_event_name: 'Notification', message: 'm', prompt: 'p' }).text).toBe('m');
  });

  it('reads the statusline, tolerating both spellings of a rate limit', () => {
    expect(
      claudeHooks.translate(
        'statusline',
        {
          agent_id: 'aprobe-0123456789abcdef', cost: { total_cost_usd: 1.5 },
          context_window: { used_tokens: 10, max_tokens: 100 }, gitBranch: 'main',
          rate_limits: { five_hour: { used_pct: 40, resets_at: 'soon' }, seven_day: 7 },
        },
        'team-lead',
      ),
    ).toMatchObject({
      route: 'statusline', agent: 'probe',
      totalCostUsd: 1.5, contextTokens: 10, contextWindow: 100, branch: 'main', fiveHourPct: 40, sevenDayPct: 7, resetsAt: 'soon',
    });
  });

  it('keeps only teammates from the subagent status rows', () => {
    const out = claudeHooks.translate(
      'substatus',
      { tasks: [
        { type: 'in_process_teammate', name: 'probe', tokenCount: 5, status: 'running', model: 'm' },
        { type: 'local_agent', name: 'ignored' },
        { name: 'no type' },
      ] },
      'team-lead',
    );
    expect(out).toEqual({ route: 'substatus', rows: [{ agent: 'probe', tokenCount: 5, contextWindowSize: undefined, status: 'running', model: 'm' }] });
  });

  it('never throws on what is not a payload', () => {
    for (const junk of [null, undefined, 5, 'x', [], {}]) {
      for (const route of ['hook', 'statusline', 'substatus'] as const) {
        expect(() => claudeHooks.translate(route, junk, 'team-lead')).not.toThrow();
      }
    }
  });
});

describe('a payload from another harness', () => {
  it('is dropped, on every route', () => {
    for (const route of ['hook', 'statusline', 'substatus'] as const) {
      expect(claudeHooks.translate(route, { harness: 'cursor', hook_event_name: 'PermissionRequest' }, 'team-lead')).toBeUndefined();
    }
  });
  it('is told by a harness field that is not claude, and only by that', () => {
    expect(isForeign({ harness: 'codex' })).toBe(true);
    expect(isForeign({ harness: 'claude' })).toBe(false);
    expect(isForeign({ harness: 5 })).toBe(false);
    expect(isForeign({})).toBe(false);
  });
});

describe('answering a Claude Code hook', () => {
  const request = event({ hook_event_name: 'PermissionRequest' });
  it('allows, with the input the operator changed', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'allow', updatedInput: { a: 1 } } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput: { a: 1 } } },
    });
  });
  it('allows without a changed input', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'allow' } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  });
  it('denies with the reason, or an empty one', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'deny', reason: 'no' } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'no' } },
    });
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'deny' } })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: '' } },
    });
  });
  it('leaves the decision to the terminal when the call was withdrawn, and when there is nothing to say', () => {
    expect(claudeHooks.answer(request, { kind: 'permission', outcome: { decision: 'withdrawn' } })).toEqual({});
    expect(claudeHooks.answer(request, { kind: 'none' })).toEqual({});
  });
  it('adds a reminder as context after a tool call', () => {
    expect(claudeHooks.answer(request, { kind: 'reminder', text: 'hello' })).toEqual({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'hello' },
    });
  });
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `npx vitest run src/server/harness/claude/hooks.test.ts`
Expected: FAIL, `Cannot find module './hooks'`.

- [ ] **Step 4: Write Claude Code's translator**

Create `src/server/harness/claude/hooks.ts`. The field reading is lifted from `src/server/ingest/hooks.ts` (`agentNameFrom`, `pctOf`, `resetOf`, the statusline and substatus mapping); Task 2 deletes it there.

```ts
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
 * A payload that says it belongs to another harness. Cursor can load hooks
 * written for Claude Code, so one event may arrive by two routes; the hook
 * the installer writes for the other harness names itself in `harness`. The
 * Cursor hooks issue adds Cursor's own markers here once they are recorded.
 */
export function isForeign(b: Bag): boolean {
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
    scoped: str(b.agent_id) !== undefined,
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
};
```

- [ ] **Step 5: Run the translator tests**

Run: `npx vitest run src/server/harness/claude/hooks.test.ts`
Expected: PASS.

- [ ] **Step 6: Put `hooks` on the contract, the Claude adapter and the registry**

1. `src/server/harness/contract.ts`: `import type { HookTranslator } from './hooks';` and inside `Harness` (after `info`) add `/** Reads this harness's hooks and answers them in its own words. */ readonly hooks: HookTranslator;`. Update the comment above `Harness` ("Hooks and controls join as each moves behind an adapter (#5, #6)") to say hooks are here and messaging and resume join in the next task.
2. `src/server/harness/claude/index.ts`: `import { claudeHooks } from './hooks';` and add `hooks: claudeHooks,` right after `info: CLAUDE_INFO,`.
3. `src/server/harness/registry.ts`: in `Registry` add `/** The translator for a hook route's \`harness\` value; none given means Claude Code, so hooks installed before the value existed keep working. */ translatorFor(harness: string | undefined): HookTranslator | undefined;` (import the type), and in the returned object add `translatorFor: (harness) => harnesses.find((h) => h.info.id === (harness ?? 'claude'))?.hooks,`.
4. `src/server/harness/fake.testkit.ts`: add and use a fake translator (a Codex-shaped one, so the contract proves the interface is not Claude's):

```ts
import type { HookKind, HookTranslator } from './hooks';

const FAKE_KINDS: Record<string, HookKind> = { ask: 'permission', prompt: 'prompt', end: 'session-end', done: 'tool-done' };
const strOf = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** Not Claude Code's shape on purpose: `event`, `session`, `agent`, `tool`, `input`, `text`. */
export const fakeHooks: HookTranslator = {
  translate(route, payload, leadName) {
    const b = payload !== null && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const harness = strOf(b.harness);
    if (route !== 'hook' || (harness !== undefined && harness !== 'codex')) return undefined;
    const event = strOf(b.event) ?? '';
    const agent = strOf(b.agent);
    return {
      route: 'hook', kind: FAKE_KINDS[event] ?? 'other', name: event, agent: agent ?? leadName, scoped: agent !== undefined,
      session: strOf(b.session), tool: strOf(b.tool), input: b.input, text: strOf(b.text),
    };
  },
  answer: (_request, reply) => (reply.kind === 'permission' ? { verdict: reply.outcome.decision } : {}),
};
```

and `hooks: fakeHooks,` after `info` in the object `fakeHarness` returns. Export `fakeHooks` from `contract.testkit.ts` with the other re-exports.

- [ ] **Step 7: Add the hook cases to the contract suite**

In `src/server/harness/contract.testkit.ts`: add to `HarnessWorld` a `hookSamples: { permission: unknown; prompt: unknown; foreign: unknown }` with the comment "payloads in this harness's own shape; `foreign` is one that shows it belongs to another harness". Then inside `harnessContract`, after the last `it`, add:

```ts
    it('turns a permission request and a prompt into normalised events', () =>
      inWorld(async (w) => {
        expect(w.harness.hooks.translate('hook', w.hookSamples.permission, 'lead')).toMatchObject({ route: 'hook', kind: 'permission', agent: expect.any(String) });
        expect(w.harness.hooks.translate('hook', w.hookSamples.prompt, 'lead')).toMatchObject({ route: 'hook', kind: 'prompt' });
      }));

    it('answers allow and deny in different words, and never throws for the rest', () =>
      inWorld(async (w) => {
        const request = w.harness.hooks.translate('hook', w.hookSamples.permission, 'lead');
        if (!request || request.route !== 'hook') throw new Error('no request');
        const allow = w.harness.hooks.answer(request, { kind: 'permission', outcome: { decision: 'allow' } });
        const deny = w.harness.hooks.answer(request, { kind: 'permission', outcome: { decision: 'deny', reason: 'no' } });
        expect(JSON.stringify(allow)).not.toBe(JSON.stringify(deny));
        expect(() => w.harness.hooks.answer(request, { kind: 'permission', outcome: { decision: 'withdrawn' } })).not.toThrow();
        expect(() => w.harness.hooks.answer(request, { kind: 'none' })).not.toThrow();
      }));

    it('drops a payload that shows it belongs to another harness, and survives junk', () =>
      inWorld(async (w) => {
        expect(w.harness.hooks.translate('hook', w.hookSamples.foreign, 'lead')).toBeUndefined();
        for (const junk of [null, undefined, 5, 'x', [], {}]) {
          expect(() => w.harness.hooks.translate('hook', junk, 'lead')).not.toThrow();
        }
      }));
```

Give the two existing worlds their samples. In `src/server/harness/claude/index.test.ts` (the `world` function that returns the `HarnessWorld`), add:

```ts
hookSamples: {
  permission: { hook_event_name: 'PermissionRequest', session_id: 's1', tool_name: 'Bash', tool_input: { command: 'ls' } },
  prompt: { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'hi' },
  foreign: { hook_event_name: 'PermissionRequest', harness: 'cursor', session_id: 'x' },
},
```

and in `src/server/harness/registry.test.ts` (the fake adapter's world):

```ts
hookSamples: {
  permission: { event: 'ask', session: 's1', tool: 'Bash', input: { command: 'ls' } },
  prompt: { event: 'prompt', session: 's1', text: 'hi' },
  foreign: { event: 'ask', harness: 'cursor' },
},
```

Add one registry test next to the others:

```ts
it('finds the translator for a harness id, and Claude Code when none is named', () => {
  const codex = fakeHarness();
  const claude = { ...fakeHarness(), info: { ...fakeHarness().info, id: 'claude' as const } };
  const registry = createRegistry([codex, claude]);
  expect(registry.translatorFor('codex')).toBe(codex.hooks);
  expect(registry.translatorFor(undefined)).toBe(claude.hooks);
  expect(registry.translatorFor('cursor')).toBeUndefined();
});
```

- [ ] **Step 8: Run the harness tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness`
Expected: PASS, every earlier harness test untouched except the two worlds.

- [ ] **Step 9: Prove a test can fail**

Change `isForeign` to `return false;`, run `npx vitest run src/server/harness`, expect the foreign-payload cases to fail in the translator test and the contract; undo it. Change the `deny` branch of `answer` to `behavior: 'allow'`, expect the deny test and the contract case to fail; undo it.

- [ ] **Step 10: Commit**

```bash
git add src/server/harness/hooks.ts src/server/harness/claude/hooks.ts src/server/harness/claude/hooks.test.ts
git commit -m "feat(server): read and answer hooks through the adapter" -m "<body>" -m "<Co-Authored-By line>" -- src/server/harness/hooks.ts src/server/harness/claude/hooks.ts src/server/harness/claude/hooks.test.ts src/server/harness/contract.ts src/server/harness/claude/index.ts src/server/harness/claude/index.test.ts src/server/harness/registry.ts src/server/harness/registry.test.ts src/server/harness/fake.testkit.ts src/server/harness/contract.testkit.ts
```

### Task 2: A harness-neutral ingest

**Files:**
- Modify: `src/server/ingest/hooks.ts`, `src/server/ingest/hooks.test.ts`, `src/server/http.ts`, `src/server/http.test.ts`, `src/server/http.security.test.ts`, `src/server/index.ts`, `src/server/index.wiring.test.ts`
- Move: `src/server/ingest/ask-context.ts` and its test to `src/server/harness/claude/` (`git mv`)

**Interfaces:**
- Consumes: `HookTranslator`, `HookInput` (Task 1); `Registry.translatorFor` (Task 1).
- Produces: `createHookHandlers(deps: HookDeps)` where `HookDeps.translatorFor: (harness: string | undefined) => HookTranslator | undefined`; `HookHandlers.hook(body, signal?, harness?)`, `.statusline(body, harness?)`, `.substatus(body, harness?)`. `/hook?harness=<id>` routes (and the two others).

- [ ] **Step 1: Move the ask-context reader into the adapter**

```bash
git mv src/server/ingest/ask-context.ts src/server/harness/claude/ask-context.ts
git mv src/server/ingest/ask-context.test.ts src/server/harness/claude/ask-context.test.ts
```

Fix the two files' relative imports (they are one directory deeper: `../../shared/transcript` becomes `../../../shared/transcript`, and the same for any other `../` import). Then in `src/server/harness/claude/hooks.ts` add `import { readAskContext } from './ask-context';` and, as the last property of `claudeHooks`, `askContext: (transcript) => readAskContext(transcript),`. If `readAskContext` takes more than the path (a wait, a clock), keep its defaults and pass only the path; the type `HookTranslator.askContext` is `(transcript: string) => Promise<NeedsYouItem['context'] | undefined>`, so adjust the declared return type in `harness/hooks.ts` to whatever `readAskContext` returns if it differs.

Run: `npx vitest run src/server/harness/claude/ask-context.test.ts`
Expected: PASS (no behaviour change).

- [ ] **Step 2: A test kit for the ingest tests**

Create `src/server/ingest/hooks.testkit.ts`:

```ts
import { claudeHooks } from '../harness/claude/hooks';
import type { HookTranslator } from '../harness/hooks';

/** What a console with only the Claude Code adapter answers: no value means Claude Code. */
export const claudeOnly = (harness: string | undefined): HookTranslator | undefined =>
  harness === undefined || harness === 'claude' ? claudeHooks : undefined;
```

In `src/server/ingest/hooks.test.ts`, `src/server/http.test.ts` and `src/server/http.security.test.ts`, import it (`import { claudeOnly } from './ingest/hooks.testkit';` or `'./hooks.testkit'`) and give every `createHookHandlers({ ... })` call `translatorFor: claudeOnly`. In `hooks.test.ts` and `index.wiring.test.ts` take `agentNameFrom` from `'../harness/claude/hooks'` and `'./harness/claude/hooks'`, and delete the `describe('agentNameFrom', ...)` block from `hooks.test.ts` (Task 1 copied its cases into `claude/hooks.test.ts`).

- [ ] **Step 3: Write the new failing tests**

Append to `src/server/ingest/hooks.test.ts` (it already has `stubPermits`, `store`, `of`, `handlers`; reuse them as the neighbouring tests do):

```ts
import { fakeHooks } from '../harness/contract.testkit';

describe('which harness a hook belongs to', () => {
  const both = (harness: string | undefined) => (harness === 'codex' ? fakeHooks : claudeOnly(harness));
  const claudeBody = { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'hi' };

  it('takes a hook that names no harness for Claude Code', async () => {
    const h = createHookHandlers({ store, permits, translatorFor: both });
    await h.hook(claudeBody);
    expect(of(store.replay(), 'hook')).toHaveLength(1);
  });

  it('takes harness=claude for Claude Code too', async () => {
    const h = createHookHandlers({ store, permits, translatorFor: both });
    await h.hook(claudeBody, undefined, 'claude');
    expect(of(store.replay(), 'hook')).toHaveLength(1);
  });

  it('stores nothing, and answers 200 {}, for a harness nobody registered', async () => {
    const h = createHookHandlers({ store, permits, translatorFor: both });
    expect(await h.hook(claudeBody, undefined, 'cursor')).toEqual({ status: 200, body: {} });
    expect(await h.statusline({ cost: { total_cost_usd: 1 } }, 'cursor')).toEqual({ status: 200, body: {} });
    expect(await h.substatus({ tasks: [] }, 'cursor')).toEqual({ status: 200, body: {} });
    expect(store.replay()).toEqual([]);
  });

  it('drops a payload that shows it belongs to another harness on the Claude route', async () => {
    const h = createHookHandlers({ store, permits, translatorFor: both });
    expect(await h.hook({ ...claudeBody, harness: 'cursor' }, undefined, 'claude')).toEqual({ status: 200, body: {} });
    expect(await h.statusline({ harness: 'cursor', cost: { total_cost_usd: 1 } }, 'claude')).toEqual({ status: 200, body: {} });
    expect(store.replay()).toEqual([]);
  });

  it('answers a held permission request in the words of the harness that asked', async () => {
    const real = stubPermits();
    const h = createHookHandlers({ store, permits: real, translatorFor: both });
    const pending = h.hook({ event: 'ask', session: 's1', tool: 'Bash', input: { command: 'ls' } }, undefined, 'codex');
    await vi.waitFor(() => expect(real.list()).toHaveLength(1));
    real.resolve(real.list()[0].id, 'allow');
    expect(await pending).toEqual({ status: 200, body: { verdict: 'allow' } });
  });

  it('never throws into the agent when a translator does', async () => {
    const h = createHookHandlers({
      store,
      permits,
      translatorFor: () => ({ translate: () => { throw new Error('boom'); }, answer: () => ({}) }),
    });
    expect(await h.hook(claudeBody)).toEqual({ status: 200, body: {} });
    expect(await h.statusline({})).toEqual({ status: 200, body: {} });
    expect(await h.substatus({})).toEqual({ status: 200, body: {} });
  });
});
```

(`stubPermits()` in this file must support `list()` and `resolve()` for this test; if its `list` is a no-op stub, use the real `createPermits()` from `../control/permits` for the one test.)

Add `claudeHooks` to the file's imports from `'../harness/claude/hooks'`.

Run: `npx vitest run src/server/ingest/hooks.test.ts`
Expected: FAIL (`translatorFor` is not a dependency yet; type errors surface as failures).

- [ ] **Step 4: Make the ingest harness-neutral**

Edit `src/server/ingest/hooks.ts`:

1. Imports: remove `readAskContext`; add `import type { HookEvent, HookTranslator } from '../harness/hooks';`.
2. Delete `SUBAGENT_ID`, `agentNameFrom`, `pctOf`, `resetOf`, and the `Bag`, `bagOf`, `str`, `num` helpers (nothing outside this file reads them after the next edits; `stalledTask` does not use them).
3. `HookDeps` gains, first after `permits`: `/** The translator for a route's harness value (none given: Claude Code); undefined for one nobody registered. */ translatorFor: (harness: string | undefined) => HookTranslator | undefined;`.
4. `HookHandlers` becomes:

```ts
export interface HookHandlers {
  hook(body: unknown, signal?: AbortSignal, harness?: string): Promise<HookResponse>;
  statusline(body: unknown, harness?: string): Promise<HookResponse>;
  substatus(body: unknown, harness?: string): Promise<HookResponse>;
}
```

5. Replace `holdPermission` and the returned object (everything from `const holdPermission` to the end of `createHookHandlers`) with the code below. Keep the existing `touched`, `ownsHold` and `remindedAt` definitions above it, and the comments that explain each rule (copy them over; only the field reads change):

```ts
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
        // terminal prompt instead, the tool still runs and a tool-done hook
        // fires, but our hold never hears about it and sits stuck until the
        // auto-deny timer. Treat "the tool already completed" as resolution
        // regardless of how it got answered.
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
            // has verified; /hook's agent_id for teammates is not.
            touched(row.agent);
          }
        }
      } catch (err) {
        logError('substatus hook', err); // never throw into the turn
      }
      return NOTHING;
    },
  };
```

6. Keep `export const DEFAULT_PERMISSION_TIMEOUT_MS`, `PROGRESS_STALL_MS`, `stalledTask` and the `HookResponse` type as they are (`setup.ts` imports `DEFAULT_PERMISSION_TIMEOUT_MS`).

If a type error says the `statusline` payload no longer matches `StatuslinePayload` in `src/server/project.ts`, the fields are the same names (`totalCostUsd`, `contextTokens`, `contextWindow`, `branch`, `fiveHourPct`, `sevenDayPct`, `resetsAt`); fix the type import, not the data.

- [ ] **Step 5: Route the harness from the URL, and wire the registry**

`src/server/http.ts`: in the branch for `/hook`, `/statusline` and `/substatus` (the one that reads `readBody`), take `const harness = url.searchParams.get('harness') ?? undefined;` and pass it: `deps.hooks.hook(body, gone.signal, harness)`, `deps.hooks.statusline(body, harness)`, `deps.hooks.substatus(body, harness)`. Add to the neighbouring `http.test.ts` cases (it builds the handler with stub hooks; follow how the existing hook route tests do) one that POSTs `/hook?harness=codex` and asserts the stub saw `'codex'`, and one that POSTs `/hook` and asserts it saw `undefined`.

`src/server/index.ts`: in `createHookHandlers({ ... })` add `translatorFor: (harness) => registry.translatorFor(harness),` as its second property.

Add to `src/server/index.wiring.test.ts`, near the existing hook cases, a test that POSTs a Claude-shaped `UserPromptSubmit` to the real server three ways and counts the stored `hook` events on the frame or store each way: with no `harness`, with `?harness=claude` (both stored), and with `?harness=cursor` (not stored, status 200, body `{}`). Reuse that file's helpers for starting a server and reading what it stored; do not start a server on port 4823.

- [ ] **Step 6: Run the covering tests**

Run: `npx tsc --noEmit && npx vitest run src/server/ingest src/server/http.test.ts src/server/http.security.test.ts src/server/harness src/server/index.wiring.test.ts`
Expected: PASS. Every pre-existing hook, permission and wiring test passes with only the `translatorFor` argument added.

- [ ] **Step 7: Prove a test can fail**

In `ingest/hooks.ts` make `translatorFor`'s result ignored for harness `'cursor'` by replacing the `deps.translatorFor(harness)` in `hook` with `deps.translatorFor(undefined)`; expect "stores nothing … for a harness nobody registered" to fail; undo it. Delete the `foreign` check's `event.kind === 'permission'` clause and expect the foreign-session permission tests to fail; undo it.

- [ ] **Step 8: Commit**

```bash
git commit -m "refactor(server): read hooks through the adapter, not the Claude Code payload" -m "<body>" -m "<Co-Authored-By line>" -- src/server/ingest/hooks.ts src/server/ingest/hooks.testkit.ts src/server/ingest/hooks.test.ts src/server/harness/claude/ask-context.ts src/server/harness/claude/ask-context.test.ts src/server/harness/claude/hooks.ts src/server/harness/hooks.ts src/server/http.ts src/server/http.test.ts src/server/http.security.test.ts src/server/index.ts src/server/index.wiring.test.ts
```

(`git mv` already staged the two moved files; `hooks.testkit.ts` is new, so `git add src/server/ingest/hooks.testkit.ts` first.)

### Task 3: Installed hooks say which harness they belong to

**Files:**
- Modify: `src/server/setup.ts`, `src/server/setup.test.ts`, `plugin/hooks/hooks.json`, `plugin/settings.json`

**Interfaces:**
- Consumes: the route's `harness` query (Task 2).
- Produces: every console POST in both copies ends `/hook?harness=claude`, `/statusline?harness=claude`, `/substatus?harness=claude`.

- [ ] **Step 1: Write the failing tests**

In `src/server/setup.test.ts`, inside the describe that builds `block = hookBlock(4823)` (the one holding "points both status lines at their own endpoints"), add:

```ts
  it('says in every console POST that the hook belongs to Claude Code', () => {
    for (const event of HOOK_EVENTS) {
      expect((block.hooks[event] as HookEntry[])[0].hooks[0].command).toContain('http://127.0.0.1:4823/hook?harness=claude');
    }
    expect(block.statusLine.command).toContain('http://127.0.0.1:4823/statusline?harness=claude');
    expect(block.subagentStatusLine.command).toContain('http://127.0.0.1:4823/substatus?harness=claude');
  });
```

In the describe "the plugin's own hooks.json" add, after its first test:

```ts
  it('names the harness in every console POST, so the plugin copy and the installed copy agree', () => {
    const urls = JSON.stringify(shipped).match(/http:\/\/127\.0\.0\.1:4823\/[a-z]+(\?[a-z=]+)?/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url).toMatch(/\?harness=claude$/);
  });
```

and a new test next to it for the plugin's `settings.json`:

```ts
  it("names the harness in the plugin's own subagent status line", () => {
    const plugin = JSON.parse(readFileSync(new URL('../../plugin/settings.json', import.meta.url), 'utf8')) as {
      subagentStatusLine: { command: string };
    };
    expect(plugin.subagentStatusLine.command).toContain('/substatus?harness=claude');
  });
```

Add one test for an upgrade, in the describe that exercises installing over an existing `settings.json` (search the file for `removeHookBlock` or the install tests; follow how they build an `existing` settings object): a settings object holding the old, unmarked console hook (`'curl … http://127.0.0.1:4823/hook 2>/dev/null || … exit 0'` on every event, and `statusLine.command` ending `/statusline >/dev/null …`) is replaced by `mergeHookBlock` (use the exported merge function that install uses) with the marked block, leaving exactly one console entry per event and the user's own hooks untouched.

Run: `npx vitest run src/server/setup.test.ts`
Expected: FAIL on the three new "harness=claude" expectations; the upgrade test passes already or fails only on the marker.

- [ ] **Step 2: Mark the URLs**

`src/server/setup.ts`: in `post`, end the URL with `?harness=claude`: `...@- http://127.0.0.1:${port}/${route}?harness=claude >/dev/null 2>&1; printf ''`. In `observe`, `.../hook?harness=claude 2>/dev/null || OCTO_PORT=...`. Add above both, one comment: `// The harness is named in the URL: a hook with no name is Claude Code's too, so installs from before this still work.` Detection of an existing console entry (`CONSOLE_HOOK_COMMAND_URL`, `isConsoleStatusLine`) already matches both spellings (`/hook\b`, `/statusline`), so an old install is recognised and replaced; do not change them.

`plugin/hooks/hooks.json`: replace every `http://127.0.0.1:4823/hook` with `http://127.0.0.1:4823/hook?harness=claude` (ten places) — a plain find and replace on the file, nothing else. `plugin/settings.json`: `.../4823/substatus` becomes `.../4823/substatus?harness=claude`. Confirm with `grep -c 'harness=claude' plugin/hooks/hooks.json` (10) and that `grep -o '127.0.0.1:4823/[a-z?=]*' plugin/hooks/hooks.json | sort | uniq -c` shows only the marked form. The long description string at the top of `hooks.json` names no URL, so leave it.

- [ ] **Step 3: Run the tests**

Run: `npx tsc --noEmit && npx vitest run src/server/setup.test.ts src/server/lifecycle.test.ts`
Expected: PASS, including the existing `toContain('http://127.0.0.1:4823/hook')` cases, which the marked URL still contains.

- [ ] **Step 4: Prove a test can fail**

Take the `?harness=claude` off one entry in `plugin/hooks/hooks.json` and run `npx vitest run src/server/setup.test.ts`; expect the "names the harness in every console POST" test and the parity test to fail; undo it.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(setup): installed hooks say they belong to Claude Code" -m "<body>" -m "<Co-Authored-By line>" -- src/server/setup.ts src/server/setup.test.ts plugin/hooks/hooks.json plugin/settings.json
```

### Task 4: Messaging and the resume command behind the adapter

**Files:**
- Create: `src/server/atomic-write.ts`, `src/server/harness/claude/mailbox.ts`, `src/server/harness/claude/mailbox.test.ts`
- Delete: `src/server/control/mailbox.ts` and `mailbox.test.ts` (moved)
- Modify: `src/server/harness/contract.ts`, `harness/claude/index.ts`, `harness/fake.testkit.ts`, `harness/registry.ts`, `src/server/http.ts`, `src/server/index.ts`, `src/server/setup.ts`, `src/hooks/inbox-deliver.ts`, `src/shared/domain.ts`, `src/web/views/sessions-list.ts`, `src/web/views/Sessions.tsx` (and their tests)

**Interfaces:**
- Consumes: `Harness` (Task 1).
- Produces: `Harness.messaging?: { send(team: string, to: string, message: { text: string; summary?: string; from: string }): Promise<unknown> }`; `Harness.resume?(row: PastSession): string`; `PastSession.resume?: string`; `atomicWrite` from `src/server/atomic-write.ts`.

- [ ] **Step 1: Move the mailbox, keep the shared write where both sides can use it**

```bash
git mv src/server/control/mailbox.ts src/server/harness/claude/mailbox.ts
git mv src/server/control/mailbox.test.ts src/server/harness/claude/mailbox.test.ts
```

Create `src/server/atomic-write.ts` with the function `atomicWrite` exactly as it is in the moved `mailbox.ts` (it needs `fs`, `randomUUID` and `process.pid`), and delete it from `mailbox.ts`, which then imports it: `import { atomicWrite } from '../../atomic-write';`. Fix the moved files' relative imports (`../watch/jsonfile` becomes `../../watch/jsonfile`, `../../shared/...` becomes `../../../shared/...`). `src/server/setup.ts` and `src/hooks/inbox-deliver.ts` import `atomicWrite` from `./atomic-write` and `../server/atomic-write`. Keep `setTeamsRoot`, `getTeamsRoot` and `sendToInbox` unchanged in `mailbox.ts` (the module state stays; the adapter sets it, see Step 3). The two test files that call `setTeamsRoot` (`http.test.ts`, `http.security.test.ts`) import it from `./harness/claude/mailbox`.

Run: `npx tsc --noEmit && npx vitest run src/server/harness/claude/mailbox.test.ts`
Expected: PASS (no behaviour change; `tsc` will list the imports still to fix, fix them until clean).

- [ ] **Step 2: Write the failing tests**

Contract suite (`src/server/harness/contract.testkit.ts`, inside `harnessContract`):

```ts
    it('offers messaging exactly when it declares the capability', () =>
      inWorld(async (w) => {
        expect(w.harness.messaging !== undefined).toBe(w.harness.info.capabilities.messaging);
      }));
```

`src/server/harness/registry.test.ts`:

```ts
it('gives an ended session the resume command of the adapter that listed it, and none when the adapter has none', async () => {
  const withResume = { ...fakeHarness([], [pastRow({ id: 'codex__a' })]), resume: (row: PastSession) => `resume ${row.id}` };
  const without = { ...fakeHarness([], [pastRow({ id: 'codex__b', harness: 'codex' })]), info: { ...fakeHarness().info, id: 'cursor' as const } };
  const past = await createRegistry([withResume, without]).listPast();
  expect(past.find((r) => r.id === 'codex__a')?.resume).toBe('resume codex__a');
  expect(past.find((r) => r.id === 'codex__b')?.resume).toBeUndefined();
});
```

(import `PastSession` from `../../shared/domain` there if it is not already.)

`src/server/harness/claude/index.test.ts`:

```ts
it('builds the command that resumes an ended session from the folder it started in', () => {
  const claude = createClaudeHarness({ home: '/nowhere' });
  expect(claude.resume?.({ id: 'x', resumeFrom: "/code/it's here" } as PastSession)).toBe("cd '/code/it'\\''s here' && claude --resume x");
});

it('sends a teammate message through the mailbox it was built with', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-home-'));
  try {
    await fs.mkdir(path.join(home, 'teams', 'team-a'), { recursive: true });
    const claude = createClaudeHarness({ home });
    const { msgId } = (await claude.messaging!.send('team-a', 'probe', { text: 'hi' })) as { msgId: string };
    const inbox = JSON.parse(await fs.readFile(path.join(home, 'teams', 'team-a', 'inboxes', 'probe.json'), 'utf8'));
    expect(inbox[0]).toMatchObject({ text: 'hi', msg_id: msgId });
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});
```

`src/server/http.test.ts`: the teammate message route tests today rely on the module's teams root. Change the handler under test to take `messaging: () => ({ send: sendToInbox })` (import `sendToInbox` from `./harness/claude/mailbox`), keep every existing assertion, and add:

```ts
it('answers 409 unsupported when the session on screen has no messaging', async () => {
  // build the handler as the neighbouring tests do, but with messaging: () => undefined
  const res = await post('/api/agents/probe/message', { text: 'hi' });
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: 'unsupported' });
});
```

(follow the file's own helpers for building the server and posting; the route is the one that holds `action === 'message'`.)

Web: `src/web/views/sessions-list.test.ts` drops the `resumeCommand` import and test (the command's wording is the adapter's now). `src/web/views/Sessions.test.tsx`: the listing fixture gains `resume: "cd '/Users/dev/code/octo' && claude --resume p1"` (match the id the file uses) on the Claude rows; the two existing "copy resume" tests keep their assertions, now fed from `row.resume`. Add:

```tsx
it('draws no copy-resume button for an ended session whose harness gave no command', async () => {
  // render with one ended row that has no `resume`
  expect(screen.queryByRole('button', { name: 'copy resume' })).toBeNull();
});
```

Run: `npx vitest run src/server/harness src/server/http.test.ts src/web/views/Sessions.test.tsx src/web/views/sessions-list.test.ts`
Expected: FAIL (no `messaging`, `resume`, `PastSession.resume`).

- [ ] **Step 3: The contract, the Claude adapter, the registry**

`src/server/harness/contract.ts`, inside `Harness`, after `workflowScript?`:

```ts
  /** Present exactly when `capabilities.messaging` is true: writes to a teammate's inbox. */
  readonly messaging?: {
    send(team: string, to: string, message: { text: string; summary?: string; from?: string }): Promise<unknown>;
  };
  /** The command that resumes an ended session in the harness's own terminal; none when it has no such command. */
  resume?(row: PastSession): string;
```

`src/shared/domain.ts`, in `PastSession`, after `resumeFrom`: `/** What to type to resume it, as its harness spells it. Absent when the harness has no resume command. */ resume?: string;`.

`src/server/harness/claude/index.ts`: `import { sendToInbox, setTeamsRoot } from './mailbox';`, call `setTeamsRoot(roots.teams);` at the top of `createClaudeHarness` after `roots` is built (the mailbox writes under the same teams folder the adapter reads), and in the returned object add:

```ts
    messaging: { send: (team, to, message) => sendToInbox(team, to, message) },
    resume: (row) => `cd '${row.resumeFrom.replaceAll("'", `'\\''`)}' && claude --resume ${row.id}`,
```

`src/server/harness/registry.ts`: inside `listPast`'s per-adapter step, after each adapter's rows come back and before they are merged, annotate them: `rows.map((row) => { const resume = h.resume?.(row); return resume ? { ...row, resume } : row; })`. Keep the existing `withRepo` and sort. (If `listPast` uses `askAll` and flattens, do the mapping inside the `ask` callback so each adapter annotates its own rows.)

- [ ] **Step 4: The server asks the adapter, and the browser stops spelling a command**

`src/server/http.ts`: delete `import { sendToInbox } from './control/mailbox';`. Add to `HttpDeps`: `/** The messaging of the harness running the session on screen; none when it has none. */ messaging?: () => Harness['messaging'];` (import the `Harness` type from `./harness/contract`). The four `sendToInbox(team(), x, body)` calls become `messaging.send(team(), x, body)`, where each route first does:

```ts
const messaging = deps.messaging?.();
if (!messaging) {
  json(res, 409, { error: 'unsupported', message: 'this harness has no messaging' });
  return;
}
```

at the top of its branch (once per branch: the `message` action, the `respawn` action, the shutdown-style actions and the card-answer branch that sends to `card.agent`; if two of them share a branch, once is enough). Do this before any work the branch did that must not happen for an unsupported harness (reading the body is fine).

`src/server/index.ts`: delete `import { setTeamsRoot } from './control/mailbox';` and the `setTeamsRoot(path.join(cli.claudeHome, 'teams'));` line (the adapter does it now). Where `createHttpHandler({ ... })` is built add `messaging: () => registry.find(shown())?.messaging,` with `const shown = () => (currentTeam ? leadSessionId : currentSession) ?? '';` declared once above it (reuse that expression where the file already spells it, instead of a fourth copy, if it is a plain substitution).

`src/web/views/sessions-list.ts`: delete `resumeCommand`. `src/web/views/Sessions.tsx`: drop the `resumeCommand` import; the ended row's last cell draws `<CopyResume command={r.resume} />` only when `r.resume` is set, otherwise nothing (keep the layout of the row).

- [ ] **Step 5: Run the covering tests**

Run: `npx tsc --noEmit && npx vitest run src/server/harness src/server/http.test.ts src/server/http.security.test.ts src/server/index.wiring.test.ts src/server/setup.test.ts src/web/views`
Expected: PASS.

- [ ] **Step 6: Prove a test can fail**

Make `registry.listPast` skip the annotation: the registry resume test must fail. Make `http.ts` use `deps.messaging` but drop the `if (!messaging)` guard on the `message` route: the 409 test must fail. Undo both.

- [ ] **Step 7: Commit**

```bash
git add src/server/atomic-write.ts
git commit -m "refactor(server): send messages and build resume commands through the adapter" -m "<body>" -m "<Co-Authored-By line>" -- src/server/atomic-write.ts src/server/harness/claude/mailbox.ts src/server/harness/claude/mailbox.test.ts src/server/control src/server/harness/contract.ts src/server/harness/contract.testkit.ts src/server/harness/claude/index.ts src/server/harness/claude/index.test.ts src/server/harness/registry.ts src/server/harness/registry.test.ts src/server/http.ts src/server/http.test.ts src/server/http.security.test.ts src/server/index.ts src/server/setup.ts src/hooks/inbox-deliver.ts src/shared/domain.ts src/web/views/sessions-list.ts src/web/views/sessions-list.test.ts src/web/views/Sessions.tsx src/web/views/Sessions.test.tsx
```

(`git mv` already staged the moves; `src/server/control` in the pathspec records the deletion of the old files.)

### Task 5: The server obeys capabilities

**Files:**
- Modify: `src/server/brief.ts`, `src/server/brief.test.ts`, `src/server/index.ts`, `src/server/http.ts`, `src/server/index.wiring.test.ts`, `src/server/http.test.ts`

**Interfaces:**
- Consumes: `Harness.info.capabilities` (Task 4's `shown()` in `index.ts`).
- Produces: `createBriefs({ ..., enabled?: () => boolean })`; `HttpDeps.briefEnabled?: () => boolean`; no brief is observed, generated or shown for a session whose harness lacks `brief`; the brief route answers 409 `{ error: 'unsupported' }` for it.

- [ ] **Step 1: Write the failing tests**

`src/server/brief.test.ts` (it already mocks `execFile`; reuse its `INPUT`/agents fixtures and `execFileMock`; follow the neighbouring tests for how they build input and call `observe`/`generate`):

```ts
describe('when the session has no brief', () => {
  it('starts no process, writes nothing and shows nothing', async () => {
    execFileMock.mockClear();
    const run = vi.fn();
    const briefs = createBriefs({ publish: vi.fn(), run, minGapMs: 0, enabled: () => false });
    briefs.observe(INPUT, true);
    await expect(briefs.generate(INPUT)).rejects.toThrow(/no brief/);
    expect(briefs.current()).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it('works again as soon as the session on screen has one', async () => {
    let on = false;
    const run = vi.fn().mockResolvedValue({ text: 'a\n\nb\n\nc', model: 'm', in: 1, out: 1, costUsd: 0 });
    const briefs = createBriefs({ publish: vi.fn(), run, minGapMs: 0, enabled: () => on });
    briefs.observe(INPUT, true);
    expect(run).not.toHaveBeenCalled();
    on = true;
    await briefs.generate(INPUT);
    expect(run).toHaveBeenCalledTimes(1);
    expect(briefs.current()).toBeDefined();
  });
});
```

`src/server/http.test.ts`, next to the brief-route tests:

```ts
it('answers 409 unsupported to a brief request when the session on screen has no brief', async () => {
  // build the handler as the neighbouring brief tests do, with briefEnabled: () => false and a generateBrief that must not run
  const generateBrief = vi.fn();
  const res = await post('/api/sessions/abc/brief', {});
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: 'unsupported' });
  expect(generateBrief).not.toHaveBeenCalled();
});
```

`src/server/index.wiring.test.ts`: a case that boots the server with the fake adapter (`FAKE_ENTRY`, the way the other fake-adapter wiring cases do; its capabilities already say `brief: false`), opens one of the fake's sessions, and POSTs `/api/sessions/<the fake session's key>/brief`; expect 409 `{ error: 'unsupported' }`. The server must not start a `claude` process for it.

Run: `npx vitest run src/server/brief.test.ts src/server/http.test.ts`
Expected: FAIL (`enabled`, `briefEnabled` do not exist).

- [ ] **Step 2: Gate the briefs**

`src/server/brief.ts`: add `/** False while the session on screen has no brief: nothing is observed, generated or shown. Read late, because the session on screen changes. */ enabled?: () => boolean;` to the `createBriefs` deps and `const enabled = deps.enabled ?? (() => true);`. Then: in `generate`, first line `if (!enabled()) return Promise.reject(new Error('no brief for this session'));`; in `observe`, first line `if (!enabled()) return;`; and `current: () => (enabled() ? brief : undefined)`.

`src/server/http.ts`: add to `HttpDeps` `/** False when the harness running the session on screen has no brief. */ briefEnabled?: () => boolean;` and, in the brief route, before `deps.generateBrief(id)`: `if (deps.briefEnabled && !deps.briefEnabled()) { json(res, 409, { error: 'unsupported', message: 'this harness has no brief' }); return; }`.

`src/server/index.ts`: define `const shown = () => (currentTeam ? leadSessionId : currentSession) ?? '';` (Task 4 added it above `createHttpHandler`; move it up to just after the `let` declarations of `currentSession`, `currentTeam` and `leadSessionId`, so that closures created earlier can read it) and a helper `const briefOn = () => registry.find(shown())?.info.capabilities.brief ?? true;` — no session on screen reads as Claude Code's full set, as the browser does. Pass `enabled: briefOn` to `createBriefs({ publish: ..., enabled: briefOn })` and `briefEnabled: briefOn` to `createHttpHandler`. Nothing else changes: `briefs.observe(...)` and `brief: briefs.current()` already go through the gate.

- [ ] **Step 3: Run the covering tests**

Run: `npx tsc --noEmit && npx vitest run src/server/brief.test.ts src/server/http.test.ts src/server/index.wiring.test.ts`
Expected: PASS.

- [ ] **Step 4: Prove a test can fail**

Take the `if (!enabled()) return;` out of `observe`: "starts no process" must fail on the `run` expectation. Take `briefEnabled` out of the route: the 409 test must fail. Undo both.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(server): write no brief for a harness that has none" -m "<body>" -m "<Co-Authored-By line>" -- src/server/brief.ts src/server/brief.test.ts src/server/http.ts src/server/http.test.ts src/server/index.ts src/server/index.wiring.test.ts
```

### Task 6: The browser draws from capabilities

**Files:**
- Create: `src/web/state/useCapabilities.ts`, `src/web/state/useCapabilities.test.ts`
- Modify: `src/shared/harness.ts`, `src/server/harness/claude/index.ts`, `src/web/App.tsx`, `src/web/state/useTeamState.ts`, `src/web/chrome/StatusBar.tsx`, `src/web/components/Composer.tsx`, `src/web/chrome/QuestionModal.tsx`, `src/web/views/Overview.tsx`, `src/web/views/Usage.tsx`, `src/web/test/state-fixture.ts`, `src/web/views/Wall.tsx` and `Comms.tsx` only if a test shows they need it, and their tests

**Interfaces:**
- Consumes: `state.harness`, `state.harnesses` (already on the frame); `PastSession.resume` (Task 4).
- Produces: `CLAUDE_CAPABILITIES` (in `src/shared/harness.ts`); `useCapabilities(): Capabilities`, `CapabilitiesContext`, `capabilitiesOf(harnesses, harness)`; `withCapabilities(views, caps)` in `useTeamState.ts`; `MINIMAL_CAPABILITIES` test fixture.

- [ ] **Step 1: One canonical Claude set, and the hook that reads capabilities**

`src/shared/harness.ts`: export the Claude Code set once, so the server and the browser agree on it:

```ts
/** What Claude Code supports: the set the browser assumes when the frame names no harness. */
export const CLAUDE_CAPABILITIES: Capabilities = {
  teams: true, workflows: true, messaging: true, approvals: true, tasks: true,
  tokenUsage: true, cost: true, exactTimestamps: true, brief: true,
};
```

`src/server/harness/claude/index.ts`: `capabilities: CLAUDE_CAPABILITIES,` in `CLAUDE_INFO` (import it from `../../../shared/harness`). `src/web/test/state-fixture.ts`: `SAMPLE_HARNESSES[0].capabilities` uses it too, and the file also exports:

```ts
/** A harness that reports and offers almost nothing: the other end of the range from Claude Code. */
export const MINIMAL_CAPABILITIES: Capabilities = {
  teams: false, workflows: false, messaging: false, approvals: false, tasks: false,
  tokenUsage: false, cost: false, exactTimestamps: false, brief: false,
};
```

Create `src/web/state/useCapabilities.ts`:

```ts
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
```

Test, `src/web/state/useCapabilities.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { CLAUDE_CAPABILITIES } from '../../shared/harness';
import { MINIMAL_CAPABILITIES } from '../test/state-fixture';
import { capabilitiesOf } from './useCapabilities';
import { VIEW_IDS, soloViews, withCapabilities } from './useTeamState';

const harnesses = [
  { id: 'claude' as const, label: 'claude', capabilities: CLAUDE_CAPABILITIES },
  { id: 'codex' as const, label: 'codex', capabilities: MINIMAL_CAPABILITIES },
];

describe('capabilitiesOf', () => {
  it("reads the session on screen's harness off the frame", () => {
    expect(capabilitiesOf(harnesses, 'codex')).toBe(MINIMAL_CAPABILITIES);
  });
  it('reads as Claude Code when nothing is on screen, the frame lists no harnesses, or the harness is unknown', () => {
    expect(capabilitiesOf(harnesses, undefined)).toBe(CLAUDE_CAPABILITIES);
    expect(capabilitiesOf(undefined, 'codex')).toBe(CLAUDE_CAPABILITIES);
    expect(capabilitiesOf([], 'cursor')).toBe(CLAUDE_CAPABILITIES);
  });
});

describe('the views a session offers', () => {
  it('are exactly Claude Code\'s today, for a full capability set', () => {
    expect(withCapabilities(VIEW_IDS, CLAUDE_CAPABILITIES)).toEqual(['wall', 'overview', 'comms', 'tasks', 'trace', 'grid', 'usage']);
    expect(withCapabilities(soloViews(true), CLAUDE_CAPABILITIES)).toEqual(['wall', 'overview', 'trace', 'tasks', 'usage']);
    expect(withCapabilities(soloViews(false), CLAUDE_CAPABILITIES)).toEqual(['wall', 'overview', 'tasks', 'usage']);
  });
  it('lose comms without messaging and tasks without a task list', () => {
    expect(withCapabilities(VIEW_IDS, { ...CLAUDE_CAPABILITIES, messaging: false })).not.toContain('comms');
    expect(withCapabilities(VIEW_IDS, { ...CLAUDE_CAPABILITIES, tasks: false })).not.toContain('tasks');
    expect(withCapabilities(VIEW_IDS, MINIMAL_CAPABILITIES)).toEqual(['wall', 'overview', 'trace', 'grid', 'usage']);
  });
});
```

In `src/web/state/useTeamState.ts` add:

```ts
/** The views a session offers, given what its harness supports. `comms` needs messaging; `tasks` needs a task list. */
export function withCapabilities(views: readonly ViewId[], caps: Capabilities): readonly ViewId[] {
  return views.filter((v) => (v !== 'comms' || caps.messaging) && (v !== 'tasks' || caps.tasks));
}
```

(with `import type { Capabilities } from '../../shared/harness';`).

Run: `npx tsc --noEmit && npx vitest run src/web/state/useCapabilities.test.ts`
Expected: PASS after the code above exists (write the test first and see it fail on the missing exports).

- [ ] **Step 2: Provide the capabilities, and offer only the views that exist**

`src/web/App.tsx`: at each of the three places that open `<HarnessesContext.Provider value={state.harnesses ?? NO_HARNESSES}>`, wrap the same children in `<CapabilitiesContext.Provider value={capabilitiesOf(state.harnesses, state.harness)}>` (compute `const capabilities = capabilitiesOf(state.harnesses, state.harness);` once, above the early returns). Where the view named in the URL decides what is drawn, treat `comms` as absent without `capabilities.messaging` and `tasks` without `capabilities.tasks`: such a URL falls back to the default view the file already uses for a view it does not know, and the `comms` branch never renders.

`src/web/chrome/StatusBar.tsx`: `views={withCapabilities(withPlan(solo ? soloViews(hasSubagents) : VIEW_IDS, state.plan !== undefined), useCapabilities())}`. (Call `useCapabilities()` once at the top of the component and use the value here.)

Tests (`StatusBar.test.tsx`, `App.test.tsx` or the nearest existing App-level test; follow how they render): a frame whose harness is a minimal one has no `comms` tab in a team layout, and a URL `?view=comms` (however the file sets the view) draws the default view; with the Claude frame the tab list is the one it is today.

- [ ] **Step 3: No composer, no approval buttons**

`src/web/components/Composer.tsx`: rename the existing component `ComposerBody` (unexported) and export

```tsx
export function Composer(props: ComposerProps) {
  return useCapabilities().messaging ? <ComposerBody {...props} /> : null;
}
```

(use the props type the file already declares; `Wall.tsx` and `Comms.tsx` keep importing `Composer`.) The "chat about this" focus helper in `App.tsx` already does nothing when no textarea exists.

`src/web/chrome/QuestionModal.tsx`: the modal exists to answer a held request, so draw nothing (return `null` after the file's existing hooks) when `useCapabilities().approvals` is false. The card stays in the NEEDS YOU lists, which have no buttons of their own.

Tests: `Composer.test.tsx`: with `CapabilitiesContext.Provider value={MINIMAL_CAPABILITIES}` it renders nothing, with `CLAUDE_CAPABILITIES` (or no provider) it renders as today. `QuestionModal.test.tsx`: same, no `allow` or `deny` button for a minimal set and both for Claude Code's. `Wall.test.tsx`: the lead's column has no textarea under a minimal set.

- [ ] **Step 4: Usage and the brief**

`src/web/views/Usage.tsx` (the file that picks `UsageSolo` or `UsageTeam`): when `useCapabilities().tokenUsage` is false, draw instead one panel in the view's own style with the text `Token usage: not reported by this harness` (title) and `Nothing here is zero: the harness does not say.` (note); never the figures. The same for the spend figure in the header (`StatusBar`'s `≈$ … api-equiv` metric): when `cost` is false it reads `not reported`, not `$0`. `src/web/views/Overview.tsx`: draw `BriefPanel` only when `useCapabilities().brief` is true.

Tests: `Usage.test.tsx` — a minimal set draws the panel and no `Where the tokens go`; Claude Code's draws the figures; `StatusBar.test.tsx` — spend reads `not reported` for a minimal set and the dollar figure for Claude Code's; `Overview.test.tsx` — no brief panel (and no `POST /api/sessions/:id/brief` button) for a minimal set, the panel for Claude Code's.

- [ ] **Step 5: Run the web tests**

Run: `npx tsc --noEmit && npx vitest run src/web src/shared src/server/harness`
Expected: PASS. Any test that failed only because a view now reads capabilities needs no provider (the default is Claude Code's); if one does fail, it was relying on something this task changed, so read it before editing it.

- [ ] **Step 6: Prove a test can fail**

Return `true` from `withCapabilities`'s `comms` clause: the minimal-set views test must fail. Make `Composer` ignore the capability: the minimal-set composer test must fail. Undo both.

- [ ] **Step 7: Commit**

```bash
git add src/web/state/useCapabilities.ts src/web/state/useCapabilities.test.ts
git commit -m "feat(web): draw tabs and controls from the session's capabilities" -m "<body>" -m "<Co-Authored-By line>" -- src/shared/harness.ts src/server/harness/claude/index.ts src/web/state/useCapabilities.ts src/web/state/useCapabilities.test.ts src/web/state/useTeamState.ts src/web/test/state-fixture.ts src/web/App.tsx src/web/chrome/StatusBar.tsx src/web/chrome/StatusBar.test.tsx src/web/chrome/QuestionModal.tsx src/web/chrome/QuestionModal.test.tsx src/web/components/Composer.tsx src/web/components/Composer.test.tsx src/web/views/Comms.tsx src/web/views/Wall.test.tsx src/web/views/Overview.tsx src/web/views/Overview.test.tsx src/web/views/Usage.tsx src/web/views/Usage.test.tsx
```

(Add `src/web/App.test.tsx` and any other test file Step 2 or 5 touched to the pathspec.)

### Task 7: The boundary test

**Files:**
- Create: `src/server/harness/boundary.test.ts`
- Modify: whichever file outside the allowlist the test finds naming Claude Code's directories

**Interfaces:**
- Consumes: the moves of Tasks 2 and 4.
- Produces: `boundary.test.ts` with a named `ALLOWED` list.

- [ ] **Step 1: Write the boundary test**

Create `src/server/harness/boundary.test.ts`. It scans every non-test source file under `src/` outside `src/server/harness/` for the two things that tie code to Claude Code, ignoring comments, and fails on any hit that no named exception covers:

```ts
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

type Kind = 'dirs' | 'payload';

/** What ties code to Claude Code: where it keeps its files, and the fields its hooks carry. */
const PATTERNS: Record<Kind, RegExp> = {
  dirs: /\.claude\b|claudeHome|CLAUDE_CONFIG_DIR|claude-home/,
  payload: /hook_event_name|hookSpecificOutput|transcript_path|\bagent_id\b/,
};

/**
 * What stays Claude-only on purpose. A new line here is a reviewed decision:
 * code that reads Claude Code's files or payloads belongs in the adapter, and
 * an entry is for a tool that is Claude Code's by the PRD's own decision.
 */
export const ALLOWED: { prefix: string; kinds: Kind[]; reason: string }[] = [
  { prefix: 'src/server/measure/', kinds: ['dirs', 'payload'], reason: 'time measurement reads Claude Code transcripts; for other harnesses it is out of scope (PRD #2)' },
  { prefix: 'src/server/setup.ts', kinds: ['dirs', 'payload'], reason: "writes Claude Code's settings.json and names its hook events" },
  { prefix: 'src/server/lifecycle.ts', kinds: ['dirs'], reason: "starts the console from Claude Code's plugin folders" },
  { prefix: 'src/server/build-info.ts', kinds: ['dirs'], reason: "reads the installed plugin's manifest under Claude Code's home" },
  { prefix: 'src/server/index.ts', kinds: ['dirs'], reason: 'the --claude-home option and its default, which the Claude adapter is built from' },
  { prefix: 'src/hooks/', kinds: ['dirs', 'payload'], reason: "the plugin's own hook scripts run inside Claude Code" },
];

/** The code of a file, with comments blanked and line numbers kept. */
export function codeOf(text: string): string[] {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .split('\n')
    .map((line) => line.replace(/(^|\s)\/\/.*$/, '$1'));
}

export function scan(text: string): { line: number; kind: Kind; text: string }[] {
  const hits: { line: number; kind: Kind; text: string }[] = [];
  codeOf(text).forEach((code, i) => {
    for (const kind of Object.keys(PATTERNS) as Kind[]) {
      if (PATTERNS[kind].test(code)) hits.push({ line: i + 1, kind, text: code.trim().slice(0, 90) });
    }
  });
  return hits;
}

function sources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return rel === 'src/server/harness' || entry.name === 'test' ? [] : sources(rel);
    return /\.tsx?$/.test(entry.name) && !/\.(test|testkit)\./.test(entry.name) ? [rel] : [];
  });
}

const covered = (rel: string, kind: Kind) => ALLOWED.some((a) => rel.startsWith(a.prefix) && a.kinds.includes(kind));

describe('the adapter boundary', () => {
  const files = sources('src');

  it('keeps Claude Code\'s directories and payload fields inside src/server/harness', () => {
    const outside = files.flatMap((rel) =>
      scan(readFileSync(path.join(ROOT, rel), 'utf8'))
        .filter((hit) => !covered(rel, hit.kind))
        .map((hit) => `${rel}:${hit.line} [${hit.kind}] ${hit.text}`),
    );
    expect(outside).toEqual([]);
  });

  it('lists no exception that no longer applies', () => {
    const stale = ALLOWED.filter(
      (a) => !files.some((rel) => rel.startsWith(a.prefix) && scan(readFileSync(path.join(ROOT, rel), 'utf8')).some((h) => a.kinds.includes(h.kind))),
    ).map((a) => a.prefix);
    expect(stale).toEqual([]);
  });

  it('sees a directory and a payload field in code, and neither in a comment', () => {
    expect(scan("const x = path.join(home, '.claude', 'teams');")).toEqual([expect.objectContaining({ kind: 'dirs', line: 1 })]);
    expect(scan('const e = body.hook_event_name;')).toEqual([expect.objectContaining({ kind: 'payload', line: 1 })]);
    expect(scan('// ~/.claude/teams and agent_id\n/* hook_event_name\n   transcript_path */')).toEqual([]);
    expect(scan("const url = 'http://example.com/a';")).toEqual([]);
  });
});
```

Run: `npx vitest run src/server/harness/boundary.test.ts`
Expected: the third test passes and the first FAILS with the list of every file outside the allowlist that still names Claude Code's directories or payload fields.

- [ ] **Step 2: Fix every hit that is not an exception**

Each line of the failure is either moved or neutralised, never excepted:

- A **payload field** or **directory** in session code moves into `src/server/harness/claude/` (the adapter reads Claude Code's files; the rest of the server asks it). If one turns out to need a contract method that does not exist, stop and report it to the lead with the file and line.
- A **label drawn to the user** that names a Claude directory (known case: `src/web/views/Tasks.tsx` draws `~/.claude/tasks/${teamName}/` as the place the task list lives) loses the directory: draw what the list is, for example `the shared task list of team ${teamName}`, and update the test that pins the text. The portable task list (issue #19) will have a different place, which is the reason it must not be spelled here.
- A hit that is only text in a string a user never sees and only a Claude-only tool reads belongs to one of the six exceptions above already; do not add a seventh. If a hit does not fit any, report it to the lead.

Re-run until green: `npx vitest run src/server/harness/boundary.test.ts`.

- [ ] **Step 3: Run everything that a moved line can break**

Run: `npx tsc --noEmit && npx vitest run src/server src/shared src/web src/hooks`
Expected: PASS.

- [ ] **Step 4: Prove the test can fail**

Add `const probe = '.claude';` to `src/server/http.ts`: the boundary test must fail naming `src/server/http.ts:<line> [dirs]`. Remove the `src/server/measure/` entry from `ALLOWED`: the first test must fail on `measure`. Put a stale entry (`{ prefix: 'src/server/nothing.ts', kinds: ['dirs'], reason: 'x' }`) in: the "no longer applies" test must fail. Undo each.

- [ ] **Step 5: Commit**

```bash
git add src/server/harness/boundary.test.ts
git commit -m "test(server): keep Claude Code's files and fields inside its adapter" -m "<body>" -m "<Co-Authored-By line>" -- src/server/harness/boundary.test.ts <every file Step 2 changed, by path>
```

### Task 8: Check it end to end

**Files:**
- Create: nothing in the repo; a script and fixtures outside it.

**Interfaces:**
- Consumes: everything above.
- Produces: nothing.

- [ ] **Step 1: The whole suite**

Run: `npx tsc --noEmit && npx vitest run`
Expected: PASS, no skipped file. Paste the totals. If a test fails, report which and stop.

- [ ] **Step 2: Build the throwaway world**

Work in `mktemp -d` under `/private/tmp/claude-501/s/841237814633/scratchpad/` (outside the repo). The previous batch left a working script you can start from: `/private/tmp/claude-501/s/841237814633/scratchpad/where8.o8qR/check.mjs` — it builds a throwaway Claude home with live sessions, starts the real server on an ephemeral port with `--claude-home <home>` (`npx tsx src/server/index.ts` from the repo, or the way that script does it), drives a Playwright browser and writes a `report.json`. Copy and adapt it; read it before reusing. Never use port 4823, the real `~/.claude`, or the user's browser profile. Stop only the processes you started, by pid. Never `rm -rf` through Bash.

You need: a Claude Code team session (lead plus one teammate) and a solo session with a subagent and one ended session, as the script already makes them; a second server run with the `FAKE_ENTRY` adapter (`src/server/harness/fake-server.testkit.ts` is the entry: `npx tsx src/server/harness/fake-server.testkit.ts --claude-home <home> --port <n>`) so a harness other than Claude Code is on screen; and a copy of that entry in your scratch folder that builds the fake with minimal capabilities (`approvals`, `tokenUsage`, `cost` and everything else `false`) to see the other end of the range.

- [ ] **Step 3: Claude Code unchanged, before and after**

Make a `before` worktree of `git merge-base HEAD origin/main` (`git worktree add --detach <scratch>/before <sha>`, `npm ci` inside it, then `git checkout -- plugin/dist`; remove it with `git worktree remove -f` when done) and run the script's report on it and on the current branch. The report records, for the team session and for the solo session: the list of tab names in the bar; whether the wall and comms views draw a composer textarea; whether a permission card offers allow and deny; the usage view's headline figures; whether the overview draws a brief panel; and, on the sessions page, the text of each ended session's resume command. Normalise the throwaway home's random folder name in both reports (a `sed 's/<home-prefix>-[A-Za-z0-9]*/H/g'`) and `diff` them.
Expected: SAME.

- [ ] **Step 4: Hooks, over HTTP, against the real server**

With the Claude Code server running read-write, drive these with `curl` (or `fetch`) and check each answer and the frame (`/stream`'s first event, or the page's NEEDS YOU) :

1. `POST /hook` with a `PermissionRequest` body (`hook_event_name`, `session_id` of the live team's lead, `tool_name: "Bash"`, `tool_input: {command: "ls"}`) and **no** `harness` — held: the frame shows one NEEDS YOU card. Then `POST /api/permits/<id>/allow`: the held request answers 200 with `hookSpecificOutput.decision.behavior === "allow"`.
2. The same with `?harness=claude`: identical card and answer.
3. The same with `?harness=cursor`: answers 200 `{}` at once, no card.
4. The same on the Claude route with `"harness": "cursor"` inside the body: 200 `{}`, no card.
5. A `deny` with a reason: `behavior === "deny"`, `message` is the reason.
6. Kill the `curl` of a held request: the card disappears.
7. A `UserPromptSubmit` for the same agent while one is held: the card disappears and the held request answers `{}`.
8. Restart the server with `--read-only`: request 1 answers `{}` at once, no card.
9. With the console stopped, run the installed command from `plugin/hooks/hooks.json` (the `PreToolUse` observation entry, with `${CLAUDE_PLUGIN_ROOT}` pointed at `plugin/`): it exits 0 and prints nothing to stdout.

Expected: every line as described. Record each answer.

- [ ] **Step 5: A harness without the capabilities**

In the browser, against the fake-adapter server (`codex__demo`) and against the minimal-capability copy: the bar has no `comms` tab; no textarea in any view; a permission request held through `?harness=codex` is not part of this check (the fake's own hooks are covered by tests) — instead raise a card by `POST /hook` on the Claude route for a Claude session only; the Usage tab says `Token usage: not reported by this harness`; the header's spend reads `not reported`; the overview has no brief panel; `POST /api/sessions/codex__demo/brief` answers 409 `unsupported`; `POST /api/agents/x/message` answers 409 `unsupported`; and the sessions page shows the ended fake session with no `copy resume` button. For the Claude Code server the same pages show everything as in Step 3. Take a screenshot of each page and look at it.

- [ ] **Step 6: Report**

Write what you found, honestly: each step's result, the totals of Step 1, the diff result of Step 3, the nine answers of Step 4, what you saw in the screenshots (absolute paths), and any defect, with evidence. If a check finds a defect, report it and stop; do not fix it, and do not commit anything in the repository.
