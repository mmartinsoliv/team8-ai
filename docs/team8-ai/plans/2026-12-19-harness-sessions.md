# Sessions by Harness and Mode Implementation Plan

> **For agentic workers:** this plan is executed by agents that `team8-ai:run` dispatches from the shared task list. Read your own task section. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every session, live or ended, says which harness runs it and which mode it is in, and sessions are found through a harness contract whose first adapter is Claude Code.

**Architecture:** The code that finds and lists Claude Code sessions moves out of `src/server/index.ts` into an adapter. A registry merges adapters and survives one failing. One shared function derives the observed mode on the server, and one component draws harness and mode in the header, the picker, the sessions page and the workflow screen.

**Tech Stack:** TypeScript, Node 22, React 19, vitest (jsdom and `@testing-library/react` for `src/web`), Playwright for the last check. No new dependencies.

**Spec:** `docs/team8-ai/specs/2026-12-19-harness-sessions-design.md`

## Global Constraints

- Gate for every task: `npx vitest run <your test files>` and `npx tsc --noEmit` clean. The last task runs the whole suite.
- Harness ids are exactly `claude`, `codex`, `cursor`. Only `claude` has an adapter, labelled `claude`.
- A Claude Code session key is its bare id. Any other is `<harness>__<id>`. `SAFE_SEGMENT` in `src/server/http.ts` is not loosened.
- Observed mode, highest first: `teammates`, `workflow`, `subagents`, `solo`. It is derived on the server and never in the browser.
- The frame's `mode` (`'team' | 'workflow'`), which chooses the screen, does not change.
- `planned <mode>` is drawn only when the planned mode differs from the observed one.
- The session name in the header keeps `maxWidth: 146px`.
- Never touch the console on port 4823 or the real `~/.claude`; tests use temporary homes and port 0.
- UI copy is lower-case English. Colours and radii come from the existing CSS variables.
- Do not edit or commit `plugin/dist`, and do not bump the plugin version: CI does both.
- `docs/team8-ai/` is git-ignored but tracked: add files there with `git add -f <path>`.
- Commit after every task, by path. End the message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File Structure

- `src/server/harness/claude/transcript-meta.ts` (new) — a transcript's title, branch, folder, prompt and planned mode.
- `src/server/harness/claude/discovery.ts` (new) — live sidecars, project folders, fork chains, the team walk, the two listings.
- `src/server/harness/claude/agent-files.ts` (new) — counts teammates and subagents under a session; says whether it ran a workflow.
- `src/server/harness/claude/index.ts` (new) — the Claude Code adapter.
- `src/server/harness/contract.ts` (new) — what an adapter provides.
- `src/server/harness/contract.testkit.ts` (new) — the suite every adapter runs, and a fake adapter.
- `src/server/harness/registry.ts` (new) — merges adapters.
- `src/shared/harness.ts` (new) — ids, capabilities, session keys.
- `src/shared/session-mode.ts` (new) — the observed mode.
- `src/shared/domain.ts` — the new fields on rows and frame.
- `src/server/index.ts` — loses discovery; asks the registry; stamps harness and mode on the frame.
- `src/web/state/useHarnesses.ts` (new) — the registered harnesses, for labels.
- `src/web/chrome/SessionBadge.tsx` (new) — draws harness and mode.
- `src/web/chrome/TeamSelect.tsx`, `src/web/chrome/StatusBar.tsx`, `src/web/views/Workflow.tsx`, `src/web/views/Sessions.tsx`, `src/web/App.tsx` — use it.
- `README.md` — says what the label means.

---

### Task 1: Move Claude Code session discovery out of the server entry

**Files:**
- Create: `src/server/harness/claude/transcript-meta.ts`
- Create: `src/server/harness/claude/discovery.ts`
- Create: `src/server/harness/claude/discovery.test.ts`
- Modify: `src/server/index.ts` (lines 1-37 imports and constants; lines 139-1242 leave)
- Modify: `src/server/index.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces, from `transcript-meta.ts`: `transcriptMeta(file: string)`, `TAIL_WINDOW`, `HEAD_WINDOW`, with today's signatures.
- Produces, from `discovery.ts`, with today's signatures: `discoverTeam`, `readSessions`, `walkTeams`, `listLive`, `listPast`, `toSessionRow`, `sessionProjectDir`, `forkChainOf`, `workflowScriptOf`, `parseShortstat`, `IDLE_GRACE_MS`, and the types `DiscoveredTeam`, `SessionFacts`, `TeamWalk`.

This is a move. Function bodies and comments go across unchanged, so the existing tests are the safety net: their expectations must not change.

- [ ] **Step 1: Record the starting point**

Run: `npx vitest run src/server/index.test.ts`
Expected: PASS. Note the number of tests; Step 5 must add up to the same number.

- [ ] **Step 2: Create `transcript-meta.ts`**

Move these from `src/server/index.ts`, in this order, with their comments: the comment that starts "A session's own title and branch", `TranscriptFacts`, `transcriptFacts`, `lastRecordField`, `firstEntrypoint`, `lastBranch`, `lastCwds`, `DECIDED_MODE`, `lastDecidedMode`, `PROMPT_LENGTH`, `firstAsk`, `TAIL_WINDOW`, `HEAD_WINDOW`, `transcriptMeta`. The file opens with:

```ts
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DecidedMode } from '../../../shared/domain';
```

`TAIL_WINDOW`, `HEAD_WINDOW` and `transcriptMeta` stay exported; the rest stay private.

- [ ] **Step 3: Create `discovery.ts`**

Move everything else between `export interface DiscoveredTeam` and the end of `adoptByCwd`, in its current order, with its comments, plus `IDLE_GRACE_MS` and its comment. That is: `DiscoveredTeam`, `toDiscovered`, `discoverTeam`, `SessionFacts`, `readSessions`, `branchOf`, `GIT_TIMEOUT_MS`, `diffstatOf`, `parseShortstat`, `lastActivityOf`, `subagentCountOf`, `workflowOf`, `workflowNameOf`, `entryIn`, `workflowScriptOf`, `teamsOfLiveSessions`, `sessionProjectDir`, `forkParentOf`, `forkChainOf`, `toSessionRow`, `listLive`, `TRANSCRIPT_FILE`, `listPast`, `TeamWalk`, `walkTeams`, `adoptByCwd`. Three comments sit above the wrong function today ("The branch a team is on", "The newest workflow run in one session", "Every team on the machine"); put each above the function it describes: `branchOf`, `workflowOf`, `walkTeams`.

The file opens with:

```ts
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { isPidAlive, recycledSpares } from '../../lifecycle';
import { logError } from '../../log';
import { autoTeam, teamOfSession } from '../../watch';
import { readJsonSafe } from '../../watch/jsonfile';
import type { PastSession, SessionRow, TeamSummary } from '../../../shared/domain';
import type { TeamConfig } from '../../../shared/roster';
import { transcriptMeta } from './transcript-meta';

const execFileAsync = promisify(execFile);
```

Add `export` to `readSessions`, `SessionFacts` and `TeamWalk`, which `main` now imports. Everything already exported stays exported.

- [ ] **Step 4: Point `index.ts` at the new files**

Delete the moved code. Remove the imports nothing uses any more: `execFile`, `promisify`, `isPidAlive`, `recycledSpares`, the `TeamSummary` type, and `execFileAsync`. Add:

```ts
import {
  discoverTeam, forkChainOf, listLive, listPast, readSessions, sessionProjectDir, walkTeams, workflowScriptOf,
  type TeamWalk,
} from './harness/claude/discovery';
import { transcriptMeta } from './harness/claude/transcript-meta';
```

`fencedSink`, `markCurrent`, `parseArgs`, `main` and the other constants stay.

- [ ] **Step 5: Move the tests**

Create `src/server/harness/claude/discovery.test.ts`. Move these `describe` blocks from `src/server/index.test.ts` without editing them: `discoverTeam`, `transcriptMeta`, `walkTeams`, `listLive`, `listPast`, `sessionProjectDir`, `workflowScriptOf`, `forkChainOf`. Move the helpers they use with them: `FIXTURES`, `deadPid`, `writeTeamDir`, `writeSidecar`, `writeTranscript`. Both files keep their own `dir`, `beforeEach` and `afterEach`. The new file opens with:

```ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  discoverTeam, forkChainOf, listLive, listPast, sessionProjectDir, walkTeams, workflowScriptOf,
} from './discovery';
import { HEAD_WINDOW, TAIL_WINDOW, transcriptMeta } from './transcript-meta';
```

`src/server/index.test.ts` keeps `parseArgs`, `fencedSink` and `--session`, and imports only `parseArgs`, `fencedSink` and `DEFAULT_PORT` from `./index`. Remove the imports it no longer uses.

Run: `npx vitest run src/server/index.test.ts src/server/harness && npx tsc --noEmit`
Expected: PASS, with the same total as Step 1, and no type errors.

- [ ] **Step 6: Check that nothing else changed**

Run: `npx vitest run src/server/index.wiring.test.ts src/server/session-trace.e2e.test.tsx`
Expected: PASS.

Run: `git diff --stat` and `grep -nE "subagentCountOf|transcriptFacts|recycledSpares" src/server/index.ts`
Expected: the grep prints nothing.

- [ ] **Step 7: Commit**

```bash
git add src/server/harness/claude/transcript-meta.ts src/server/harness/claude/discovery.ts src/server/harness/claude/discovery.test.ts src/server/index.ts src/server/index.test.ts
git commit -m "refactor(server): move Claude Code session discovery out of the entry

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: List sessions through the harness contract

**Files:**
- Create: `src/shared/harness.ts`
- Create: `src/shared/harness.test.ts`
- Create: `src/server/harness/contract.ts`
- Create: `src/server/harness/contract.testkit.ts`
- Create: `src/server/harness/registry.ts`
- Create: `src/server/harness/registry.test.ts`
- Create: `src/server/harness/claude/index.ts`
- Create: `src/server/harness/claude/index.test.ts`
- Modify: `src/server/harness/claude/discovery.ts` (the three places that build a row)
- Modify: `src/shared/domain.ts` (`SessionRow`, `PastSession`, `TeamState`)
- Modify: `src/server/index.ts` (`main`)
- Modify: `src/server/index.wiring.test.ts`, `src/server/http.test.ts`, `src/web/test/state-fixture.ts`, `src/web/views/sessions-list.test.ts`, `src/web/views/Sessions.test.tsx` (rows gain `harness`)

**Interfaces:**
- Consumes: `listLive`, `listPast`, `readSessions`, `TeamWalk` from Task 1.
- Produces, from `src/shared/harness.ts`: `HARNESS_IDS`, `HarnessId`, `Capabilities`, `HarnessInfo = { id: HarnessId; label: string; capabilities: Capabilities }`, `sessionKey(harness: HarnessId, id: string): string`, `parseSessionKey(key: string): { harness: HarnessId; id: string }`.
- Produces, from `contract.ts`: `Harness`, `LiveListing = { rows: SessionRow[]; running: number }`.
- Produces, from `registry.ts`: `createRegistry(harnesses: readonly Harness[]): Registry`.
- Produces, from `claude/index.ts`: `createClaudeHarness(roots: ClaudeRoots): ClaudeHarness`, with `lastWalk(): TeamWalk | undefined`.
- Produces, on the wire: `SessionRow.harness: HarnessId`, `PastSession.harness: HarnessId`, `TeamState.harness?: HarnessId`, `TeamState.harnesses?: HarnessInfo[]`.

- [ ] **Step 1: Write the failing key tests**

`src/shared/harness.test.ts`:

```ts
import { expect, it } from 'vitest';
import { parseSessionKey, sessionKey } from './harness';

const ID = '0199a3f2-1c00-7a11-9e55-aa01bb02cc03';

it('keeps a Claude Code id bare, so every URL written before still opens', () => {
  expect(sessionKey('claude', ID)).toBe(ID);
  expect(parseSessionKey(ID)).toEqual({ harness: 'claude', id: ID });
});

it('prefixes any other harness, and reads it back', () => {
  expect(sessionKey('codex', ID)).toBe(`codex__${ID}`);
  expect(parseSessionKey(`codex__${ID}`)).toEqual({ harness: 'codex', id: ID });
  expect(parseSessionKey(`cursor__${ID}`)).toEqual({ harness: 'cursor', id: ID });
});

it('fits the allowlist the routes already apply to a segment', () => {
  expect(sessionKey('codex', ID)).toMatch(/^[A-Za-z0-9_-]+$/);
});

it('reads a prefix it does not know, or one with no id after it, as a Claude Code id', () => {
  for (const key of [`other__${ID}`, 'codex__', '__x', 'claude__x', '']) {
    expect(parseSessionKey(key)).toEqual({ harness: 'claude', id: key });
  }
});
```

Run: `npx vitest run src/shared/harness.test.ts`
Expected: FAIL, cannot find `./harness`.

- [ ] **Step 2: Write `src/shared/harness.ts`**

```ts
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
```

Run: `npx vitest run src/shared/harness.test.ts`
Expected: PASS.

- [ ] **Step 3: Add the fields to `src/shared/domain.ts`**

Add `import type { HarnessId, HarnessInfo } from './harness';` at the top. In both `SessionRow` and `PastSession`, after `id`:

```ts
  /** Which harness runs it. `id` is already its key, see sessionKey. */
  harness: HarnessId;
```

In `TeamState`, before `build?`:

```ts
  /** Which harness runs the session on screen; absent while there is none. */
  harness?: HarnessId;
  /** Every registered harness, once per frame: rows name theirs by id. */
  harnesses?: HarnessInfo[];
```

- [ ] **Step 4: Write the contract, its suite and a fake adapter**

`src/server/harness/contract.ts`:

```ts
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
```

`src/server/harness/contract.testkit.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { PastSession, SessionRow } from '../../shared/domain';
import { parseSessionKey } from '../../shared/harness';
import type { Harness } from './contract';

export interface HarnessWorld {
  harness: Harness;
  /** Makes one session run, or end, and answers with its key. Each is called at most once. */
  live(): Promise<string>;
  ended(): Promise<string>;
  close(): Promise<void>;
}

/** What every adapter has to get right, whatever its files look like. */
export function harnessContract(name: string, open: () => Promise<HarnessWorld>): void {
  describe(`${name} keeps the harness contract`, () => {
    const inWorld = async (check: (w: HarnessWorld) => Promise<void>) => {
      const world = await open();
      try {
        await check(world);
      } finally {
        await world.close();
      }
    };

    it('lists nothing on an empty machine', () =>
      inWorld(async ({ harness }) => {
        expect(await harness.listLive('')).toEqual({ rows: [], running: 0 });
        expect(await harness.running()).toBe(0);
        expect(await harness.listPast()).toEqual([]);
      }));

    it('lists a running session as live only, under a key that names its harness', () =>
      inWorld(async ({ harness, live }) => {
        const key = await live();
        const { rows, running } = await harness.listLive(key);
        expect(rows.map((r) => r.id)).toEqual([key]);
        expect(rows[0]).toMatchObject({ harness: harness.info.id, current: true });
        expect(parseSessionKey(key).harness).toBe(harness.info.id);
        expect(running).toBe(1);
        expect((await harness.listLive('')).rows[0].current).toBe(false);
        expect(await harness.listPast()).toEqual([]);
      }));

    it('leaves out the session that is ending', () =>
      inWorld(async ({ harness, live }) => {
        const key = await live();
        expect(await harness.running()).toBe(1);
        expect(await harness.running(key)).toBe(0);
      }));

    it('lists an ended session as ended only', () =>
      inWorld(async ({ harness, ended }) => {
        const key = await ended();
        expect((await harness.listPast()).map((r) => [r.id, r.harness])).toEqual([[key, harness.info.id]]);
        expect((await harness.listLive('')).rows).toEqual([]);
      }));
  });
}

export const liveRow = (over: Partial<SessionRow> = {}): SessionRow => ({
  id: 'codex__live', harness: 'codex', title: 'live', members: 1, folder: '/code/app', busy: false, current: false, ...over,
});
export const pastRow = (over: Partial<PastSession> = {}): PastSession => ({
  id: 'codex__past', harness: 'codex', title: 'past', folder: '/code/app', resumeFrom: '/code/app', endedAt: 1, ...over,
});

/** An adapter over two arrays. Replace a method to make it fail. */
export function fakeHarness(live: SessionRow[] = [], past: PastSession[] = []): Harness {
  return {
    info: {
      id: 'codex',
      label: 'fake codex',
      capabilities: {
        teams: false, workflows: false, messaging: false, approvals: true, tasks: false,
        tokenUsage: true, cost: false, exactTimestamps: true, brief: false,
      },
    },
    listLive: async (current) => ({ rows: live.map((r) => ({ ...r, current: r.id === current })), running: live.length }),
    running: async (except) => live.filter((r) => r.id !== except).length,
    listPast: async () => [...past],
  };
}
```

- [ ] **Step 5: Write the failing registry and adapter tests**

`src/server/harness/registry.test.ts`:

```ts
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Harness } from './contract';
import { fakeHarness, harnessContract, liveRow, pastRow } from './contract.testkit';
import { createRegistry } from './registry';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

harnessContract('the fake adapter', async () => {
  const live = [] as ReturnType<typeof liveRow>[];
  const past = [] as ReturnType<typeof pastRow>[];
  return {
    harness: fakeHarness(live, past),
    live: async () => (live.push(liveRow()), 'codex__live'),
    ended: async () => (past.push(pastRow()), 'codex__past'),
    close: async () => {},
  };
});

const claudeLike = (over: Partial<Harness> = {}): Harness => {
  const base = fakeHarness([liveRow({ id: 'a', harness: 'claude' })], [pastRow({ id: 'old', harness: 'claude', endedAt: 5 })]);
  return { ...base, info: { ...base.info, id: 'claude', label: 'claude' }, ...over };
};
const broken = () => Promise.reject(new Error('unreadable'));

it('merges live rows in adapter order and ended ones newest first', async () => {
  const registry = createRegistry([claudeLike(), fakeHarness([liveRow()], [pastRow({ endedAt: 9 })])]);
  expect(registry.infos.map((i) => i.label)).toEqual(['claude', 'fake codex']);
  expect(await registry.listLive('')).toMatchObject({ rows: [{ id: 'a' }, { id: 'codex__live' }], running: 2, complete: true });
  expect((await registry.listPast()).map((r) => r.id)).toEqual(['codex__past', 'old']);
  expect(await registry.running('a')).toEqual({ running: 1, complete: true });
});

it('keeps the last good live rows of an adapter that fails, and says the count is incomplete', async () => {
  const claude = claudeLike();
  const registry = createRegistry([claude, fakeHarness([liveRow()])]);
  await registry.listLive('');
  claude.listLive = broken;
  claude.running = broken;
  expect(await registry.listLive('')).toMatchObject({ rows: [{ id: 'a' }, { id: 'codex__live' }], running: 1, complete: false });
  expect(await registry.running()).toEqual({ running: 1, complete: false });
});

it('contributes nothing live from an adapter that never answered', async () => {
  const registry = createRegistry([claudeLike({ listLive: broken }), fakeHarness([liveRow()])]);
  expect((await registry.listLive('')).rows.map((r) => r.id)).toEqual(['codex__live']);
});

it('lists the ended sessions it can read, and fails only when it can read none', async () => {
  const bad = claudeLike({ listPast: broken });
  expect((await createRegistry([bad, fakeHarness([], [pastRow()])]).listPast()).map((r) => r.id)).toEqual(['codex__past']);
  await expect(createRegistry([bad]).listPast()).rejects.toThrow('no harness could list its ended sessions');
});
```

`src/server/harness/claude/index.test.ts`:

```ts
import { expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { harnessContract } from '../contract.testkit';
import { createClaudeHarness } from './index';

const CWD = '/Users/x/code/app';
const LIVE = 'aaaaaaaa-0000-4000-8000-000000000001';
const ENDED = 'bbbbbbbb-0000-4000-8000-000000000002';

async function world() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-harness-'));
  const projects = path.join(dir, 'projects');
  const sessions = path.join(dir, 'sessions');
  const transcript = async (id: string) => {
    const folder = path.join(projects, CWD.replace(/[^a-zA-Z0-9]/g, '-'));
    await fs.mkdir(folder, { recursive: true });
    const record = { type: 'user', entrypoint: 'cli', cwd: CWD, message: { role: 'user', content: 'hello' } };
    await fs.writeFile(path.join(folder, `${id}.jsonl`), `${JSON.stringify(record)}\n`);
    return id;
  };
  return {
    dir,
    harness: createClaudeHarness({ teams: path.join(dir, 'teams'), sessions, projects }),
    live: async () => {
      await fs.mkdir(sessions, { recursive: true });
      await fs.writeFile(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: LIVE, cwd: CWD }));
      return transcript(LIVE);
    },
    ended: () => transcript(ENDED),
    close: () => fs.rm(dir, { recursive: true, force: true }),
  };
}

harnessContract('claude', world);

it('keeps the walk its last listing made, for the follower', async () => {
  const w = await world();
  try {
    expect(w.harness.lastWalk()).toBeUndefined();
    await w.live();
    await w.harness.listLive('');
    expect([...w.harness.lastWalk()!.sessions.live]).toEqual([LIVE]);
  } finally {
    await w.close();
  }
});
```

Run: `npx vitest run src/server/harness`
Expected: FAIL, cannot find `./registry` and `./index`.

- [ ] **Step 6: Write the registry and the Claude adapter**

`src/server/harness/registry.ts`:

```ts
import type { PastSession, SessionRow } from '../../shared/domain';
import type { HarnessId, HarnessInfo } from '../../shared/harness';
import { logError } from '../log';
import type { Harness, LiveListing } from './contract';

/** `complete` is false when an adapter failed: the count is then a floor, not an answer. */
export interface RunningCount { running: number; complete: boolean }

export interface Registry {
  readonly infos: HarnessInfo[];
  listLive(current: string): Promise<LiveListing & RunningCount>;
  running(except?: string): Promise<RunningCount>;
  listPast(): Promise<PastSession[]>;
}

/** Asks every adapter, and lets one that fails cost only its own answer. */
export function createRegistry(harnesses: readonly Harness[]): Registry {
  const lastRows = new Map<HarnessId, SessionRow[]>();
  const askAll = <T>(what: string, ask: (h: Harness) => Promise<T>) =>
    Promise.all(
      harnesses.map(async (h): Promise<{ id: HarnessId; value?: T }> => {
        try {
          return { id: h.info.id, value: await ask(h) };
        } catch (err) {
          logError(`${h.info.id}: ${what}`, err);
          return { id: h.info.id };
        }
      }),
    );

  return {
    infos: harnesses.map((h) => h.info),
    async listLive(current) {
      const answers = await askAll('list live sessions', (h) => h.listLive(current));
      for (const { id, value } of answers) if (value) lastRows.set(id, value.rows);
      return {
        // A failed read keeps the rows it had, so one bad read cannot empty the picker.
        rows: answers.flatMap(({ id }) => lastRows.get(id) ?? []),
        running: answers.reduce((n, { value }) => n + (value?.running ?? 0), 0),
        complete: answers.every(({ value }) => value !== undefined),
      };
    },
    async running(except) {
      const answers = await askAll('count running sessions', (h) => h.running(except));
      return {
        running: answers.reduce((n, { value }) => n + (value ?? 0), 0),
        complete: answers.every(({ value }) => value !== undefined),
      };
    },
    async listPast() {
      const answers = await askAll('list ended sessions', (h) => h.listPast());
      if (answers.every(({ value }) => value === undefined)) {
        throw new Error('no harness could list its ended sessions');
      }
      return answers.flatMap(({ value }) => value ?? []).sort((a, b) => b.endedAt - a.endedAt);
    },
  };
}
```

`src/server/harness/claude/index.ts`:

```ts
import type { HarnessInfo } from '../../../shared/harness';
import type { Harness } from '../contract';
import { listLive, listPast, readSessions, type TeamWalk } from './discovery';

export interface ClaudeRoots { teams: string; sessions: string; projects: string }

export interface ClaudeHarness extends Harness {
  /**
   * The walk over `teams/` behind the last live listing, which the follower
   * needs to choose a team; undefined when that listing failed. Outside the
   * contract, and gone once opening a session moves behind it (#4).
   */
  lastWalk(): TeamWalk | undefined;
}

export const CLAUDE_INFO: HarnessInfo = {
  id: 'claude',
  label: 'claude',
  capabilities: {
    teams: true, workflows: true, messaging: true, approvals: true, tasks: true,
    tokenUsage: true, cost: true, exactTimestamps: true, brief: true,
  },
};

export function createClaudeHarness(roots: ClaudeRoots): ClaudeHarness {
  let walk: TeamWalk | undefined;
  return {
    info: CLAUDE_INFO,
    lastWalk: () => walk,
    async listLive(current) {
      try {
        const listing = await listLive(roots.teams, roots.sessions, roots.projects, current);
        walk = listing.walk;
        return { rows: listing.rows, running: listing.walk.sessions.live.size };
      } catch (err) {
        walk = undefined;
        throw err;
      }
    },
    async running(except) {
      const { live } = await readSessions(roots.sessions);
      return live.size - (except !== undefined && live.has(except) ? 1 : 0);
    },
    listPast: () => listPast(roots.projects, roots.sessions),
  };
}
```

In `discovery.ts`, add `harness: 'claude',` right after `id` in the three rows: `toSessionRow`, the bare session in `listLive`, and `listPast`.

Run: `npx vitest run src/server/harness src/shared/harness.test.ts`
Expected: PASS.

- [ ] **Step 7: Write the failing wiring test**

In `src/server/index.wiring.test.ts`, inside `describe('which team a console boots onto')`:

```ts
  it('names the harness on the frame and on every row, and knows no session of one it has no adapter for', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    const url = await boot(dir, ['--session', SOLO_SESSION], null);

    const rows = await sessionsOf(url);
    expect(rows.map((r) => [r.id, r.harness])).toEqual([[SOLO_SESSION, 'claude']]);
    const state = await snapshot(url);
    expect(state.harness).toBe('claude');
    expect(state.harnesses?.map((h) => h.label)).toEqual(['claude']);

    expect((await selectSession(url, `codex__${SOLO_SESSION}`)).status).toBe(404);
    expect((await snapshot(url)).watching).toEqual({ kind: 'session', id: SOLO_SESSION });
  }, 20_000);
```

Run: `npx vitest run src/server/index.wiring.test.ts -t "names the harness"`
Expected: FAIL, `state.harness` is undefined.

- [ ] **Step 8: Wire the registry into `main`**

Imports: add `createRegistry` from `./harness/registry`, `createClaudeHarness` from `./harness/claude`, `parseSessionKey` from `../shared/harness`; drop `listLive` and `listPast`.

After `setTeamsRoot(teamsRoot);`:

```ts
  const claude = createClaudeHarness({ teams: teamsRoot, sessions: sessionsRoot, projects: projectsRoot });
  const registry = createRegistry([claude]);
```

In `publish`'s returned object, after `leadSessionId`:

```ts
      ...(leadSessionId ? { harness: parseSessionKey(leadSessionId).harness } : {}),
      harnesses: registry.infos,
```

In `openSecondary`'s `snapshot`, after `leadSessionId`:

```ts
        harness: parseSessionKey(sessionId).harness,
        harnesses: registry.infos,
```

The session-end callback becomes:

```ts
      onSessionEnd: (sid) =>
        setTimeout(() => {
          // The ending session's own pid still answers while its hooks run.
          void registry
            .running(sid)
            .then(({ running, complete }) => (complete && running === 0 ? stopIdle() : undefined))
            .catch((err: unknown) => logError('session end', err));
        }, 250),
```

`listPast: () => registry.listPast(),` replaces the direct call. In `followRealTeam`:

```ts
    const { rows, running, complete } = await registry.listLive(currentTeam || currentSession);
    const walk = claude.lastWalk();
```

```ts
    // An adapter that failed says nothing about whether a session is running.
    idleTicks = running > 0 ? 0 : complete ? idleTicks + 1 : idleTicks;
```

```ts
    const target = walk ? await targetOf(walk) : undefined;
```

They replace the `listLive` line, the `idleTicks` line and the `targetOf` line. Everything else in the follower stays.

- [ ] **Step 9: Give the fixtures a harness**

Add `harness: 'claude',` after `id` in: the three rows of `sampleSessions()` in `src/web/test/state-fixture.ts`; `live` and `past` in `src/web/views/sessions-list.test.ts`; `past` in `src/web/views/Sessions.test.tsx`; `row` in `describe('GET /api/sessions')` in `src/server/http.test.ts`. Run `npx tsc --noEmit` and add it to any other row literal it names.

- [ ] **Step 10: Run the checks**

Run: `npx tsc --noEmit && npx vitest run src/server/harness src/shared src/server/index.test.ts src/server/index.wiring.test.ts src/server/http.test.ts src/server/session-trace.e2e.test.tsx src/web`
Expected: PASS. Both "stops itself once no claude session is running" and "stops at once on the last running session's SessionEnd" still pass.

- [ ] **Step 11: Commit**

```bash
git add src/shared/harness.ts src/shared/harness.test.ts src/shared/domain.ts src/server/harness src/server/index.ts src/server/index.wiring.test.ts src/server/http.test.ts src/web/test/state-fixture.ts src/web/views/sessions-list.test.ts src/web/views/Sessions.test.tsx
git commit -m "feat(server): list sessions through a harness contract

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Derive every session's observed mode on the server

**Files:**
- Create: `src/shared/session-mode.ts`
- Create: `src/shared/session-mode.test.ts`
- Create: `src/server/harness/claude/agent-files.ts`
- Create: `src/server/harness/claude/agent-files.test.ts`
- Modify: `src/server/harness/claude/discovery.ts`, `src/server/harness/claude/discovery.test.ts`
- Modify: `src/shared/domain.ts` (`TeamState`, `TeamSummary`, `SessionRow`, `PastSession`)
- Modify: `src/server/index.ts` (`publish`, `leadFacts`, `openSecondary`, the follower)
- Modify: `src/server/index.wiring.test.ts`, `src/server/http.test.ts`
- Modify: `src/web/chrome/TeamSelect.tsx` (`kindOf`), `src/web/chrome/StatusBar.tsx` (the `mode` prop)
- Modify: `src/web/test/state-fixture.ts`, `src/web/views/sessions-list.test.ts`, `src/web/views/Sessions.test.tsx`, `src/web/App.test.tsx`

**Interfaces:**
- Consumes: the discovery code from Task 1 and the rows from Task 2.
- Produces, from `src/shared/session-mode.ts`: `SessionMode = 'solo' | 'subagents' | 'workflow' | 'teammates'`, `ModeEvidence = { members: number; teammates: number; workflow: boolean; subagents: number }`, `observedModeOf(e: ModeEvidence): SessionMode`, `higherMode(a: SessionMode, b: SessionMode | undefined): SessionMode`.
- Produces, on the wire: `observedMode: SessionMode` and `plannedMode?: DecidedMode` on `SessionRow` and `PastSession`; both optional on `TeamState`. `SessionRow.mode`, `PastSession.mode` and `TeamState.decidedMode` are gone.

- [ ] **Step 1: Write the failing mode tests**

`src/shared/session-mode.test.ts`:

```ts
import { expect, it } from 'vitest';
import { higherMode, observedModeOf, type ModeEvidence } from './session-mode';

const NONE: ModeEvidence = { members: 1, teammates: 0, workflow: false, subagents: 0 };
const of = (over: Partial<ModeEvidence>) => observedModeOf({ ...NONE, ...over });

it('names a session by what it has run', () => {
  expect(of({})).toBe('solo');
  expect(of({ members: 0 })).toBe('solo');
  expect(of({ subagents: 1 })).toBe('subagents');
  expect(of({ workflow: true })).toBe('workflow');
  expect(of({ members: 2 })).toBe('teammates');
  // Its members have left the config; their transcripts have not.
  expect(of({ teammates: 1 })).toBe('teammates');
});

it('takes the higher of two facts, in the order that picks the screen', () => {
  expect(of({ workflow: true, subagents: 3 })).toBe('workflow');
  expect(of({ members: 2, workflow: true })).toBe('teammates');
  expect(of({ members: 2, subagents: 3 })).toBe('teammates');
});

it('only ever moves up', () => {
  expect(higherMode('solo', undefined)).toBe('solo');
  expect(higherMode('solo', 'subagents')).toBe('subagents');
  expect(higherMode('workflow', 'subagents')).toBe('workflow');
  expect(higherMode('workflow', 'teammates')).toBe('teammates');
});
```

Run: `npx vitest run src/shared/session-mode.test.ts`
Expected: FAIL, cannot find `./session-mode`.

- [ ] **Step 2: Write `src/shared/session-mode.ts`**

```ts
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
```

Run: `npx vitest run src/shared/session-mode.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the failing file tests**

`src/server/harness/claude/agent-files.test.ts`:

```ts
import { afterEach, beforeEach, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentFilesOf, ranWorkflow } from './agent-files';

let session: string;
beforeEach(async () => {
  session = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-files-'));
  await fs.mkdir(path.join(session, 'subagents'));
});
afterEach(() => fs.rm(session, { recursive: true, force: true }));

const write = (name: string, body: string) => fs.writeFile(path.join(session, 'subagents', name), body);
const TEAMMATE = JSON.stringify({ taskKind: 'in_process_teammate', teamName: 't' });
const SUBAGENT = JSON.stringify({ toolUseId: 'toolu_1' });

it('tells teammates from subagents by their sidecars', async () => {
  await write('agent-aprobe-1111222233334444.jsonl', '');
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE);
  await write('agent-a5555666677778888.jsonl', '');
  await write('agent-a5555666677778888.meta.json', SUBAGENT);
  expect(await agentFilesOf(session)).toEqual({ teammates: 1, subagents: 1 });
});

it('counts a teammate whose transcript has not landed yet', async () => {
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE);
  expect(await agentFilesOf(session)).toEqual({ teammates: 1, subagents: 0 });
});

it('takes a transcript with no readable sidecar for a subagent, and looks again next time', async () => {
  await write('agent-aprobe-1111222233334444.jsonl', '');
  expect(await agentFilesOf(session)).toEqual({ teammates: 0, subagents: 1 });
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE.slice(0, 12));
  expect(await agentFilesOf(session)).toEqual({ teammates: 0, subagents: 1 });
  await write('agent-aprobe-1111222233334444.meta.json', TEAMMATE);
  expect(await agentFilesOf(session)).toEqual({ teammates: 1, subagents: 0 });
});

it('finds nothing without a session folder', async () => {
  expect(await agentFilesOf(null)).toEqual({ teammates: 0, subagents: 0 });
  expect(await agentFilesOf(path.join(session, 'nowhere'))).toEqual({ teammates: 0, subagents: 0 });
  expect(await ranWorkflow(null)).toBe(false);
  expect(await ranWorkflow(session)).toBe(false);
});

it('knows a workflow ran from its journal folder, or from the snapshot it left', async () => {
  await fs.mkdir(path.join(session, 'subagents', 'workflows', 'wf_live'), { recursive: true });
  expect(await ranWorkflow(session)).toBe(true);
  await fs.rm(path.join(session, 'subagents'), { recursive: true });
  expect(await ranWorkflow(session)).toBe(false);
  await fs.mkdir(path.join(session, 'workflows', 'scripts'), { recursive: true });
  expect(await ranWorkflow(session)).toBe(false);
  await fs.writeFile(path.join(session, 'workflows', 'wf_done.json'), '{}');
  expect(await ranWorkflow(session)).toBe(true);
});
```

Run: `npx vitest run src/server/harness/claude/agent-files.test.ts`
Expected: FAIL, cannot find `./agent-files`.

- [ ] **Step 4: Write `src/server/harness/claude/agent-files.ts`**

```ts
import { promises as fs } from 'node:fs';
import path from 'node:path';

const AGENT_FILE = /^(agent-.+?)\.(jsonl|meta\.json)$/;

/**
 * Sidecar path -> whether it describes a teammate. Written once per agent and
 * kept for good: the sessions page asks about every session on the machine.
 */
const verdicts = new Map<string, boolean>();

async function entriesOf(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

/** Undefined when the sidecar is missing or half-written, and then asked again next time. */
async function isTeammate(sidecar: string): Promise<boolean | undefined> {
  const known = verdicts.get(sidecar);
  if (known !== undefined) return known;
  try {
    const meta = JSON.parse(await fs.readFile(sidecar, 'utf8')) as { taskKind?: unknown };
    const verdict = meta.taskKind === 'in_process_teammate';
    verdicts.set(sidecar, verdict);
    return verdict;
  } catch {
    return undefined;
  }
}

/** Teammates and subagents write into one folder; only the sidecar tells them apart. */
export async function agentFilesOf(sessionDir: string | null): Promise<{ teammates: number; subagents: number }> {
  const count = { teammates: 0, subagents: 0 };
  if (!sessionDir) return count;
  const dir = path.join(sessionDir, 'subagents');
  const transcripts = new Set<string>();
  const sidecars = new Set<string>();
  for (const entry of await entriesOf(dir)) {
    const match = AGENT_FILE.exec(entry);
    if (match) (match[2] === 'jsonl' ? transcripts : sidecars).add(match[1]);
  }
  for (const agent of new Set([...transcripts, ...sidecars])) {
    const teammate = sidecars.has(agent) && (await isTeammate(path.join(dir, `${agent}.meta.json`)));
    if (teammate) count.teammates += 1;
    else if (transcripts.has(agent)) count.subagents += 1;
  }
  return count;
}

/** Its journal folder exists from the start of a run, its snapshot from the end. */
export async function ranWorkflow(sessionDir: string | null): Promise<boolean> {
  if (!sessionDir) return false;
  const journals = await entriesOf(path.join(sessionDir, 'subagents', 'workflows'));
  if (journals.some((e) => e.startsWith('wf_'))) return true;
  const snapshots = await entriesOf(path.join(sessionDir, 'workflows'));
  return snapshots.some((e) => /^wf_.*\.json$/.test(e));
}
```

Run: `npx vitest run src/server/harness/claude/agent-files.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing listing tests**

In `src/server/harness/claude/discovery.test.ts`, inside `describe('listLive')`:

```ts
  it('says which mode each session is in, from its files', async () => {
    await writeSidecar(dir, process.pid, A, { cwd: APP });
    await writeTranscript(dir, APP, A, [user()]);
    const [teams, sessions, projects] = roots();
    const row = async () => (await listLive(teams, sessions, projects, '')).rows[0];
    expect(await row()).toMatchObject({ observedMode: 'solo' });
    expect(await row()).not.toHaveProperty('plannedMode');

    const sub = path.join(dir, 'projects', APP.replace(/[^a-zA-Z0-9]/g, '-'), A, 'subagents');
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(sub, 'agent-a1111222233334444.jsonl'), '');
    expect(await row()).toMatchObject({ observedMode: 'subagents', subagents: 1 });

    await fs.mkdir(path.join(sub, 'workflows', 'wf_abc123'), { recursive: true });
    expect(await row()).toMatchObject({ observedMode: 'workflow' });

    // A teammate that has since left: no team directory names it any more.
    await fs.writeFile(path.join(sub, 'agent-aprobe-5555666677778888.jsonl'), '');
    await fs.writeFile(path.join(sub, 'agent-aprobe-5555666677778888.meta.json'), JSON.stringify({ taskKind: 'in_process_teammate' }));
    expect(await row()).toMatchObject({ observedMode: 'teammates', subagents: 1 });
  });

  it('keeps the planned mode beside the observed one instead of over it', async () => {
    await writeSidecar(dir, process.pid, A, { cwd: APP });
    const log = { type: 'tool_use', input: { file_path: 'docs/team8-ai/runs/x.md', content: 'mode: teammates — the user chose it' } };
    await writeTranscript(dir, APP, A, [user(), { type: 'assistant', message: { content: [log] } }]);
    const [teams, sessions, projects] = roots();
    expect((await listLive(teams, sessions, projects, '')).rows[0]).toMatchObject({ observedMode: 'solo', plannedMode: 'teammates' });
  });

  it('reads the mode of a session that adopted a lead-only team from that session', async () => {
    await writeTeamDir(dir, 'session-bbbbbbbb', { leadSessionId: B, members: 1, cwd: APP });
    await writeSidecar(dir, process.pid, A, { cwd: APP });
    await writeTranscript(dir, APP, A, [user()]);
    const sub = path.join(dir, 'projects', APP.replace(/[^a-zA-Z0-9]/g, '-'), A, 'subagents');
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(sub, 'agent-a1111222233334444.jsonl'), '');
    const [teams, sessions, projects] = roots();
    const { rows } = await listLive(teams, sessions, projects, '');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: A, team: 'session-bbbbbbbb', observedMode: 'subagents', subagents: 1 });
  });
```

In the existing test "gives a session that drives a team one team row", add `observedMode: 'teammates'` to the `toMatchObject`. Inside `describe('listPast')`:

```ts
  it('gives an ended session the mode it reached, and does not count teammates as subagents', async () => {
    await transcript(1, user('alone'));
    await transcript(2, user('ran a workflow'));
    await transcript(3, user('led a team'));
    const run = path.join(projects(), SLUG, id(2), 'workflows');
    await fs.mkdir(run, { recursive: true });
    await fs.writeFile(path.join(run, 'wf_done.json'), '{}');
    const sub = path.join(projects(), SLUG, id(3), 'subagents');
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(sub, 'agent-aprobe-5555666677778888.jsonl'), '');
    await fs.writeFile(path.join(sub, 'agent-aprobe-5555666677778888.meta.json'), JSON.stringify({ taskKind: 'in_process_teammate' }));

    const rows = await listPast(projects(), sessions());
    expect(rows.map((r) => r.observedMode)).toEqual(['solo', 'workflow', 'teammates']);
    expect(rows[2]).not.toHaveProperty('subagents');
  });
```

Run: `npx vitest run src/server/harness/claude/discovery.test.ts`
Expected: the new tests FAIL, `observedMode` is undefined.

- [ ] **Step 6: Change the fields in `src/shared/domain.ts`**

Add `import type { SessionMode } from './session-mode';`. In `SessionRow` and `PastSession`, replace `mode?: DecidedMode` and its comment with:

```ts
  /** The highest mode it has reached, see observedModeOf. */
  observedMode: SessionMode;
  /** The mode `team8-ai:tasks` decided for its batch, when one did. Drawn only when it differs. */
  plannedMode?: DecidedMode;
```

In `TeamSummary`, replace `mode?: DecidedMode` and its comment with the same two fields. In `TeamState`, replace `decidedMode?` and its comment with:

```ts
  /** The highest mode the session on screen has reached; absent while there is none. Not `mode`, which picks the screen. */
  observedMode?: SessionMode;
  /** See {@link SessionRow.plannedMode}. */
  plannedMode?: DecidedMode;
```

- [ ] **Step 7: Fill the fields in `discovery.ts`**

Delete `subagentCountOf`. Import `agentFilesOf` and `ranWorkflow` from `./agent-files`, `higherMode`, `observedModeOf` and the type `SessionMode` from `../../../shared/session-mode`. Add, above `toSessionRow`:

```ts
/** What a session's own folder says about its mode, and the subagent count its row draws. */
export async function modeOfSession(
  sessionDir: string | null,
  members = 1,
): Promise<{ observedMode: SessionMode; subagents: number }> {
  const { teammates, subagents } = await agentFilesOf(sessionDir);
  const workflow = await ranWorkflow(sessionDir);
  return { observedMode: observedModeOf({ members, teammates, workflow, subagents }), subagents };
}
```

`toSessionRow`: replace the `team.mode` line with:

```ts
    observedMode: team.observedMode,
    ...(team.plannedMode ? { plannedMode: team.plannedMode } : {}),
```

`listLive`, in the loop over `walk.teams`, before `rows.push`:

```ts
    // An adopted team's config names another lead, so the walk read that one's
    // folder; what this session did is in its own.
    const own = adopted.has(driver)
      ? await modeOfSession(await sessionProjectDir(projectsRoot, driver, sessions.cwds.get(driver)), team.members)
      : undefined;
    const seen: TeamSummary = own
      ? { ...team, observedMode: higherMode(own.observedMode, team.observedMode), subagents: own.subagents || team.subagents }
      : team;
```

and pass `seen` to `toSessionRow` in place of `team`. In the loop over `sessions.live`, replace the `subagentCountOf` line and the `transcript.mode` line with:

```ts
    const { observedMode, subagents } = await modeOfSession(dir);
```

```ts
      observedMode,
      ...(transcript.mode ? { plannedMode: transcript.mode } : {}),
```

`listPast`: the same two replacements, with `path.join(projectsRoot, slug, id)` as the folder and `meta.mode` as the planned mode.

`walkTeams`: the record made from `config.json` alone gets

```ts
        observedMode: observedModeOf({ members: config.members.length, teammates: 0, workflow: false, subagents: 0 }),
```

and the full one replaces its `subagentCountOf` and `leadTranscript.mode` lines with

```ts
    const { observedMode, subagents } = await modeOfSession(leadDir, config.members.length);
```

```ts
      observedMode,
      ...(leadTranscript.mode ? { plannedMode: leadTranscript.mode } : {}),
```

Run: `npx vitest run src/server/harness`
Expected: PASS.

- [ ] **Step 8: Write the failing wiring test**

In `src/server/index.wiring.test.ts`, inside `describe('which team a console boots onto')`:

```ts
  it('names the mode on the frame and on the row alike, and moves both up when a subagent lands', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    const url = await boot(dir, ['--session', SOLO_SESSION], null);
    const modes = (s: TeamState) => [s.observedMode, s.sessions?.find((r) => r.current)?.observedMode];
    await sessionsOf(url);
    expect(modes(await snapshot(url))).toEqual(['solo', 'solo']);

    const sub = path.join(dir, 'projects', SLUG, SOLO_SESSION, 'subagents');
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(sub, 'agent-a1111222233334444.jsonl'), '');

    const tab = await openTab(url, SOLO_SESSION, 'tab-mode');
    const moved = await tab.until((s) => s.observedMode === 'subagents', FOLLOW_INTERVAL_MS * 3);
    tab.close();
    expect(modes(moved)).toEqual(['subagents', 'subagents']);
  }, 20_000);
```

In `describe('workflow mode on the wire')`, add `expect(state.observedMode).toBe('workflow');` to the first test and `expect(state.observedMode).toBe('teammates');` to the second.

Run: `npx vitest run src/server/index.wiring.test.ts -t "mode"`
Expected: FAIL, `observedMode` is undefined on the frame.

- [ ] **Step 9: Stamp the mode on the frame in `src/server/index.ts`**

Import `higherMode`, `observedModeOf` and the type `SessionMode` from `../shared/session-mode`, `modeOfSession` from `./harness/claude/discovery`, and the type `WorkflowRun` from `../shared/domain`. Beside `markCurrent`:

```ts
/**
 * The mode of the session a frame is about. Its events arrive before the next
 * listing reads its files, and after a restart the files know more than the
 * log, so the higher of the two is the answer.
 */
const frameMode = (state: TeamState, runs: readonly WorkflowRun[], found: SessionMode | undefined): SessionMode =>
  higherMode(
    observedModeOf({
      members: state.agents.length,
      teammates: 0,
      workflow: runs.length > 0,
      subagents: Object.values(state.subagents ?? {}).filter((list) => list.length > 0).length,
    }),
    found,
  );

/** The row on screen says what its header says. */
const withOwnMode = (rows: SessionRow[], observedMode: SessionMode): SessionRow[] =>
  rows.map((r) => (r.current ? { ...r, observedMode } : r));
```

`leadFacts`:

```ts
  let leadFacts: { sessionName?: string; branch?: string; observedMode?: SessionMode; plannedMode?: DecidedMode } = {};
```

`leadFactsOf` ends with:

```ts
    return {
      sessionName: sessions.names.get(id) ?? meta.title,
      branch: meta.branch,
      plannedMode: meta.mode,
      ...(dir ? { observedMode: (await modeOfSession(dir)).observedMode } : {}),
    };
```

In `publish`, after `const lead = …`:

```ts
    const observedMode = leadSessionId || team.agents.length > 0 ? frameMode(team, workflows, leadFacts.observedMode) : undefined;
```

In its returned object, replace the `decidedMode` line with:

```ts
      observedMode,
      plannedMode: leadFacts.plannedMode,
```

and in the `sessions` line wrap the marked rows before the `needsYou` map:

```ts
        ? {
            sessions: withOwnMode(markCurrent(liveRows, currentSession, currentTeam), observedMode ?? 'solo')
              .map((r) => (foreign.some((p) => p.session === r.id) ? { ...r, needsYou: true as const } : r)),
          }
```

In `openSecondary`, after the line that returns null for a missing session:

```ts
    // An ended session has no row to read these from.
    const ownFacts = await leadFactsOf(sessionId);
```

and in its `snapshot`, before the `return`:

```ts
      const rows = liveRows ? markCurrent(liveRows, sessionId, team?.name ?? '') : undefined;
      const row = rows?.find((r) => r.current);
      const observedMode = frameMode(state, workflows, row?.observedMode ?? ownFacts.observedMode);
```

with, in the returned object, the `sessions` spread replaced by:

```ts
        observedMode,
        plannedMode: row?.plannedMode ?? ownFacts.plannedMode,
        ...(rows ? { sessions: withOwnMode(rows, observedMode) } : {}),
```

In the follower, the facts taken from the row become:

```ts
      ? { sessionName: mine.title, branch: mine.branch, observedMode: mine.observedMode, plannedMode: mine.plannedMode }
```

- [ ] **Step 10: Let the browser read the new fields**

`src/web/chrome/TeamSelect.tsx`: `kindOf` becomes

```ts
/** What KIND a row is. The server's answer, so every screen gives the same one. */
export function kindOf(row: SessionRow): string {
  return row.observedMode;
}
```

and the condition around the row's pill becomes `kindOf(row) !== 'solo'`. `src/web/chrome/StatusBar.tsx`: `mode={state.observedMode}`.

Fixtures: `sampleTeamState()` gets `observedMode: 'teammates'`; the three rows of `sampleSessions()` get `'teammates'`, `'solo'` and `'subagents'`; `live` and `past` in `sessions-list.test.ts`, `past` in `Sessions.test.tsx` and `row` in `http.test.ts` get `observedMode: 'solo'`.

`src/web/App.test.tsx`: the state `soloState()` returns gets `observedMode: 'subagents'`, and `bareState()`'s gets `observedMode: 'solo'`. The test "badges a session with a tree subagents, and a bare one not at all" becomes "…, and a bare one solo": replace its comment about the mode not being known with `// Nothing has spawned, and the label says so rather than leaving a gap.` and its last expectation with `expect(screen.getByTestId('team-mode').textContent).toBe('solo');`.

- [ ] **Step 11: Run the checks**

Run: `npx tsc --noEmit && npx vitest run src/shared src/server/harness src/server/index.test.ts src/server/index.wiring.test.ts src/server/http.test.ts src/server/session-trace.e2e.test.tsx src/web`
Expected: PASS.

Run: `grep -rn "decidedMode\|subagentCountOf" src`
Expected: no output.

- [ ] **Step 12: Commit**

```bash
git add src/shared/session-mode.ts src/shared/session-mode.test.ts src/shared/domain.ts src/server/harness/claude src/server/index.ts src/server/index.wiring.test.ts src/server/http.test.ts src/web/chrome/TeamSelect.tsx src/web/chrome/StatusBar.tsx src/web/test/state-fixture.ts src/web/views/sessions-list.test.ts src/web/views/Sessions.test.tsx src/web/App.test.tsx
git commit -m "feat(server): derive every session's mode in one place

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Draw harness and mode in the header, the picker and the workflow screen

**Files:**
- Create: `src/web/state/useHarnesses.ts`
- Create: `src/web/chrome/SessionBadge.tsx`
- Create: `src/web/chrome/SessionBadge.test.tsx`
- Modify: `src/web/chrome/TeamSelect.tsx`, `src/web/chrome/TeamSelect.test.tsx`
- Modify: `src/web/chrome/StatusBar.tsx`, `src/web/chrome/StatusBar.test.tsx`
- Modify: `src/web/views/Workflow.tsx`, `src/web/views/Workflow.test.tsx`
- Modify: `src/web/App.tsx`, `src/web/App.test.tsx`
- Modify: `src/web/test/state-fixture.ts`

**Interfaces:**
- Consumes: `HarnessId`, `HarnessInfo` from Task 2; `SessionMode`, `observedMode`, `plannedMode` from Task 3.
- Produces, from `useHarnesses.ts`: `HarnessesContext: Context<readonly HarnessInfo[]>`, `useHarnesses()`.
- Produces, from `SessionBadge.tsx`: `SessionBadge({ harness?: HarnessId; mode?: SessionMode; size?: 'trigger' | 'row' })`, `plannedNote(observed?: SessionMode, planned?: DecidedMode): string | undefined`. Test ids: `session-badge`, `session-harness`, `session-mode`.

- [ ] **Step 1: Write the failing component tests**

`src/web/chrome/SessionBadge.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { HarnessInfo } from '../../shared/harness';
import { HarnessesContext } from '../state/useHarnesses';
import { SAMPLE_HARNESSES } from '../test/state-fixture';
import { plannedNote, SessionBadge, type SessionBadgeProps } from './SessionBadge';

afterEach(cleanup);

const show = (props: SessionBadgeProps, harnesses: readonly HarnessInfo[] = SAMPLE_HARNESSES) =>
  render(<HarnessesContext.Provider value={harnesses}><SessionBadge {...props} /></HarnessesContext.Provider>);

it.each(['solo', 'subagents', 'workflow', 'teammates'] as const)('writes the harness and the %s mode out', (mode) => {
  show({ harness: 'claude', mode });
  expect(screen.getByTestId('session-badge')).toHaveTextContent(`claude · ${mode}`);
});

it('draws a harness by the label it registered, or by its id when it registered none', () => {
  show({ harness: 'codex', mode: 'solo' }, [{ ...SAMPLE_HARNESSES[0], id: 'codex', label: 'fake codex' }]);
  expect(screen.getByTestId('session-harness')).toHaveTextContent('fake codex');
  cleanup();
  show({ harness: 'cursor', mode: 'solo' });
  expect(screen.getByTestId('session-harness')).toHaveTextContent('cursor');
});

it('draws nothing for a frame that names neither', () => {
  const { container } = show({});
  expect(container).toBeEmptyDOMElement();
});

it('mentions a plan only when it is not what happened', () => {
  expect(plannedNote('solo', 'teammates')).toBe('planned teammates');
  expect(plannedNote('teammates', 'teammates')).toBeUndefined();
  expect(plannedNote('solo', undefined)).toBeUndefined();
  expect(plannedNote(undefined, 'teammates')).toBeUndefined();
});
```

In `src/web/test/state-fixture.ts`, add and export the harness list, and put it on the frame:

```ts
export const SAMPLE_HARNESSES: HarnessInfo[] = [
  {
    id: 'claude',
    label: 'claude',
    capabilities: {
      teams: true, workflows: true, messaging: true, approvals: true, tasks: true,
      tokenUsage: true, cost: true, exactTimestamps: true, brief: true,
    },
  },
];
```

with `import type { HarnessInfo } from '../../shared/harness';` at the top, and `harness: 'claude', harnesses: SAMPLE_HARNESSES,` in `sampleTeamState()`'s returned object.

Run: `npx vitest run src/web/chrome/SessionBadge.test.tsx`
Expected: FAIL, cannot find `./SessionBadge`.

- [ ] **Step 2: Write the context and the component**

`src/web/state/useHarnesses.ts`:

```ts
import { createContext, useContext } from 'react';
import type { HarnessInfo } from '../../shared/harness';

/**
 * The harnesses the server has adapters for, off the frame. A context because
 * the label is drawn on rows under three different shells, none of which has
 * another use for it.
 */
export const HarnessesContext = createContext<readonly HarnessInfo[]>([]);

export function useHarnesses(): readonly HarnessInfo[] {
  return useContext(HarnessesContext);
}
```

`src/web/chrome/SessionBadge.tsx`, with `KIND_STYLE` moved here from `TeamSelect.tsx`:

```tsx
import type { DecidedMode } from '../../shared/domain';
import type { HarnessId } from '../../shared/harness';
import type { SessionMode } from '../../shared/session-mode';
import { useHarnesses } from '../state/useHarnesses';

/** The canvas's own `KIND` table. `solo` is ours, and borrows its quietest pair. */
const MODE_STYLE: Record<SessionMode, { color: string; edge: string }> = {
  teammates: { color: 'var(--color-accent-300)', edge: 'var(--color-accent-700)' },
  subagents: { color: 'var(--color-neutral-400)', edge: 'var(--color-neutral-700)' },
  workflow: { color: 'var(--warn)', edge: 'var(--warn-edge)' },
  solo: { color: 'var(--color-neutral-400)', edge: 'var(--color-neutral-700)' },
};

export interface SessionBadgeProps {
  harness?: HarnessId;
  mode?: SessionMode;
  /** The trigger's badge is the larger of the canvas's two sizes. */
  size?: 'trigger' | 'row';
}

/** Which harness runs a session and which mode it is in: one label, the same on every screen. */
export function SessionBadge({ harness, mode, size = 'row' }: SessionBadgeProps) {
  const label = useHarnesses().find((h) => h.id === harness)?.label ?? harness;
  if (!label && !mode) return null;
  const { color, edge } = MODE_STYLE[mode ?? 'solo'];
  return (
    <span
      data-testid="session-badge"
      style={{
        fontSize: size === 'trigger' ? 9.5 : 9,
        border: `1px solid ${edge}`,
        borderRadius: 8,
        padding: size === 'trigger' ? '0 7px' : '0 6px',
        whiteSpace: 'nowrap',
        flex: 'none',
        color: 'var(--color-neutral-500)',
      }}
    >
      {label && <span data-testid="session-harness">{label}</span>}
      {label && mode && ' · '}
      {mode && <span data-testid="session-mode" style={{ color }}>{mode}</span>}
    </span>
  );
}

/** What to say about a plan that is not what the session is doing; nothing when it is. */
export function plannedNote(observed?: SessionMode, planned?: DecidedMode): string | undefined {
  return observed && planned && planned !== observed ? `planned ${planned}` : undefined;
}
```

Run: `npx vitest run src/web/chrome/SessionBadge.test.tsx`
Expected: PASS.

- [ ] **Step 3: Write the failing screen tests**

`src/web/chrome/TeamSelect.test.tsx`: import `HarnessesContext` and `SAMPLE_HARNESSES`, and wrap `<TeamSelect …/>` in `renderSelect` with `<HarnessesContext.Provider value={SAMPLE_HARNESSES}>`. Add:

```tsx
const everyFolder = () => SESSIONS.map((r) => ({ ...r, folder: '/Users/dev/code/octo' }));

it('labels every row with its harness and mode, a bare session included', () => {
  renderSelect({ sessions: everyFolder() });
  expect(screen.getAllByTestId('session-badge').map((el) => el.textContent)).toEqual([
    'claude · teammates', 'claude · subagents', 'claude · solo',
  ]);
});

it('writes a plan after the title only on a row doing something else', () => {
  renderSelect({
    sessions: everyFolder().map((r) => ({ ...r, plannedMode: 'teammates' as const })),
  });
  const notes = screen.getAllByRole('option').map((row) => within(row).queryByTestId('planned-mode')?.textContent);
  expect(notes).toEqual([undefined, 'planned teammates', 'planned teammates']);
});

it('labels the trigger, and says a differing plan in its name and its tooltip', () => {
  renderSelect({ open: false, harness: 'claude', mode: 'solo', plannedMode: 'teammates' });
  const trigger = screen.getByTestId('team-trigger');
  expect(within(trigger).getByTestId('session-badge')).toHaveTextContent('claude · solo');
  expect(trigger).toHaveAttribute('title', 'planned teammates');
  expect(trigger).toHaveAccessibleName(/claude · solo, planned teammates session-98b0b4a7/);
});

it('drops the label while no session is selected', () => {
  renderSelect({ open: false, harness: 'claude', mode: 'teammates' }, { dismissed: true });
  expect(screen.queryByTestId('session-badge')).toBeNull();
});
```

The rows sort busy first, then by title, which gives that order. `renderSelect` has no `team-wordmark` element, so the name starts at the label.

`src/web/chrome/StatusBar.test.tsx`: in "renders the mark and the team name", expect the accessible name `'team8-ai claude · teammates session-98b0b4a7'`, and `screen.getByTestId('session-mode').textContent` to be `'teammates'` in place of `team-mode`.

`src/web/views/Workflow.test.tsx`: `renderWorkflow` passes `harness="claude"` and `observedMode={extra.observedMode ?? 'workflow'}`, with `observedMode?: SessionMode` added to the type of `extra`. The badge test reads `session-mode`. Add:

```tsx
  it('keeps the session’s own mode over a run opened from a team', () => {
    renderWorkflow(FINISHED, { observedMode: 'teammates' });
    expect(screen.getByTestId('session-mode').textContent).toBe('teammates');
  });
```

`src/web/App.test.tsx`: `team-mode` becomes `session-mode` in all six places. In "draws workflow mode instead of the team shell", add `observedMode: 'workflow'` to the emitted state. In "draws the run named in the URL even when the frame says team", expect `'teammates'`: the screen shows the run, the session is still a team. Add:

```tsx
it('says the same harness and mode in the header, the picker and the sessions page', async () => {
  stubFetch();
  render(<App />);
  act(() => MockEventSource.last().emit('snapshot', sampleTeamState()));
  const header = within(screen.getByTestId('team-trigger')).getByTestId('session-badge').textContent;
  expect(header).toBe('claude · teammates');
  fireEvent.click(screen.getByTestId('team-trigger'));
  const current = screen.getByTestId('team-list').querySelector('[aria-selected="true"]') as HTMLElement;
  expect(within(current).getByTestId('session-badge').textContent).toBe(header);
});
```

Task 5 extends that last test to the sessions page.

Run: `npx vitest run src/web/chrome src/web/views/Workflow.test.tsx src/web/App.test.tsx`
Expected: FAIL, no `session-badge` in the picker.

- [ ] **Step 4: Use it in `TeamSelect.tsx`**

Delete `KIND_STYLE` and `kindOf`. Import `SessionBadge` and `plannedNote` from `./SessionBadge`, and the types `DecidedMode`, `HarnessId` and `SessionMode`. In `TeamSelectProps`, replace `mode?: string` with:

```ts
  harness?: HarnessId;
  /** The session's observed mode, `state.observedMode`. */
  mode?: SessionMode;
  /** Said only when it differs from `mode`. */
  plannedMode?: DecidedMode;
```

Destructure `harness` and `plannedMode` beside `mode`, and after `folderSpan`:

```ts
  const planned = plannedNote(mode, plannedMode);
  const labelled = !watch.dismissed && (harness !== undefined || mode !== undefined);
```

In `renderRow`, the whole conditional pill becomes `<SessionBadge harness={row.harness} mode={row.observedMode} />`, with its comment reduced to `{/* Canvas: every row leads with what it is, then the goal. */}`. After the title span:

```tsx
          {rowPlanned && (
            <span data-testid="planned-mode" style={{ color: 'var(--color-neutral-600)', fontSize: '10px', whiteSpace: 'nowrap', flex: 'none' }}>
              {rowPlanned}
            </span>
          )}
```

with `const rowPlanned = plannedNote(row.observedMode, row.plannedMode);` beside `rowId`.

On the trigger, `aria-labelledby` becomes `"team-wordmark team-trigger-kind team-trigger-name"`, `title` becomes `switching ? 'switching session…' : labelled ? planned : undefined`, and the `{mode && (…)}` pill becomes:

```tsx
        {labelled && (
          <span id="team-trigger-kind" style={{ flex: 'none' }}>
            <SessionBadge harness={harness} mode={mode} size="trigger" />
            {/* Heard, not drawn: the bar has no room for it, and the tooltip carries it. */}
            {planned && <span style={VISUALLY_HIDDEN}>{`, ${planned}`}</span>}
          </span>
        )}
```

Above the component:

```ts
const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap',
};
```

and add `type CSSProperties` to the React import.

- [ ] **Step 5: Pass the fields from the three shells**

`StatusBar.tsx`: `harness={state.harness}`, `mode={state.observedMode}`, `plannedMode={state.plannedMode}`.

`Workflow.tsx`: add to `WorkflowProps`

```ts
  harness?: HarnessId;
  /** The session's, not the screen's: a run opened from a team belongs to a team. */
  observedMode?: SessionMode;
  plannedMode?: DecidedMode;
```

destructure them, and replace `mode="workflow"` with `harness={harness} mode={observedMode} plannedMode={plannedMode}`.

`App.tsx`: import `HarnessesContext`; add `const NO_HARNESSES: readonly HarnessInfo[] = [];` at module level; pass `harness={state.harness}`, `observedMode={state.observedMode}` and `plannedMode={state.plannedMode}` to `<Workflow>`. Wrap each of the three returns that follow the `if (!state)` one, directly inside its outer fragment and leaving `{splash}` outside:

```tsx
<HarnessesContext.Provider value={state.harnesses ?? NO_HARNESSES}>
  …
</HarnessesContext.Provider>
```

- [ ] **Step 6: Run the checks**

Run: `npx tsc --noEmit && npx vitest run src/web`
Expected: PASS.

Run: `grep -rnE "KIND_STYLE|kindOf\(row|team-mode'|team-kind" src/web`
Expected: no output.

- [ ] **Step 7: Commit**

```bash
git add src/web/state/useHarnesses.ts src/web/chrome/SessionBadge.tsx src/web/chrome/SessionBadge.test.tsx src/web/chrome/TeamSelect.tsx src/web/chrome/TeamSelect.test.tsx src/web/chrome/StatusBar.tsx src/web/chrome/StatusBar.test.tsx src/web/views/Workflow.tsx src/web/views/Workflow.test.tsx src/web/App.tsx src/web/App.test.tsx src/web/test/state-fixture.ts
git commit -m "feat(web): name the harness and the mode in the header and the picker

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Draw harness and mode on the sessions page

**Files:**
- Modify: `src/web/views/Sessions.tsx`
- Modify: `src/web/views/Sessions.test.tsx`

**Interfaces:**
- Consumes: `SessionBadge`, `plannedNote` from Task 4; `harness`, `observedMode`, `plannedMode` on both row types.
- Produces: nothing later tasks read.

- [ ] **Step 1: Write the failing tests**

In `src/web/views/Sessions.test.tsx`, import `HarnessesContext` from `../state/useHarnesses` and `SAMPLE_HARNESSES` from `../test/state-fixture`, and wrap `<Sessions …/>` in `show` with `<HarnessesContext.Provider value={SAMPLE_HARNESSES}>`. Add:

```tsx
const badges = (section: string) =>
  within(screen.getByTestId(section)).queryAllByTestId('session-badge').map((el) => el.textContent);

it('labels every session with its harness and mode, live and ended', async () => {
  listing = [past(1, { observedMode: 'workflow' }), past(2)];
  await show();
  expect(badges('sessions-live')).toEqual(['claude · teammates', 'claude · subagents', 'claude · solo']);
  expect(badges('sessions-ended')).toEqual(['claude · workflow', 'claude · solo']);
});

it('writes a plan after the title only when the session did something else', async () => {
  listing = [past(1, { observedMode: 'subagents', plannedMode: 'subagents' }), past(2, { plannedMode: 'teammates' })];
  await show();
  expect(screen.getAllByTestId('planned-mode').map((el) => el.textContent)).toEqual(['planned teammates']);
  expect(titles('sessions-ended')).toEqual(['ended 1', 'ended 2']);
});
```

In `src/web/App.test.tsx`, in "says the same harness and mode in the header, the picker and the sessions page", replace `stubFetch()` with `stubListing()` (defined further down the file), which answers `/api/sessions`, and add at the end. The logo is clicked by its test id because the picker's footer shares its name:

```tsx
  fireEvent.click(screen.getByTestId('bar-wordmark'));
  const row = within(await screen.findByTestId('sessions-live')).getByText('agents-team-console-design').closest('[role="option"]') as HTMLElement;
  expect(within(row).getByTestId('session-badge').textContent).toBe(header);
```

Run: `npx vitest run src/web/views/Sessions.test.tsx src/web/App.test.tsx`
Expected: FAIL, no `session-badge` on the page.

- [ ] **Step 2: Draw the column**

In `src/web/views/Sessions.tsx`, import `plannedNote` and `SessionBadge` from `../chrome/SessionBadge`. In `ROW`, the columns become:

```ts
  gridTemplateColumns: '12px minmax(0, 2.4fr) 124px minmax(0, 1fr) minmax(0, 1.2fr) 88px 96px',
```

124px holds `claude · teammates`, the longest label, at the badge's 9px. In `row`, beside `selected`:

```ts
    const planned = plannedNote(r.observedMode, r.plannedMode);
```

and the title cell becomes two, the first keeping the title free to shorten before the note does:

```tsx
        <span style={{ minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span data-testid="session-title" title={r.title} style={{ ...CELL, color: 'var(--color-text)' }}>{r.title}</span>
          {planned && <span data-testid="planned-mode" style={{ ...QUIET, fontSize: 10, whiteSpace: 'nowrap', flex: 'none' }}>{planned}</span>}
        </span>
        <span style={CELL}><SessionBadge harness={r.harness} mode={r.observedMode} /></span>
```

- [ ] **Step 3: Run the checks**

Run: `npx tsc --noEmit && npx vitest run src/web`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/web/views/Sessions.tsx src/web/views/Sessions.test.tsx src/web/App.test.tsx
git commit -m "feat(web): name the harness and the mode on the sessions page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Document the label and check it in a real browser

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces: nothing.

- [ ] **Step 1: Update the README**

Replace the paragraph under "## Three modes, one screen" that starts "What's running decides the mode" with:

```markdown
What's running decides the mode. Two or more teammates make a team, a `Workflow`
call gets its own mode with no roster at all, and any other session opens in
subagents mode.

Every session, live or ended, carries a label naming the harness that runs it
and the furthest mode it reached: `claude · teammates`, `claude · workflow`,
`claude · subagents`, or `claude · solo` for one that never started an agent. It
is the same label in the header, the picker and `/sessions`. When a batch was
planned for another mode than the one it is running in, the row says so, as in
`planned teammates`.
```

- [ ] **Step 2: Run everything**

Run: `npx tsc --noEmit && npx vitest run`
Expected: PASS.

- [ ] **Step 3: Check it in a real browser**

The test environment has no layout, so widths are checked here. Write the script below to a new folder from `mktemp -d`, outside the repo, and run it from the repo root with `node <folder>/check.mjs "$PWD"`. It builds a throwaway Claude home, starts its own server and its own Vite on free ports, and stops only what it started.

```js
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = process.argv[2];
const { chromium } = await import(pathToFileURL(path.join(repo, 'node_modules/playwright/index.mjs')).href);
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'badge-home-'));
const shots = await fs.mkdtemp(path.join(os.tmpdir(), 'badge-shots-'));
const children = [];
const start = (cmd, args, opts = {}) => {
  const child = spawn(cmd, args, { cwd: repo, stdio: 'ignore', ...opts });
  children.push(child);
  return child;
};
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const until = async (url) => {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${url} never answered`);
};
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) process.exitCode = 1; };

const CWD = path.join(home, 'work', 'a-project');
const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';
const SOLO = 'bbbbbbbb-0000-4000-8000-000000000002';
const ENDED = 'cccccccc-0000-4000-8000-000000000003';
const LONG = 'a session name far longer than the header has room for';
const project = path.join(home, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'));
const put = async (file, body) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof body === 'string' ? body : JSON.stringify(body));
};
const line = (o) => `${JSON.stringify({ cwd: CWD, entrypoint: 'cli', gitBranch: 'main', timestamp: new Date().toISOString(), uuid: crypto.randomUUID(), ...o })}\n`;
const said = (text) => line({ type: 'user', message: { role: 'user', content: text } });
const plan = line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: 'docs/team8-ai/runs/x.md', content: 'mode: teammates — chosen' } }] } });

try {
  await fs.mkdir(CWD, { recursive: true });
  for (const [id, name] of [[TEAM, LONG], [SOLO, 'notes cleanup']]) {
    const pid = start('sleep', ['600']).pid;
    await put(path.join(home, 'sessions', `${pid}.json`), { pid, sessionId: id, cwd: CWD, status: 'busy', name });
  }
  await put(path.join(home, 'teams', 'session-aaaaaaaa', 'config.json'), {
    name: 'session-aaaaaaaa', createdAt: Date.now(), leadAgentId: 'team-lead@session-aaaaaaaa', leadSessionId: TEAM,
    members: ['team-lead', 'probe'].map((name) => ({ agentId: `${name}@session-aaaaaaaa`, name, joinedAt: Date.now(), tmuxPaneId: 'in-process', subscriptions: [], cwd: CWD })),
  });
  await put(path.join(project, `${TEAM}.jsonl`), said('lead a team'));
  await put(path.join(project, `${SOLO}.jsonl`), said('tidy the notes') + plan);
  await put(path.join(project, `${ENDED}.jsonl`), said('ran a workflow'));
  await put(path.join(project, ENDED, 'workflows', 'wf_done.json'), { runId: 'wf_done' });

  const port = await freePort();
  const web = await freePort();
  start('node_modules/.bin/tsx', ['src/server/index.ts', '--claude-home', home, '--port', String(port), '--session', TEAM]);
  start('node_modules/.bin/vite', ['--port', String(web), '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, CONSOLE_PORT: String(port) } });
  await Promise.all([until(`http://127.0.0.1:${port}/health`), until(`http://127.0.0.1:${web}/`)]);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1180, height: 800 } });
  await page.goto(`http://127.0.0.1:${web}/s/${TEAM}`);
  const trigger = page.getByTestId('team-trigger');
  await trigger.getByText('teammates').waitFor();
  await trigger.getByText(LONG).waitFor();
  check((await trigger.getByTestId('session-badge').textContent()) === 'claude · teammates', 'header label');
  const name = await page.getByTestId('team-trigger-name').boundingBox();
  check(name.width <= 147, `session name stays within 146px (${name.width})`);
  const bar = await page.getByTestId('bar').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const right = Math.max(...[...el.querySelectorAll('button, span')].filter((c) => c.getClientRects().length).map((c) => c.getBoundingClientRect().right));
    return { scroll: el.scrollWidth, client: el.clientWidth, right, edge: box.right };
  });
  check(bar.scroll <= bar.client + 1 && bar.right <= bar.edge + 1, `header fits at 1180px (${JSON.stringify(bar)})`);
  await page.screenshot({ path: path.join(shots, 'header.png') });

  await trigger.click();
  const soloRow = page.getByRole('option').filter({ hasText: 'notes cleanup' });
  await soloRow.waitFor();
  check((await soloRow.getByTestId('session-badge').textContent()) === 'claude · solo', 'picker label on a bare session');
  check((await soloRow.getByTestId('planned-mode').textContent()) === 'planned teammates', 'picker says the differing plan');
  await page.screenshot({ path: path.join(shots, 'picker.png') });

  await page.goto(`http://127.0.0.1:${web}/sessions`);
  const ended = page.getByTestId('sessions-ended').getByRole('option');
  await ended.first().waitFor();
  check((await ended.getByTestId('session-badge').textContent()) === 'claude · workflow', 'ended session label');
  const clipped = await page.getByTestId('session-badge').evaluateAll((els) => els.filter((e) => e.parentElement.scrollWidth > e.parentElement.clientWidth + 1).length);
  check(clipped === 0, 'no label is cut off on the sessions page');
  await page.screenshot({ path: path.join(shots, 'sessions.png') });
  await browser.close();
  console.log(`screenshots in ${shots}`);
} finally {
  for (const child of children) child.kill('SIGTERM');
  await fs.rm(home, { recursive: true, force: true });
}
```

Expected: every line says PASS. Open the three screenshots and look at them: the label, the long name and the plan note must be readable and not overlap. If a check fails, find the cause in the code. Change the script only when the script itself is wrong, and say so in your report.

- [ ] **Step 4: Check the tree and commit**

Run: `git status --porcelain`
Expected: only `README.md`. `plugin/dist` is not modified, since nothing here builds it.

```bash
git add README.md
git commit -m "docs: say what a session's label means

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
