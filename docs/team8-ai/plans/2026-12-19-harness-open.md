# Open and Follow a Session Through the Adapter: Implementation Plan

> **For agentic workers:** this plan is executed by agents that `team8-ai:run` dispatches from the shared task list. Read your own task section. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The server opens, loads and follows any session by asking its harness adapter, and knows none of Claude Code's files or rules, with no visible change.

**Architecture:** The file reader and the team rules move under `src/server/harness/claude/`. The harness contract gains `look()` (what a session opens as), `open()` (a feed that writes events and hands back an opaque resume marker), `initial()` and `workflowScript()`. `src/server/index.ts` keeps the switch, the fence, the store and the read-only tabs, and reaches harnesses only through the registry.

**Tech Stack:** Node 22, TypeScript, vitest, Playwright for the final check.

**Spec:** `docs/team8-ai/specs/2026-12-19-harness-open-design.md`

## Global Constraints

- A refactor: the operator sees no difference. Event kinds, payloads and the logs on disk do not change.
- The order of operations in a switch does not change: announce, bump the generation, leave the old target, point the store, set the lead and the facts, open the feed, load it, hand the tabs over, publish.
- A Claude Code session key is its bare id. Any other is `<harness>__<id>`. `SAFE_SEGMENT` in `src/server/http.ts` is not loosened.
- Out of scope: hooks and approvals (#5); mailbox, brief, resume command and the automated folder check (#6); `src/server/measure/`; setup.
- Existing tests keep their cases and expectations. Only imports change, except where this plan names a function whose signature is gone.
- Comments that explain why code is the way it is move with the code.
- Gate for every task: `npx vitest run <your test files>` and `npx tsc --noEmit` clean. The last task runs the whole suite.
- Never touch the console on port 4823 or the real `~/.claude`; tests use temporary homes and port 0.
- Do not edit or commit `plugin/dist`, and do not bump the plugin version: CI does both.
- `docs/team8-ai/` is git-ignored but tracked: add files there with `git add -f <path>`.
- Commit after every task, by path. End the message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

| File | Responsibility |
|---|---|
| `src/server/harness/contract.ts` | The types every adapter answers with: listing, target, look, feed |
| `src/server/harness/registry.ts` | Finds the adapter for a key; asks them in order |
| `src/server/harness/fake.testkit.ts` (new) | A file-backed fake adapter, free of vitest so a spawned server can use it |
| `src/server/harness/fake-server.testkit.ts` (new) | The server with the fake adapter beside Claude Code's |
| `src/server/harness/contract.testkit.ts` | The suite every adapter passes |
| `src/server/harness/claude/index.ts` | The Claude adapter: wires the files below to the contract |
| `src/server/harness/claude/look.ts` (new) | What a Claude session opens as, and its facts |
| `src/server/harness/claude/teams.ts` (was `src/server/watch.ts`) | Which team a session drives, which one `auto` shows |
| `src/server/harness/claude/files.ts` (was `src/server/ingest/files.ts`) | Reads a session's files into events |
| `src/server/harness/claude/workflow-agents.ts` (was in `src/server/ingest/`) | Reads workflow agents' spend |
| `src/server/harness/claude/workflow-files.ts` (new) | Parses a run's journal and snapshot |
| `src/server/workflow.ts` | Folds runs and picks the screen |
| `src/server/index.ts` | Switch, fence, store, tabs, follower |

---

### Task 1: Move Claude Code's file reader and team rules into the adapter

**Files:**
- Move: `src/server/ingest/files.ts` and `files.test.ts` → `src/server/harness/claude/`
- Move: `src/server/ingest/workflow-agents.ts` and `workflow-agents.test.ts` → `src/server/harness/claude/`
- Move: `src/server/watch.ts` and `watch.test.ts` → `src/server/harness/claude/teams.ts` and `teams.test.ts`
- Create: `src/server/harness/claude/workflow-files.ts`, `src/server/harness/claude/workflow-files.test.ts`
- Modify: `src/server/workflow.ts`, `src/server/workflow.test.ts`, `src/server/index.ts` (imports), `src/server/index.wiring.test.ts` (import), `src/server/harness/claude/discovery.ts` (import), `src/server/project.ts:202` and `src/server/watch/tail.test.ts:189` (comments), `vitest.config.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: the same exports at new paths. `./harness/claude/files`: `startFileIngest(store, config): FileIngest`, `FileIngest`, `IngestPaths`, `agentOfTranscript`, `TAIL_POLL_MS`. `./harness/claude/teams`: `teamOfSession`, `autoTeam`. `./harness/claude/workflow-files`: `parseWorkflowJournal`, `parseWorkflowRun`, `leanRun`.

This task moves code and changes none. The existing tests are its proof, so no new test is written.

- [ ] **Step 1: Move the files**

```bash
git mv src/server/ingest/files.ts src/server/harness/claude/files.ts
git mv src/server/ingest/files.test.ts src/server/harness/claude/files.test.ts
git mv src/server/ingest/workflow-agents.ts src/server/harness/claude/workflow-agents.ts
git mv src/server/ingest/workflow-agents.test.ts src/server/harness/claude/workflow-agents.test.ts
git mv src/server/watch.ts src/server/harness/claude/teams.ts
git mv src/server/watch.test.ts src/server/harness/claude/teams.test.ts
```

`src/server/ingest/hooks.ts` and `ask-context.ts` stay where they are. So does the folder `src/server/watch/`.

- [ ] **Step 2: Split the workflow parsers out of `workflow.ts`**

Create `src/server/harness/claude/workflow-files.ts`. Cut these from `src/server/workflow.ts` and paste them in the same order, with their comments, unchanged: `Bag`, `bagOf`, `str`, `num`, `arr`, `resultText`, `RUN_STATUS`, `agentStateOf`, `agentOf`, `opt`, `phasesOf`, `parseWorkflowJournal`, `parseWorkflowRun`, `leanRun`. Its imports are:

```ts
import type { WorkflowAgent, WorkflowAgentState, WorkflowPhase, WorkflowRun } from '../../../shared/domain';
```

`src/server/workflow.ts` keeps `foldWorkflows` and `modeOf`, and starts with:

```ts
import type { ConsoleMode, WorkflowRun } from '../shared/domain';
import type { StoredEvent } from './store';
import { attachWorkflowUsage, type WorkflowUsagePayload } from '../shared/workflow-usage';
```

- [ ] **Step 3: Split its tests the same way**

Create `src/server/harness/claude/workflow-files.test.ts`. Move the `parseWorkflowRun`, `parseWorkflowJournal` and `leanRun` describes into it from `src/server/workflow.test.ts`, with the `FIXTURES` constant and the `snapshot()` helper. It starts with:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { leanRun, parseWorkflowJournal, parseWorkflowRun } from './workflow-files';
```

`workflow.test.ts` keeps the other describes and imports only `foldWorkflows` and `modeOf` from `./workflow`, plus the types it still uses. If a describe that stays calls `snapshot()` or a parser, keep the helper there too and import the parser from `./harness/claude/workflow-files`.

- [ ] **Step 4: Fix the imports**

In the moved files a path that went up one level to `src/server` now goes up two, and one that went up two to `src` goes up three:

| In | Before | After |
|---|---|---|
| `files.ts`, `files.test.ts`, `workflow-agents.ts`, `workflow-agents.test.ts` | `'../store'`, `'../project'`, `'../watch/tail'`, `'../watch/jsonfile'`, `'../log'`, `'../lifecycle'` | `'../../store'`, `'../../project'`, `'../../watch/tail'`, `'../../watch/jsonfile'`, `'../../log'`, `'../../lifecycle'` |
| the same four | `'../../shared/…'` | `'../../../shared/…'` |
| `files.ts` | `leanRun, parseWorkflowJournal, parseWorkflowRun` from `'../workflow'` | from `'./workflow-files'` |
| `files.test.ts`, `workflow-agents.test.ts` | `foldWorkflows` from `'../workflow'` | from `'../../workflow'` |
| `teams.ts`, `teams.test.ts` | `'../shared/domain'` | `'../../../shared/domain'` |
| `teams.test.ts` | `'./watch'` | `'./teams'` |
| `discovery.ts` | `'../../watch'` | `'./teams'` |
| `src/server/index.ts` | `'./ingest/files'`, `'./watch'` | `'./harness/claude/files'`, `'./harness/claude/teams'` |
| `src/server/index.wiring.test.ts` | `'./ingest/files'` | `'./harness/claude/files'` |

In `vitest.config.ts`, `'src/server/ingest/files.test.ts'` becomes `'src/server/harness/claude/files.test.ts'`. Without it the watcher tests run beside the others and fail at random.

The comments at `src/server/project.ts:202` and `src/server/watch/tail.test.ts:189` say `ingest/files.ts`; make them say `harness/claude/files.ts`.

Run: `grep -rnE "ingest/files|ingest/workflow-agents|server/watch\.ts|from '\./watch'" src vitest.config.ts`
Expected: no output.

- [ ] **Step 5: Run the moved tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness src/server/workflow.test.ts src/server/ingest src/server/watch src/server/index.wiring.test.ts`
Expected: PASS.

- [ ] **Step 6: Check that nothing but location changed**

Run: `git add -A src/server vitest.config.ts && git diff --cached -M --stat`
Expected: six renames with only import lines changed, and `workflow.ts` losing what `workflow-files.ts` gains. `git status --porcelain` shows nothing outside `src/server` and `vitest.config.ts`.

- [ ] **Step 7: Commit**

```bash
git commit -m "refactor(harness): move Claude Code's file reader into its adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/server vitest.config.ts
```

### Task 2: Ask the adapter what a session opens as

**Files:**
- Create: `src/server/harness/claude/look.ts`, `src/server/harness/fake.testkit.ts`
- Modify: `src/server/harness/contract.ts`, `src/server/harness/contract.testkit.ts`, `src/server/harness/claude/index.ts`, `src/server/index.ts` (the `createClaudeHarness` call)
- Test: `src/server/harness/claude/index.test.ts`, `src/server/harness/registry.test.ts`

**Interfaces:**
- Consumes: `teamOfSession`, `autoTeam` from `./teams` (Task 1).
- Produces, in `contract.ts`: `SessionTarget { key; team?; session; about; members; known }`, `TargetFacts { sessionName?; branch?; observedMode?; plannedMode? }`, `TeamTarget = { target: SessionTarget } | { missing: string }`, `Look { resolve(key); resolveTeam(name); preferred(current); facts(session, members) }`, `WorkflowScript`, `LiveListing.look`, and `Harness.look()`, `Harness.initial({ team?, session? })`, `Harness.workflowScript?(session, runId, known)`.
- Produces: `createClaudeHarness({ home, cwd? })`; `fakeHarness(live?, past?, dir?)`, `liveRow`, `pastRow` in `fake.testkit.ts`, re-exported by `contract.testkit.ts`. `lastWalk()` stays until Task 5.

- [ ] **Step 1: Move the fake adapter to a file without vitest**

A spawned server will load the fake in Task 5, and importing `vitest` outside its runner throws. Create `src/server/harness/fake.testkit.ts` with `liveRow`, `pastRow` and `fakeHarness` cut from `contract.testkit.ts`, unchanged for now, and the imports they need. In `contract.testkit.ts` add:

```ts
export { fakeHarness, liveRow, pastRow } from './fake.testkit';
```

Run: `npx vitest run src/server/harness/registry.test.ts`
Expected: PASS.

- [ ] **Step 2: Write the failing contract tests**

In `contract.testkit.ts`, change the two `toEqual({ rows: [], running: 0 })`-style checks on a listing to `toMatchObject`, since a listing now carries a look. Add `import { parseSessionKey, sessionKey } from '../../shared/harness';` in place of the current import, and these cases after `'lists an ended session as ended only'`:

```ts
    it('says what a session opens as, live or ended', () =>
      inWorld(async ({ harness, live, ended }) => {
        for (const key of [await live(), await ended()]) {
          const target = await harness.look().resolve(key);
          expect(target).toMatchObject({ key, session: key, about: key, members: 1, known: true });
          expect(target.team).toBeUndefined();
          expect((await harness.look().facts(key, 1)).observedMode).toBe('solo');
          expect(await harness.initial({ session: key })).toEqual(target);
        }
      }));

    it('does not know a session with nothing on disk, and can still name it', () =>
      inWorld(async ({ harness }) => {
        const key = sessionKey(harness.info.id, 'nobody');
        expect(await harness.look().resolve(key)).toMatchObject({ key, session: key, known: false });
        expect(await harness.look().facts(key, 1)).not.toHaveProperty('observedMode');
        expect(await harness.initial({})).toBeUndefined();
        expect(await harness.look().preferred('')).toBeUndefined();
        expect(await harness.look().resolveTeam('nobody')).toHaveProperty('missing');
      }));

    it('answers from the read its listing made', () =>
      inWorld(async ({ harness, live }) => {
        const key = await live();
        const { look } = await harness.listLive('');
        expect(await look.resolve(key)).toMatchObject({ key, known: true });
      }));
```

In `src/server/harness/claude/index.test.ts`:
- `world()` builds `createClaudeHarness({ home: dir })`. Its folders are already named as in a Claude home.
- `'counts a headless run as running, and gives it no row'` uses `toMatchObject`.
- Add, with a helper beside `world()`:

```ts
const putTeam = async (dir: string, name: string, leadSessionId: string, members = 2) => {
  await fs.mkdir(path.join(dir, 'teams', name), { recursive: true });
  await fs.writeFile(path.join(dir, 'teams', name, 'config.json'), JSON.stringify({
    name, createdAt: Date.now(), leadAgentId: 'team-lead', leadSessionId,
    members: Array.from({ length: members }, (_, i) => ({ agentId: i ? `a${i}` : 'team-lead', name: i ? `a${i}` : 'team-lead', cwd: CWD })),
  }));
};

it('opens a session as the team it leads, and that team by its name', async () => {
  const w = await world();
  try {
    await w.live();
    await putTeam(w.dir, 'session-mine', LIVE, 3);
    const target = { key: 'session-mine', team: 'session-mine', session: LIVE, about: LIVE, members: 3, known: true };
    expect(await w.harness.look().resolve(LIVE)).toEqual(target);
    expect(await w.harness.look().resolveTeam('session-mine')).toEqual({ target });
    expect(await w.harness.look().preferred('')).toEqual(target);
    expect((await w.harness.look().facts(LIVE, 3)).observedMode).toBe('teammates');
  } finally {
    await w.close();
  }
});

it('follows the session that drives a re-keyed team, whose config names one with no files', async () => {
  const w = await world();
  try {
    await w.live();
    await putTeam(w.dir, 'session-rekeyed', 'no-such-session');
    const subagents = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'), LIVE, 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(path.join(subagents, 'agent-aprobe-1111111111111111.meta.json'), JSON.stringify({
      agentType: 'probe', description: 'x', name: 'a1', spawnDepth: 0, model: 'm', taskKind: 'in_process_teammate', teamName: 'session-rekeyed',
    }));
    expect(await w.harness.look().resolve(LIVE)).toMatchObject({
      key: 'session-rekeyed', session: 'no-such-session', about: LIVE, members: 2, known: true,
    });
  } finally {
    await w.close();
  }
});

it('keeps auto on the live team it shows, though a newer one is live too', async () => {
  const w = await world();
  try {
    await putTeam(w.dir, 'session-old', 'lead-old');
    await putTeam(w.dir, 'session-new', 'lead-new');
    const newest = await w.harness.look().preferred('');
    const other = newest?.key === 'session-old' ? 'session-new' : 'session-old';
    expect((await w.harness.look().preferred(other))?.key).toBe(other);
  } finally {
    await w.close();
  }
});

it('says why a team cannot be opened, and boots waiting on one that is not written yet', async () => {
  const w = await world();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await w.harness.look().resolveTeam('later')).toEqual({ missing: 'no team later' });
    expect(await w.harness.initial({ team: 'later', session: LIVE })).toEqual({
      key: 'later', team: 'later', session: LIVE, about: LIVE, members: 1, known: false,
    });
    await fs.mkdir(path.join(w.dir, 'teams', 'broken'), { recursive: true });
    expect(await w.harness.look().resolveTeam('broken')).toEqual({ missing: 'teams/broken/config.json is missing or unreadable' });
  } finally {
    error.mockRestore();
    await w.close();
  }
});

it('answers the follower without reading the sessions folder again', async () => {
  const w = await world();
  try {
    await w.live();
    const { look } = await w.harness.listLive('');
    const reads = vi.spyOn(fs, 'readdir');
    await look.resolve(LIVE);
    await look.facts(LIVE, 1);
    expect(reads.mock.calls.filter(([dir]) => dir === path.join(w.dir, 'sessions'))).toEqual([]);
  } finally {
    vi.restoreAllMocks();
    await w.close();
  }
});
```

Run: `npx vitest run src/server/harness/claude/index.test.ts src/server/harness/registry.test.ts`
Expected: FAIL, `look is not a function`.

- [ ] **Step 3: Write the contract**

Replace `src/server/harness/contract.ts` with:

```ts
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
```

- [ ] **Step 4: Write the Claude look**

Create `src/server/harness/claude/look.ts`:

```ts
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DecidedMode, TeamSummary } from '../../../shared/domain';
import type { TeamConfig } from '../../../shared/roster';
import { logError } from '../../log';
import { readJsonSafe } from '../../watch/jsonfile';
import type { Look, SessionTarget } from '../contract';
import { forkChainOf, modeOfSession, readSessions, sessionProjectDir, walkTeams, type SessionFacts, type TeamWalk } from './discovery';
import { autoTeam, teamOfSession } from './teams';
import { transcriptMeta } from './transcript-meta';

export interface ClaudeRoots { teams: string; sessions: string; projects: string; tasks: string }

/** `made` is a walk the caller already has; without one, each read waits for a question that needs it. */
export function createLook(roots: ClaudeRoots, made?: TeamWalk): Look {
  let walking = made ? Promise.resolve(made) : undefined;
  let reading: Promise<SessionFacts> | undefined;
  const walk = () => (walking ??= walkTeams(roots.teams, roots.sessions, '', roots.projects));
  const sessions = () => (walking ? walking.then((w) => w.sessions) : (reading ??= readSessions(roots.sessions)));
  // `sessionProjectDir` with '' answers the project folder itself.
  const dirOf = async (id: string) =>
    id === '' ? null : sessionProjectDir(roots.projects, id, (await sessions()).cwds.get(id));
  const targetOf = (team: TeamSummary, asked = '', about = asked): SessionTarget => {
    const session = team.leadSessionId || asked;
    return { key: team.name, team: team.name, session, about: about || session, members: team.members, known: true };
  };

  return {
    async resolve(key) {
      const { teams, drivers } = await walk();
      const team = teamOfSession(teams, drivers, await forkChainOf(roots.projects, key));
      if (!team) return { key, session: key, about: key, members: 1, known: (await dirOf(key)) !== null };
      // Who the frames are about: a fork of a lead shows that lead's team. An
      // ended driver of a re-keyed team is known only by the id that was asked for.
      const driver = drivers.get(team.name) ?? '';
      return targetOf(team, key, (await dirOf(driver)) ? driver : key);
    },

    async resolveTeam(name) {
      let exists = false;
      try {
        exists = (await fs.stat(path.join(roots.teams, name))).isDirectory();
      } catch {
        // Absent, or vanished under us — either way there is nothing to show.
      }
      if (!exists) return { missing: `no team ${name}` };
      const config = await readJsonSafe<TeamConfig>(path.join(roots.teams, name, 'config.json'));
      if (!config || typeof config.name !== 'string' || !Array.isArray(config.members)) {
        logError(`select ${name}`, new Error('config.json is missing or unreadable'));
        return { missing: `teams/${name}/config.json is missing or unreadable` };
      }
      const session = typeof config.leadSessionId === 'string' ? config.leadSessionId : '';
      return { target: { key: name, team: name, session, about: session, members: config.members.length, known: true } };
    },

    async preferred(current) {
      const { teams } = await walk();
      const team = teams.find((t) => t.name === current && t.members >= 2 && t.live) ?? autoTeam(teams);
      return team && targetOf(team);
    },

    async facts(session, members) {
      if (session === '' && members < 2) return {};
      const { names } = await sessions();
      const dir = await dirOf(session);
      const meta: { title?: string; branch?: string; mode?: DecidedMode } = dir ? await transcriptMeta(`${dir}.jsonl`) : {};
      return {
        sessionName: names.get(session) ?? meta.title,
        branch: meta.branch,
        plannedMode: meta.mode,
        ...(dir || members >= 2 ? { observedMode: (await modeOfSession(dir, members)).observedMode } : {}),
      };
    },
  };
}
```

- [ ] **Step 5: Wire it into both adapters**

In `src/server/harness/claude/index.ts`, replace `ClaudeRoots` and the head of `createClaudeHarness`, and add the three members. `countRunning`, `CLAUDE_INFO`, `running` and `listPast` stay as they are:

```ts
export interface ClaudeOptions {
  home: string;
  /** Where the console was started: the fallback for finding the lead session's files. */
  cwd?: string;
}

export function createClaudeHarness({ home, cwd }: ClaudeOptions): ClaudeHarness {
  const roots: ClaudeRoots = {
    teams: path.join(home, 'teams'),
    sessions: path.join(home, 'sessions'),
    projects: path.join(home, 'projects'),
    tasks: path.join(home, 'tasks'),
  };
  let walk: TeamWalk | undefined;
  return {
    info: CLAUDE_INFO,
    lastWalk: () => walk,
    look: () => createLook(roots),
    async listLive(current) {
      try {
        const listing = await listLive(roots.teams, roots.sessions, roots.projects, current);
        const running = countRunning(listing.walk.sessions);
        walk = listing.walk;
        return { rows: listing.rows, running, look: createLook(roots, listing.walk) };
      } catch (err) {
        walk = undefined;
        throw err;
      }
    },
    async initial({ team, session }) {
      const look = createLook(roots);
      if (team) {
        const found = await look.resolveTeam(team);
        // The launcher names a team before the spawn that writes its config.
        // Any other team on disk would be the wrong one, so this one is waited for.
        return 'target' in found
          ? found.target
          : { key: team, team, session: session ?? '', about: session ?? '', members: 1, known: false };
      }
      return session ? look.resolve(session) : look.preferred('');
    },
    async workflowScript(session, runId, known) {
      const { cwds } = await readSessions(roots.sessions);
      const dir = await sessionProjectDir(roots.projects, session, cwds.get(session) ?? cwd);
      return dir ? workflowScriptOf(dir, runId, known) : null;
    },
    // running and listPast, unchanged
  };
}
```

Import `path`, `createLook` and `ClaudeRoots` from `./look`, and `sessionProjectDir`, `workflowScriptOf` from `./discovery`.

In `fake.testkit.ts`, `fakeHarness` takes a third parameter and answers the new questions. Its signature and new members:

```ts
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseSessionKey } from '../../shared/harness';
import type { Harness, Look } from './contract';

/** An adapter over two arrays, and `dir` for what its sessions said. Replace a method to make it fail. */
export function fakeHarness(live: SessionRow[] = [], past: PastSession[] = [], dir = ''): Harness {
  const fileOf = (key: string) => path.join(dir, `${parseSessionKey(key).id}.jsonl`);
  const rowOf = (key: string) => [...live, ...past].find((r) => r.id === key);
  const look: Look = {
    resolve: async (key) => ({
      key, session: key, about: key, members: 1, known: rowOf(key) !== undefined || (dir !== '' && existsSync(fileOf(key))),
    }),
    resolveTeam: async (name) => ({ missing: `no team ${name}` }),
    preferred: async () => undefined,
    facts: async (session) => {
      const row = rowOf(session);
      return row ? { sessionName: row.title, observedMode: row.observedMode } : {};
    },
  };
  return {
    // info, running and listPast, unchanged
    listLive: async (current) => ({ rows: live.map((r) => ({ ...r, current: r.id === current })), running: live.length, look }),
    look: () => look,
    initial: async ({ session }) => (session ? look.resolve(session) : undefined),
  };
}
```

In `src/server/index.ts` the call becomes `createClaudeHarness({ home: cli.claudeHome, cwd: cli.cwd })`. Nothing else there changes in this task.

- [ ] **Step 6: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness/claude/index.test.ts src/server/harness/registry.test.ts src/server/index.wiring.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/server/harness/claude/look.ts src/server/harness/fake.testkit.ts
git commit -m "feat(harness): ask the adapter what a session opens as

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/server/harness src/server/index.ts
```

### Task 3: Open a session through the adapter

**Files:**
- Modify: `src/server/harness/contract.ts`, `src/server/harness/contract.testkit.ts`, `src/server/harness/fake.testkit.ts`, `src/server/harness/claude/index.ts`, `src/server/harness/claude/files.ts` (the `store` parameter's type), `src/server/harness/claude/workflow-agents.ts` (the same)
- Test: `src/server/harness/claude/index.test.ts`, `src/server/harness/registry.test.ts`

**Interfaces:**
- Consumes: `SessionTarget`, `Harness`, `fakeHarness` (Task 2); `startFileIngest` (Task 1).
- Produces, in `contract.ts`: `EventSink = Pick<Store, 'append' | 'replay'>`, `ResumeMarker = unknown`, `OpenOptions { marker?; onTarget?({ team?, session }) }`, `Feed { load(); activity(agent); close(): ResumeMarker }`, `Harness.open(target | undefined, sink, options?)`.

- [ ] **Step 1: Write the failing contract tests**

In `src/server/harness/contract.testkit.ts`, `HarnessWorld` gains three members:

```ts
  /** One line of a session's history in this harness's own shape, in which the agent says `text`. */
  record(text: string): string;
  /** A line of a kind no version of the adapter knows. */
  strange: string;
  /** Appends to a session's history exactly as given. */
  write(key: string, raw: string): Promise<void>;
```

Add these helpers above `harnessContract`. Import `vi` from `vitest`, `toTranscriptLines` from `'../../shared/transcript'`, the types `TranscriptPayload` from `'../project'` and `StoredEvent` from `'../store'`, and the types `EventSink`, `Feed`, `ResumeMarker` from `./contract`:

```ts
/** Opens a session into memory. `said` counts every event, so a record read twice shows twice. */
async function follow(harness: Harness, key: string | undefined, marker?: ResumeMarker) {
  const events: StoredEvent[] = [];
  const sink: EventSink = {
    append(kind, payload, agent) {
      const ev: StoredEvent = { seq: events.length + 1, ts: Date.now(), kind, agent, payload };
      events.push(ev);
      return ev;
    },
    replay: () => [...events],
  };
  const target = key === undefined ? undefined : await harness.look().resolve(key);
  const feed: Feed = harness.open(target, sink, { marker });
  await feed.load();
  const said = () =>
    events
      .filter((e) => e.kind === 'transcript')
      .flatMap((e) => (e.payload as TranscriptPayload).records)
      .flatMap((r) => toTranscriptLines(r).map((l) => l.text))
      .filter((text) => text.startsWith('said '));
  return { events, feed, said };
}

const arrives = (said: () => string[], texts: string[]) =>
  vi.waitFor(() => expect(said()).toEqual(texts), { timeout: 5000, interval: 25 });
```

Add these cases at the end of the suite:

```ts
    it('loads what was said before it was opened, then follows, each record once', () =>
      inWorld(async ({ harness, live, write, record }) => {
        const key = await live();
        await write(key, record('said one'));
        const { feed, said } = await follow(harness, key);
        try {
          expect(said()).toEqual(['said one']);
          await write(key, record('said two'));
          await arrives(said, ['said one', 'said two']);
          await feed.load();
          await feed.activity('nobody');
          expect(said()).toEqual(['said one', 'said two']);
        } finally {
          feed.close();
        }
      }));

    it('ignores a record it does not know, and waits for a half-written one', () =>
      inWorld(async ({ harness, live, write, record, strange }) => {
        const key = await live();
        await write(key, strange + record('said one'));
        const { feed, said } = await follow(harness, key);
        try {
          expect(said()).toEqual(['said one']);
          const next = record('said two');
          await write(key, next.slice(0, 20));
          await feed.load();
          expect(said()).toEqual(['said one']);
          await write(key, next.slice(20));
          await arrives(said, ['said one', 'said two']);
        } finally {
          feed.close();
        }
      }));

    it('writes nothing once closed, and reads on from its marker when opened again', () =>
      inWorld(async ({ harness, live, write, record }) => {
        const key = await live();
        await write(key, record('said one'));
        const first = await follow(harness, key);
        const marker = first.feed.close();
        const before = first.events.length;
        await write(key, record('said two'));

        const second = await follow(harness, key, marker);
        try {
          await arrives(second.said, ['said two']);
          // Longer than any adapter polls, so a feed still running would have written.
          await new Promise((r) => setTimeout(r, 400));
          expect(first.events).toHaveLength(before);
          expect(second.said()).toEqual(['said two']);
        } finally {
          second.feed.close();
        }
      }));

    it('opens with nothing to show', () =>
      inWorld(async ({ harness }) => {
        const { feed, said } = await follow(harness, undefined);
        expect(said()).toEqual([]);
        feed.close();
      }));
```

The Claude world in `claude/index.test.ts` gains:

```ts
    record: (text: string) =>
      `${JSON.stringify({
        type: 'assistant', uuid: randomUUID(), timestamp: new Date().toISOString(), cwd: CWD,
        message: { role: 'assistant', content: [{ type: 'text', text }] },
      })}\n`,
    strange: `${JSON.stringify({ type: 'from-a-later-version', payload: { a: 1 } })}\n`,
    write: (id: string, raw: string) =>
      fs.appendFile(path.join(projects, CWD.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`), raw),
```

with `import { randomUUID } from 'node:crypto';`. The fake world in `registry.test.ts` becomes file-backed:

```ts
harnessContract('the fake adapter', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-harness-'));
  const live = [] as ReturnType<typeof liveRow>[];
  const past = [] as ReturnType<typeof pastRow>[];
  return {
    harness: fakeHarness(live, past, dir),
    live: async () => (live.push(liveRow()), 'codex__live'),
    ended: async () => (past.push(pastRow()), 'codex__past'),
    record: fakeRecord,
    strange: '{"kind":"from-a-later-version"}\n',
    write: (key, raw) => fs.appendFile(path.join(dir, `${parseSessionKey(key).id}.jsonl`), raw),
    close: () => fs.rm(dir, { recursive: true, force: true }),
  };
});
```

with imports `promises as fs` from `node:fs`, `os`, `path`, `parseSessionKey` from `'../../shared/harness'`, and `fakeRecord` from `./contract.testkit`.

Run: `npx vitest run src/server/harness/claude/index.test.ts src/server/harness/registry.test.ts`
Expected: FAIL, `harness.open is not a function`.

- [ ] **Step 2: Add opening to the contract**

In `contract.ts`, import `type { Store } from '../store'` and add:

```ts
/** Where a feed writes, and what the target's log already holds: a deleted task is found by comparing. */
export type EventSink = Pick<Store, 'append' | 'replay'>;

/** Where a feed stopped reading. Only the adapter that made it knows what is inside. */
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
  /** Reads that agent now: a hook is proof it just did something. An unknown agent is a no-op. */
  activity(agent: string): Promise<void>;
  /** Stops. Work in flight may still write, so a caller that moves on fences its sink. */
  close(): ResumeMarker;
}
```

and to `Harness`, before `workflowScript`:

```ts
  /** Follows `target`. Without one, waits for the first team formed from now on. */
  open(target: SessionTarget | undefined, sink: EventSink, options?: OpenOptions): Feed;
```

- [ ] **Step 3: Open through the Claude adapter**

In `claude/files.ts`, `startFileIngest(store: Store, …)` becomes `startFileIngest(store: EventSink, …)`; in `claude/workflow-agents.ts`, `createWorkflowUsageIngest`'s `store: Store` becomes `store: Pick<EventSink, 'append'>`. Both import `type { EventSink } from '../contract'`, and drop `Store` from their imports if nothing else there uses it. Their bodies do not change.

In `claude/index.ts` add, with `startFileIngest` and the type `FileIngest` from `./files`:

```ts
    open(target, sink, { marker, onTarget } = {}) {
      const ingest = startFileIngest(sink, {
        paths: roots,
        teamName: target?.team,
        leadSessionId: target?.session || undefined,
        sessionOnly: target !== undefined && target.team === undefined,
        // Every team on disk was judged before this target was chosen.
        adoptExistingTeams: false,
        ...(marker as ReturnType<FileIngest['close']> | undefined),
        onTeam: ({ teamName, leadSessionId }) => onTarget?.({ team: teamName, session: leadSessionId }),
        onLeadSession: (session) => onTarget?.({ session }),
      });
      return { load: ingest.sweep, activity: ingest.drainAgent, close: ingest.close };
    },
```

- [ ] **Step 4: Open through the fake adapter**

In `fake.testkit.ts`, export the record builder and add `open` to the returned object. `contract.testkit.ts` re-exports `fakeRecord` with the others:

```ts
export const fakeRecord = (text: string): string => `${JSON.stringify({ kind: 'say', text })}\n`;

const FAKE_POLL_MS = 50;
```

```ts
    open(target, sink, { marker } = {}) {
      let offset = (marker as number | undefined) ?? 0;
      let closed = false;
      // Synchronous, so two reads never overlap.
      const read = () => {
        if (closed || !target || dir === '' || !existsSync(fileOf(target.session))) return;
        const unread = readFileSync(fileOf(target.session)).subarray(offset);
        const whole = unread.subarray(0, unread.lastIndexOf('\n') + 1);
        offset += whole.length;
        const records = whole
          .toString('utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { kind: string; text?: string })
          .filter((r) => r.kind === 'say')
          // No uuid: the projection drops a repeated one, which would hide a record read twice.
          .map((r) => ({
            type: 'assistant',
            timestamp: new Date().toISOString(),
            message: { role: 'assistant', content: [{ type: 'text', text: r.text }] },
          }));
        if (records.length > 0) sink.append('transcript', { agent: FAKE_AGENT, records }, FAKE_AGENT);
      };
      const timer = setInterval(read, FAKE_POLL_MS);
      timer.unref();
      return {
        load: async () => read(),
        activity: async () => read(),
        close: () => {
          closed = true;
          clearInterval(timer);
          return offset;
        },
      };
    },
```

with `export const FAKE_AGENT = 'codex';` beside `fakeRecord`, and `readFileSync` added to the `node:fs` import.

- [ ] **Step 5: Add what only Claude Code does**

In `claude/index.test.ts`:

```ts
it('reports the team a console started on nothing sees formed, and the real lead of a re-keyed one', async () => {
  const w = await world();
  const changes: { team?: string; session: string }[] = [];
  const sink = { append: () => ({ seq: 0, ts: 0, kind: 'roster' as const, payload: {} }), replay: () => [] };
  const feed = w.harness.open(undefined, sink, { onTarget: (t) => changes.push(t) });
  try {
    await feed.load();
    expect(changes).toEqual([]);
    await w.live();
    const subagents = path.join(w.dir, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'), LIVE, 'subagents');
    await fs.mkdir(subagents, { recursive: true });
    await fs.writeFile(path.join(subagents, 'agent-aa1-1111111111111111.meta.json'), JSON.stringify({
      agentType: 'a1', description: 'x', name: 'a1', spawnDepth: 0, model: 'm', taskKind: 'in_process_teammate', teamName: 'session-formed',
    }));
    await putTeam(w.dir, 'session-formed', 'no-such-session');
    await feed.load();
    await vi.waitFor(() => expect(changes).toEqual([{ team: 'session-formed', session: 'no-such-session' }, { session: LIVE }]), { timeout: 5000 });
  } finally {
    feed.close();
    await w.close();
  }
});
```

- [ ] **Step 6: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness`
Expected: PASS. Run the two contract files three times; a case that fails in one of them is a defect, not noise.

- [ ] **Step 7: Commit**

```bash
git commit -m "feat(harness): open and follow a session through the adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/server/harness
```

### Task 4: Let the registry answer for every adapter

**Files:**
- Modify: `src/server/harness/registry.ts`
- Test: `src/server/harness/registry.test.ts`

**Interfaces:**
- Consumes: `Look`, `SessionTarget`, `TeamTarget`, `Harness` (Tasks 2 and 3).
- Produces, on `Registry`: `find(session: string): Harness | undefined`; `listLive(current)` also answers `looks: ReadonlyMap<HarnessId, Look>`; `initial({ team?, session? }): Promise<SessionTarget | undefined>`; `resolveTeam(name): Promise<TeamTarget>`; `preferred(looks, current): Promise<SessionTarget | undefined>`.

- [ ] **Step 1: Write the failing tests**

Append to `src/server/harness/registry.test.ts`, with the types `Look` and `SessionTarget` added to the `./contract` import:

```ts
const target = (key: string): SessionTarget => ({ key, team: key, session: 'lead', about: 'lead', members: 2, known: true });
const lookWith = (over: Partial<Look>): Look => ({ ...fakeHarness().look(), ...over });

it('finds the adapter a session key names, and none for a harness it has no adapter for', () => {
  const claude = claudeLike();
  const codex = fakeHarness();
  const registry = createRegistry([claude, codex]);
  expect(registry.find('a')).toBe(claude);
  expect(registry.find('codex__a')).toBe(codex);
  expect(registry.find('cursor__a')).toBeUndefined();
});

it('gives the look behind each listing, and none for an adapter that failed', async () => {
  const codex = fakeHarness([liveRow()]);
  const { looks } = await createRegistry([claudeLike({ listLive: broken }), codex]).listLive('');
  expect([...looks.keys()]).toEqual(['codex']);
  expect(looks.get('codex')).toBe(codex.look());
});

it('starts on the first adapter with something to show, and asks only its own about a session', async () => {
  const codex = fakeHarness([liveRow()]);
  const registry = createRegistry([claudeLike({ initial: async ({ session }) => (session ? target('wrong') : undefined) }), codex]);
  expect(await registry.initial({ session: 'codex__live' })).toMatchObject({ key: 'codex__live', known: true });
  expect(await registry.initial({})).toBeUndefined();
  const both = createRegistry([claudeLike({ initial: async () => target('mine') }), { ...codex, initial: async () => target('late') }]);
  expect((await both.initial({}))?.key).toBe('mine');
});

it('opens a team by name from whichever adapter has it, or gives the first reason', async () => {
  const teams = { ...fakeHarness().info.capabilities, teams: true };
  const claude = claudeLike({ look: () => lookWith({ resolveTeam: async () => ({ missing: 'config unreadable' }) }) });
  claude.info.capabilities.teams = true;
  const other = { ...fakeHarness(), info: { ...fakeHarness().info, capabilities: teams }, look: () => lookWith({ resolveTeam: async (n) => ({ target: target(n) }) }) };
  expect(await createRegistry([claude, other]).resolveTeam('t')).toEqual({ target: target('t') });
  expect(await createRegistry([claude, fakeHarness()]).resolveTeam('t')).toEqual({ missing: 'config unreadable' });
  expect(await createRegistry([fakeHarness()]).resolveTeam('t')).toEqual({ missing: 'no team t' });
});

it('picks for auto in adapter order, and stays put while an earlier adapter cannot be read', async () => {
  const registry = createRegistry([claudeLike(), fakeHarness()]);
  const none = lookWith({ preferred: async () => undefined });
  const some = lookWith({ preferred: async () => target('theirs') });
  expect((await registry.preferred(new Map([['claude', none], ['codex', some]]), ''))?.key).toBe('theirs');
  expect(await registry.preferred(new Map([['codex', some]]), '')).toBeUndefined();
});
```

`claude.info.capabilities.teams = true` needs its own object: in `claudeLike`, build `info` with `capabilities: { ...base.info.capabilities }`.

Run: `npx vitest run src/server/harness/registry.test.ts`
Expected: FAIL, `registry.find is not a function`.

- [ ] **Step 2: Implement**

In `src/server/harness/registry.ts`, extend the interface:

```ts
export type Looks = ReadonlyMap<HarnessId, Look>;

export interface Registry {
  readonly infos: HarnessInfo[];
  /** The adapter a session key belongs to. */
  find(session: string): Harness | undefined;
  /** `looks` has no entry for an adapter whose listing failed. */
  listLive(current: string): Promise<{ rows: SessionRow[]; looks: Looks } & RunningCount>;
  running(except?: string): Promise<RunningCount>;
  listPast(): Promise<PastSession[]>;
  initial(asked: { team?: string; session?: string }): Promise<SessionTarget | undefined>;
  resolveTeam(name: string): Promise<TeamTarget>;
  /** What `auto` shows; undefined to stay put. */
  preferred(looks: Looks, current: string): Promise<SessionTarget | undefined>;
}
```

In `createRegistry`, above `return`:

```ts
  const find = (session: string) => harnesses.find((h) => h.info.id === parseSessionKey(session).harness);
```

`listLive`'s answer gains one entry, and the object gains the four members:

```ts
        looks: new Map(answers.flatMap(({ id, value }) => (value ? [[id, value.look] as const] : []))),
```

```ts
    find,
    async initial(asked) {
      const own = asked.session && !asked.team ? find(asked.session) : undefined;
      for (const h of own ? [own] : harnesses) {
        const target = await h.initial(asked);
        if (target) return target;
      }
      return undefined;
    },
    async resolveTeam(name) {
      let missing: TeamTarget | undefined;
      for (const h of harnesses) {
        if (!h.info.capabilities.teams) continue;
        const found = await h.look().resolveTeam(name);
        if ('target' in found) return found;
        missing ??= found;
      }
      return missing ?? { missing: `no team ${name}` };
    },
    async preferred(looks, current) {
      for (const h of harnesses) {
        const look = looks.get(h.info.id);
        // Its team may still be the one to show, so a later adapter must not win by default.
        if (!look) return undefined;
        const target = await look.preferred(current);
        if (target) return target;
      }
      return undefined;
    },
```

Import `parseSessionKey` from `'../../shared/harness'` and the types `Look`, `SessionTarget`, `TeamTarget` from `./contract`. Drop the `LiveListing` import if nothing uses it.

- [ ] **Step 3: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness/registry.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(harness): find the adapter for a session and ask them in order

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/server/harness
```

### Task 5: Put the server on the contract

**Files:**
- Modify: `src/server/index.ts`, `src/server/harness/claude/index.ts` (drop `lastWalk`), `src/server/harness/claude/discovery.ts` (drop `discoverTeam`)
- Create: `src/server/harness/fake-server.testkit.ts`
- Test: `src/server/index.wiring.test.ts`, `src/server/harness/claude/index.test.ts`, `src/server/harness/claude/discovery.test.ts`

**Interfaces:**
- Consumes: everything Tasks 2 to 4 produce.
- Produces: `main(argv: string[], extra: readonly Harness[] = []): Promise<number>`.

Read `main` in `src/server/index.ts` whole before you start. Its comments record races that were hit in use; keep each one beside the code it explains.

- [ ] **Step 1: Write the failing server test**

Create `src/server/harness/fake-server.testkit.ts`:

```ts
import path from 'node:path';
import { main } from '../index';
import { fakeHarness, liveRow } from './fake.testkit';

/** The real server with a second harness, whose sessions live in `<claude home>/codex`. */
const args = process.argv.slice(2);
const dir = path.join(args[args.indexOf('--claude-home') + 1], 'codex');
void main(args, [fakeHarness([liveRow({ id: 'codex__demo' })], [], dir)]);
```

In `src/server/index.wiring.test.ts`, `boot` takes a fourth parameter, `entry = ENTRY`, used in place of `ENTRY` in `args`. Add beside `ENTRY`:

```ts
const FAKE_ENTRY = fileURLToPath(new URL('./harness/fake-server.testkit.ts', import.meta.url));
```

import `FAKE_AGENT, fakeRecord` from `./harness/fake.testkit`, and add after `'names the harness on the frame and on every row…'`:

```ts
  it('opens a session of another harness, follows it, and comes back to it with no record twice', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.writeFile(
      path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`),
      assistantLine('44444444-4444-4444-4444-444444444444', SOLO_LINE),
    );
    await fs.mkdir(path.join(dir, 'codex'), { recursive: true });
    const history = path.join(dir, 'codex', 'demo.jsonl');
    await fs.writeFile(history, fakeRecord('said one'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null, FAKE_ENTRY);

    expect((await sessionsOf(url)).map((r) => r.id).sort()).toEqual([SOLO_SESSION, 'codex__demo'].sort());
    expect((await selectSession(url, 'codex__nobody')).status).toBe(404);

    expect((await selectSession(url, 'codex__demo')).status).toBe(200);
    const opened = await snapshot(url);
    expect(opened.harness).toBe('codex');
    expect(transcriptOf(opened, FAKE_AGENT)).toEqual(['said one']);
    await fs.appendFile(history, fakeRecord('said two'));
    expect(await waitForLine(url, FAKE_AGENT, 'said two', Date.now() + 5000)).toBe(true);

    expect((await selectSession(url, SOLO_SESSION)).status).toBe(200);
    const back = await snapshot(url);
    expect(back.harness).toBe('claude');
    expect(back.agents.flatMap((a) => a.transcript.map((l) => l.text))).toEqual([SOLO_LINE]);

    await fs.appendFile(history, fakeRecord('said three'));
    expect((await selectSession(url, 'codex__demo')).status).toBe(200);
    expect(transcriptOf(await snapshot(url), FAKE_AGENT)).toEqual(['said one', 'said two', 'said three']);
  }, 30_000);

  it('gives a second tab a read-only view of a session of another harness', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    await liveSession(dir, SOLO_SESSION);
    await fs.mkdir(path.join(dir, 'codex'), { recursive: true });
    const history = path.join(dir, 'codex', 'demo.jsonl');
    await fs.writeFile(history, fakeRecord('said one'));
    const url = await boot(dir, ['--session', SOLO_SESSION], null, FAKE_ENTRY);

    const main = await openTab(url, SOLO_SESSION, 'one');
    const second = await openTab(url, 'codex__demo', 'two');
    try {
      expect(second.first.harness).toBe('codex');
      expect(second.first.readOnly).toBe(true);
      await fs.appendFile(history, fakeRecord('said two'));
      const state = await second.until((s) => transcriptOf(s, FAKE_AGENT).includes('said two'));
      expect(transcriptOf(state, FAKE_AGENT)).toEqual(['said one', 'said two']);
      expect((await snapshot(url)).harness).toBe('claude');
    } finally {
      main.close();
      second.close();
    }
  }, 30_000);
```

Use the helpers as that file defines them: if `emptyHome` already creates one of these folders, or `TeamState` names the read-only flag differently, follow the file.

Run: `npx vitest run src/server/index.wiring.test.ts -t "another harness"`
Expected: FAIL. `main` ignores its second argument, so `codex__demo` is in no listing.

- [ ] **Step 2: Build the registry and boot through it**

`main` becomes `export async function main(argv: string[], extra: readonly Harness[] = []): Promise<number>`, with the line `/** \`extra\` adapters come after Claude Code's. Only tests pass any. */` above it. The block from `const teamsRoot` to `const store` becomes:

```ts
  // The mailbox still writes there itself, until messaging moves behind the adapter (#6).
  setTeamsRoot(path.join(cli.claudeHome, 'teams'));
  const claude = createClaudeHarness({ home: cli.claudeHome, cwd: cli.cwd });
  const registry = createRegistry([claude, ...extra]);

  // A team can be named before its config.json is written (the launcher
  // announces before the spawn that creates it); the feed below picks it up.
  const booted = await registry.initial({ team: cli.team, session: cli.session });
  let leadSessionId = booted?.session || undefined;

  const store = openStore(cli.dbPath, booted?.team ?? '');
```

`currentTeam` starts as `booted?.team ?? ''`, and `currentSession` as `booted?.team ? '' : (leadSessionId ?? '')`.

- [ ] **Step 3: Open feeds instead of ingests**

`carryByTarget`, `ingestPaths` and `startIngest` go. In their place:

```ts
  // What each target's last feed left on close, handed to the next one opened
  // for it: the store keeps the events, this keeps where reading stopped, and a
  // switch back then reads only what was appended since.
  const markers = new Map<string, ResumeMarker>();

  const openTarget = (gen: number, target: SessionTarget | undefined): Feed =>
    // With nothing to show yet, what forms next is a Claude Code team.
    (registry.find(target?.session ?? '') ?? claude).open(target, fencedSink(live, gen, () => generation), {
      marker: target && markers.get(target.key),
      onTarget: ({ team, session }) => {
        if (gen !== generation) return;
        if (team !== undefined) {
          store.setTeam(team);
          currentTeam = team;
        }
        leadSessionId = session;
      },
    });
```

The boot ingest becomes:

```ts
  let feed = openTarget(generation, booted);
  await feed.load();
```

`leadFacts` is typed `TargetFacts`. `ModeFacts` near the top of the file stays, since `modesOnFrame` uses it. `leadFactsOf` and `factsOf` become one function, placed where `leadFactsOf` was:

```ts
  /**
   * The facts a picker row carries, for a target the listing has no row for
   * because its process is not running. Undefined when they cannot be read,
   * which never stops a session from opening.
   */
  const factsOf = async (
    session: string,
    members = 1,
    look: Look | undefined = registry.find(session)?.look(),
  ): Promise<TargetFacts | undefined> => {
    try {
      return await look?.facts(session, members);
    } catch (err) {
      logError(`read ${session}`, err);
      return undefined;
    }
  };
```

- [ ] **Step 4: Read-only tabs**

In `Secondary`, `refresh(read?: SessionFacts)` becomes `refresh(looks: Looks)`, and its comment says `looks` is the follower's own read. `openSecondary` becomes:

```ts
  const openSecondary = async (sessionId: string): Promise<Secondary | null> => {
    const harness = registry.find(sessionId);
    const look = harness?.look();
    const target = await look?.resolve(sessionId);
    if (!harness || !target?.known) return null;
    // An ended session has no row to read these from.
    let ownFacts = (await factsOf(target.about, 1, look)) ?? {};
    const own = openStore(cli.dbPath, '');
    const snapshot = (): TeamState => {
      const events = own.replay();
      const state = project(events, true);
      const workflows = foldWorkflows(events);
      return {
        ...state,
        leadSessionId: state.leadSessionId || target.session,
        harness: parseSessionKey(sessionId).harness,
        harnesses: registry.infos,
        mode: modeOf(state.agents.length, workflows),
        workflows,
        build,
        // Its own session, not the main console's: the tab writes its URL and
        // marks its picker row from these.
        watching: { kind: 'session', id: sessionId },
        leadReachable: false,
        ...modesOnFrame(state, workflows, liveRows && markCurrent(liveRows, sessionId, target.team ?? ''), target.about, target.team, ownFacts),
      };
    };
    const secHub = createStream(snapshot);
    const secFeed = harness.open(target, {
      append(kind, payload, agent) {
        const ev = own.append(kind, payload, agent);
        secHub.publish();
        return ev;
      },
      replay: () => own.replay(),
    });
    await secFeed.load();
    return {
      hub: secHub,
      async refresh(looks) {
        ownFacts = (await factsOf(target.about, 1, looks.get(harness.info.id))) ?? ownFacts;
        secHub.publish();
      },
      close() {
        secFeed.close();
        secHub.close();
        own.close();
      },
    };
  };
```

- [ ] **Step 5: One switch for teams and sessions**

`leaveTarget` keeps its comment and its logic, over the feed and the markers:

```ts
  const leaveTarget = (asked?: string): void => {
    const marker = feed.close();
    if (currentSession !== '' && asked === currentSession) {
      // Its events go with it, so the marker into them is no use to a return.
      markers.delete(currentSession);
      return;
    }
    if (currentSession !== '') store.setTeam(currentSession);
    markers.set(currentTeam || currentSession, marker);
  };
```

`retarget`, `retargetSession`, `moveTo` and the local `Target` type become one function. Merge the two doc comments above it: why the store is re-pointed and the feed rebuilt, and that a session gets a log named for itself while `currentTeam` stays empty.

```ts
  const moveTo = async (target: SessionTarget, facts: TargetFacts, asked?: string, tab?: string): Promise<void> => {
    // Tells the picker a switch is loading, so it shuts instead of offering a
    // pick the select route would refuse.
    hub.publish();
    const gen = ++generation;
    // Only a team can have been formed by the session on screen.
    leaveTarget(target.team === undefined ? undefined : asked);
    store.setTeam(target.key);
    leadSessionId = target.session;
    currentTeam = target.team ?? '';
    currentSession = target.team === undefined ? target.session : '';
    // With the rest of the target, not at the follower's next tick: until then
    // the header would show the session you just left, or a mode worked out
    // from a log that has not been read in yet.
    leadFacts = facts;
    feed = openTarget(gen, target);
    // Answering before the history lands would return a console with no team name
    // — which is also what http.ts's team() reads, so a control request racing
    // that window would throw inside sendToInbox's name guard.
    await feed.load();
    await rehome(target.session, asked, tab);
    hub.publish();
  };

  const shows = (target: SessionTarget): boolean => target.key === (currentTeam || currentSession);

  /** Whether `target` is the team `session` drives; a re-keyed team's config names another lead. */
  const formedBy = async (target: SessionTarget, session: string): Promise<boolean> => {
    if (session === '') return false;
    if (target.session === session) return true;
    return (await registry.find(target.session)?.look().resolve(session))?.team === target.team;
  };
```

In `selectTeam`, the body of the `try` becomes:

```ts
      const found = await registry.resolveTeam(team);
      if ('missing' in found) return { ok: false, reason: 'missing', message: found.missing };
      const { target } = found;
      const asked = (await formedBy(target, currentSession)) ? currentSession : undefined;
      const facts = (await factsOf(target.session, target.members)) ?? {};
      if (watching !== before) return overtaken(team);
      await moveTo(target, facts, asked);
      watch({ kind: 'team', name: team });
      return { ok: true, changed: true };
```

In `selectSession`, from the top of the `try` to the `watching !== before` check:

```ts
      const look = registry.find(sessionId)?.look();
      const target = await look?.resolve(sessionId);
      if (!target?.known) return { ok: false, reason: 'missing', message: `no session ${sessionId}` };
      const facts = shows(target) ? {} : ((await factsOf(target.session, target.members, look)) ?? {});
      if (watching !== before) return overtaken(sessionId);
```

The rest of both functions, with their guards, comments and `finally`, stays as it is.

- [ ] **Step 6: The follower and the routes**

```ts
  /** Where the watch says the console should be; undefined means stay put. */
  const targetOf = async (looks: Looks): Promise<SessionTarget | undefined> => {
    if (watching.kind === 'team') return undefined;
    if (watching.kind === 'auto') return registry.preferred(looks, currentTeam);
    return looks.get(parseSessionKey(watching.id).harness)?.resolve(watching.id);
  };
```

In `followRealTeam`:

```ts
    const { rows, running, complete, looks } = await registry.listLive(currentTeam || currentSession);
```

`const walk = claude.lastWalk()` goes. The facts of a target with no row become:

```ts
    const shown = (currentTeam ? leadSessionId : currentSession) ?? '';
    const facts = mine
      ? { sessionName: mine.title, branch: mine.branch, observedMode: mine.observedMode, plannedMode: mine.plannedMode }
      : ((await factsOf(shown, 1, looks.get(parseSessionKey(shown).harness))) ?? leadFacts);
```

The read-only tabs get `sec?.refresh(looks)`. The end of the function becomes:

```ts
    const asked = watching;
    const target = await targetOf(looks);
    if (!target || shows(target)) return;
    const found = (await factsOf(target.session, target.members, looks.get(parseSessionKey(target.session).harness))) ?? {};
    if (switching || gen !== generation || watching !== asked || shows(target)) return;
    switching = true;
    try {
      logInfo(`following ${target.key}`);
      await moveTo(target, found, asked.kind === 'session' ? asked.id : undefined);
```

Elsewhere: `stop` calls `feed.close()`, `onAgentActivity` calls `void feed.activity(agent)`, and the script route is:

```ts
    // Only the lead session's own runs are searched: that is the session the
    // feed scopes runs to, so a run on the frame is a run under it.
    workflowScript: async (runId: string) => {
      const lead = leadSessionId ?? '';
      const known = new Set(foldWorkflows(store.replay()).map((run) => run.runId));
      return (await registry.find(lead)?.workflowScript?.(lead, runId, known)) ?? null;
    },
```

Comments that say "ingest" for what is now the feed say "feed". Those about the file reader itself stay.

- [ ] **Step 7: Remove what the server no longer needs**

- `claude/index.ts`: drop `ClaudeHarness`, `lastWalk` and the `try`/`catch` that kept the walk; `createClaudeHarness` returns `Harness`. In `claude/index.test.ts`, delete `'keeps the walk its last listing made, for the follower'` and the `lastWalk()` line in `'fails rather than answer zero…'`. The case that a listing's look reads nothing again replaces them.
- `claude/discovery.ts`: delete `DiscoveredTeam`, `toDiscovered`, `discoverTeam` and the imports only they used. In `discovery.test.ts`, the `discoverTeam` describe becomes `describe('the team a console starts on', …)`. Its cases and expectations stay, over this helper, called as `startsOn()`, `startsOn({ team })` or `startsOn({ session })`:

```ts
  /** Null when no team on disk answers: the console then waits, or opens the session itself. */
  const startsOn = async (asked: { team?: string; session?: string } = {}) => {
    const found = await createClaudeHarness({ home: dir }).initial(asked);
    return found?.team !== undefined && found.known ? { teamName: found.team, leadSessionId: found.session } : null;
  };
```

  The `projectSlug` expectation goes, since nothing reads that field, and that case is renamed `'picks the newest team by createdAt'`.
- `index.ts`: drop the imports of `startFileIngest`, `readJsonSafe`, `autoTeam`, `teamOfSession`, `TeamConfig`, `transcriptMeta` and everything from `./harness/claude/discovery`; drop `fs` if nothing else uses it. Add the types `Feed`, `Harness`, `Look`, `ResumeMarker`, `SessionTarget`, `TargetFacts` from `./harness/contract` and `Looks` from `./harness/registry`.

Run: `grep -nE "harness/claude/|projectsRoot|sessionsRoot|walkTeams|readSessions|config\.json" src/server/index.ts`
Expected: no code, only comments about when Claude Code writes `config.json`. The one import from the adapter is `'./harness/claude'`.

- [ ] **Step 8: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness src/server/index.test.ts src/server/index.wiring.test.ts src/server/http.test.ts src/server/http.security.test.ts`
Expected: PASS, with every wiring case that existed before this task unchanged.

- [ ] **Step 9: Check that the new tests can fail**

Make each change, run `npx vitest run src/server/index.wiring.test.ts -t "another harness"`, see it fail, and undo it:
- pass no `marker` in `openTarget`: `said one` and `said two` show twice;
- pass `live` in place of `fencedSink(…)` and skip `feed.close()` in `leaveTarget`: a record of the session you left lands on the one you opened. If this one still passes, append `said late` to `demo.jsonl` right after the switch to the Claude session, wait 200 ms before that snapshot, and keep the change.

Paste both failures in your report.

- [ ] **Step 10: Commit**

```bash
git add src/server/harness/fake-server.testkit.ts
git commit -m "refactor(server): open, follow and switch sessions through their adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/server
```

### Task 6: Check the whole console in a real browser

**Files:** none in the repo, unless a check finds a defect.

**Interfaces:**
- Consumes: everything above.
- Produces: nothing.

- [ ] **Step 1: Run everything**

Run: `npx tsc --noEmit && npx vitest run`
Expected: PASS.

- [ ] **Step 2: Compare the console before and after, in a real browser**

Write the script below to a new folder from `mktemp -d`, outside the repo. It builds one throwaway Claude home with a team, a workflow session and a solo session, then drives the server of the repo you name through it: open, switch, switch back, restart. It prints what the screen's state held at each stop, with times and ports left out.

```js
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [server, out] = process.argv.slice(2).map((p) => path.resolve(p));
const repo = process.cwd();
const { chromium } = await import(pathToFileURL(path.join(repo, 'node_modules/playwright/index.mjs')).href);
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'open-home-'));
await fs.mkdir(out, { recursive: true });
const children = new Set();
const start = (cmd, args, opts = {}) => {
  const child = spawn(cmd, args, { stdio: 'ignore', ...opts });
  children.add(child);
  return child;
};
const stop = (child) => new Promise((resolve) => { children.delete(child); child.on('exit', resolve); child.kill('SIGTERM'); });
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const until = async (what, ok) => {
  for (let i = 0; i < 150; i++) {
    try { if (await ok()) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`never: ${what}`);
};

const CWD = path.join(home, 'work', 'a-project');
const LEAD = 'aaaaaaaa-0000-4000-8000-000000000001';
const SOLO = 'bbbbbbbb-0000-4000-8000-000000000002';
const FLOW = 'cccccccc-0000-4000-8000-000000000003';
const TEAM = 'session-aaaaaaaa';
const project = path.join(home, 'projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'));
const put = async (file, body) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof body === 'string' ? body : JSON.stringify(body));
};
let n = 0;
const line = (o) => `${JSON.stringify({ cwd: CWD, entrypoint: 'cli', gitBranch: 'main', timestamp: new Date(Date.now() - 60_000 + n * 1000).toISOString(), uuid: `uuid-${++n}`, ...o })}\n`;
const says = (text) => line({ type: 'assistant', message: { id: `msg-${n}`, model: 'claude-sonnet-4-5-20250929', role: 'assistant', usage: { input_tokens: 500, output_tokens: 1000 }, content: [{ type: 'text', text }] } });

try {
  await fs.mkdir(CWD, { recursive: true });
  for (const [id, name] of [[LEAD, 'the team'], [SOLO, 'the solo one'], [FLOW, 'the workflow']]) {
    const pid = start('sleep', ['900']).pid;
    await put(path.join(home, 'sessions', `${pid}.json`), { pid, sessionId: id, cwd: CWD, status: 'busy', name });
  }
  const members = ['team-lead', 'probe'].map((name) => ({ agentId: `${name}@${TEAM}`, name, joinedAt: 1, tmuxPaneId: 'in-process', subscriptions: [], cwd: CWD }));
  await put(path.join(home, 'teams', TEAM, 'config.json'), { name: TEAM, createdAt: Date.now(), leadAgentId: `team-lead@${TEAM}`, leadSessionId: LEAD, members });
  await put(path.join(home, 'teams', TEAM, 'inboxes', 'probe.json'), [{ from: 'team-lead', text: 'start with the parser', timestamp: new Date().toISOString(), read: false, type: 'message' }]);
  await put(path.join(home, 'tasks', TEAM, '1.json'), { id: '1', subject: 'Write the parser', description: 'd', status: 'in_progress', owner: 'probe', blocks: [], blockedBy: [] });
  await put(path.join(project, `${LEAD}.jsonl`), says('the lead speaks'));
  await put(path.join(project, LEAD, 'subagents', 'agent-aprobe-1111111111111111.meta.json'), { agentType: 'probe', description: 'x', name: 'probe', spawnDepth: 0, model: 'claude-opus-5', taskKind: 'in_process_teammate', teamName: TEAM });
  await put(path.join(project, LEAD, 'subagents', 'agent-aprobe-1111111111111111.jsonl'), says('the teammate speaks'));
  const dispatch = line({ type: 'assistant', message: { id: 'msg-dispatch', model: 'claude-sonnet-4-5-20250929', role: 'assistant', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { description: 'look around', prompt: 'look', subagent_type: 'Explore' } }] } });
  await put(path.join(project, `${SOLO}.jsonl`), dispatch + says('the solo session speaks'));
  await put(path.join(project, SOLO, 'subagents', 'agent-a2222222222222222.meta.json'), { agentType: 'Explore', description: 'look around', toolUseId: 'toolu_1', spawnDepth: 0 });
  await put(path.join(project, SOLO, 'subagents', 'agent-a2222222222222222.jsonl'), says('the subagent speaks'));
  await put(path.join(project, `${FLOW}.jsonl`), says('the workflow session speaks'));
  await put(path.join(project, FLOW, 'subagents', 'workflows', 'wf_demo', 'journal.jsonl'), `${JSON.stringify({ type: 'started', key: 'k', agentId: 'a3333333333333333', label: 'first', phase: 'Read' })}\n`);

  const web = await freePort();
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const serve = async (session) => {
    const child = start(path.join(repo, 'node_modules/.bin/tsx'), [path.join(server, 'src/server/index.ts'), '--claude-home', home, '--port', String(port), '--session', session], { cwd: server });
    await until('the server answers', async () => (await fetch(`${url}/health`)).ok);
    return child;
  };
  let running = await serve(SOLO);
  start(path.join(repo, 'node_modules/.bin/vite'), ['--port', String(web), '--strictPort', '--host', '127.0.0.1'], { cwd: repo, env: { ...process.env, CONSOLE_PORT: String(port) } });
  await until('vite answers', async () => (await fetch(`http://127.0.0.1:${web}/`)).ok);

  const frame = async () => {
    const abort = new AbortController();
    const reader = (await fetch(`${url}/stream`, { signal: abort.signal })).body.getReader();
    let buf = '';
    while (!buf.includes('\n\n')) buf += new TextDecoder().decode((await reader.read()).value, { stream: true });
    abort.abort();
    return JSON.parse(buf.slice(buf.indexOf('data: ') + 6, buf.indexOf('\n\n')));
  };
  const report = {};
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const visit = async (label, session, ready) => {
    await page.goto(`http://127.0.0.1:${web}/s/${session}`);
    await page.getByTestId('splash').waitFor({ state: 'detached' });
    await until(label, async () => ready(await frame()));
    const s = await frame();
    report[label] = {
      harness: s.harness, mode: s.mode, observedMode: s.observedMode, sessionName: s.sessionName, branch: s.branch, team: s.teamName, leadSessionId: s.leadSessionId,
      tokens: s.totalTokens, cost: s.totalCostUsd,
      agents: s.agents.map((a) => ({ name: a.name, isLead: a.isLead, model: a.model, cost: a.costUsd, split: a.tokenSplit, transcript: a.transcript.map((l) => l.text) })),
      subagents: Object.entries(s.subagents ?? {}).map(([agent, list]) => [agent, list.map((c) => [c.name, c.state, c.tokens, c.costUsd])]),
      tasks: s.tasks.map((t) => [t.id, t.subject, t.state, t.owner]),
      mail: s.mail.map((m) => [m.from, m.to, m.text, m.read]),
      rows: (s.sessions ?? []).map((r) => [r.id, r.title, r.observedMode, r.current]).sort(),
      workflows: (s.workflows ?? []).map((w) => [w.runId, w.status, w.agents.map((a) => [a.label, a.state, a.phaseTitle])]),
    };
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, `${label}.png`) });
  };
  const spoke = (text) => (s) => !s.switching && s.sessions && s.agents.some((a) => a.transcript.some((l) => l.text === text));

  await visit('1-solo', SOLO, spoke('the solo session speaks'));
  await visit('2-team', LEAD, spoke('the teammate speaks'));
  await fs.appendFile(path.join(project, `${SOLO}.jsonl`), says('said while away'));
  await visit('3-workflow', FLOW, (s) => spoke('the workflow session speaks')(s) && s.workflows?.length > 0);
  await visit('4-solo-again', SOLO, spoke('said while away'));
  await stop(running);
  running = await serve(LEAD);
  await visit('5-team-after-restart', LEAD, spoke('the teammate speaks'));
  await browser.close();
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`report and screenshots in ${out}`);
} finally {
  for (const child of children) child.kill('SIGTERM');
  await fs.rm(home, { recursive: true, force: true });
}
```

Before comparing, read `out-after/report.json`: across the five stops it must hold the teammate, the task, the message, the subagent, the workflow agent and a cost above zero. If one of them is missing everywhere, the made-up files are wrong, and the comparison would prove nothing about it: correct the script first.

Run it on the code before this batch and after it, from your worktree. The old code needs a checkout of its own, with the dependencies this one already has:

```bash
base=$(git merge-base HEAD origin/main)
git worktree add --detach <folder>/before "$base"
ln -s "$PWD/node_modules" <folder>/before/node_modules
node <folder>/check.mjs <folder>/before <folder>/out-before
node <folder>/check.mjs "$PWD" <folder>/out-after
diff <folder>/out-before/report.json <folder>/out-after/report.json && echo SAME
```

Run them one after the other, never together. Both use the browser code of this checkout, which this batch does not change.

Expected: `SAME`. Then open the five `out-after` screenshots and look at them: the solo session, the team with its two members and its task, the workflow, the solo session again with one copy of each line, and the team after the restart. A difference is a defect in the batch until you show that it comes from the script.

Remove the extra checkout with `rm <folder>/before/node_modules` and then `git worktree remove <folder>/before`. The link goes first, so removing the checkout cannot reach this one's packages.

- [ ] **Step 3: Check the tree**

Run: `git status --porcelain`
Expected: nothing. If a check found a defect, the fix goes in its own commit, by path, with a test that fails without it.
