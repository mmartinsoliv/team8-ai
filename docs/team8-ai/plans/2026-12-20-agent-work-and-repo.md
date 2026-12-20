# What each agent works on, and where — Implementation Plan

> **For agentic workers:** this plan is executed by agents that `team8-ai:run` dispatches from the shared task list. Read your own task section. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every teammate, subagent and workflow agent shows its current work and its repository and branch through two shared components; sessions show their repository and the sessions page can be filtered by it.

**Architecture:** Two facts per agent (the folder it reports and the folders of files it edited) are read off the transcript records already stored, folded where each kind of agent is already folded, and resolved to a repository by a file-reading `repos` module with a cache. Two pure functions decide the displayed fields (`workOf`, `whereOf`). The server annotates sessions with their repository; the browser draws it with `AgentWork`, `AgentWhere` and a repository filter.

**Tech Stack:** TypeScript (Node 22), React 19, vitest, Vite. No new dependencies.

**Spec:** `docs/team8-ai/specs/2026-12-20-agent-work-and-repo-design.md` (read it first)

## Global Constraints

- No `git` process is ever started for a repository lookup: read `.git/HEAD`, `.git/config` and the `.git` / `commondir` files with `node:fs`.
- A remote URL, with or without credentials, is never stored: `Repo` has no URL field, and `name` is the last path segment of the remote without `.git`, else the folder name.
- Lookups are cached by folder. Root, name and worktree flag are kept for the life of the process; a cached `branch` older than 5 000 ms is re-read; a folder that is not a repository is cached as not-a-repository for 30 000 ms.
- `edited` holds distinct folders, latest last, capped at 20. Reading a file never counts as an edit.
- Absent means not reported, never zero or an empty string: `work`, `where` and `repo` are omitted when unknown.
- The source order for work is task, dispatched description, latest prompt; for where it is edited, reported, inherited. The running tool is shown beside the work and never replaces it.
- A finished agent keeps its last work and where.
- A live workflow agent with no label on disk and no other source reads exactly `not reported yet`.
- Tests that touch git state run over real temporary directories built in the test. No mock of `git`, and no test starts a `git` process.
- Do not edit or commit `plugin/dist`, and do not bump the plugin version. `npm ci` rebuilds `plugin/dist`; restore it with `git checkout -- plugin/dist`.
- Commit by path, with the message first and the paths after `--`, ending the message with the `Co-Authored-By:` line the lead gives you. Do not push.

## File Structure

New:
- `src/shared/where.ts`, `where.test.ts`: `WhereFacts`, `touchOf`, `foldFacts`, `whereOf`.
- `src/shared/work.ts`, `work.test.ts`: `workOf`.
- `src/server/repos.ts`, `repos.test.ts`: `createRepos`, folder to `Repo`.
- `src/web/components/AgentWork.tsx`, `AgentWork.test.tsx`; `AgentWhere.tsx`, `AgentWhere.test.tsx`.

Modified:
- `src/shared/domain.ts`: `Repo`, `Work`, `Where`, and the optional fields on `Agent`, `Subagent`, `WorkflowAgent`, `SessionRow`, `PastSession`.
- `src/shared/transcript.ts`: `cwd` on `TranscriptRecord`.
- `src/shared/subagents.ts`, `src/shared/workflow-usage.ts`: carry the facts in the digest and the per-agent usage.
- `src/server/project.ts`, `src/server/workflow.ts`: set `work` and `where` on agents.
- `src/server/harness/registry.ts`, `src/server/index.ts`: annotate sessions, pass `repos` to the fold, republish when a lookup lands.
- `src/web/views/Overview.tsx`, `overview-rows.ts`, `Wall.tsx`, `Trace.tsx`, `WorkflowAgents.tsx`: draw the two components.
- `src/web/views/Sessions.tsx`, `sessions-list.ts`, `src/web/chrome/TeamSelect.tsx`, `StatusBar.tsx`: draw the session repository; the filter lives on the sessions page.

## Tasks

### Task 1: Shared types and the two pure decisions

**Files:**
- Create: `src/shared/where.ts`, `src/shared/where.test.ts`, `src/shared/work.ts`, `src/shared/work.test.ts`
- Modify: `src/shared/domain.ts`, `src/shared/transcript.ts` (one optional field)

**Interfaces:**
- Consumes: nothing.
- Produces, in `domain.ts`: `Repo`, `WorkSource`, `Work`, `WhereSource`, `Where`; optional `work?: Work` and `where?: Where` on `Agent`, `Subagent` and `WorkflowAgent`; optional `repo?: Repo` on `SessionRow` and `PastSession`. In `where.ts`: `WhereFacts`, `WhereDeps = { repoOf?: (folder: string) => Repo | undefined; sessionFolder?: string }`, `emptyFacts()`, `touchOf(rec)`, `foldFacts(facts, records)`, `whereOf(facts, sessionFolder, repoOf)`. In `work.ts`: `workOf(parts)`.

- [ ] **Step 1: Write the failing tests for `where.ts`**

Create `src/shared/where.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { Repo } from './domain';
import type { TranscriptRecord } from './transcript';
import { EDITED_CAP, emptyFacts, foldFacts, touchOf, whereOf } from './where';

const assistant = (name: string, input: Record<string, unknown>, cwd?: string): TranscriptRecord => ({
  type: 'assistant',
  uuid: `u-${Math.random()}`,
  ...(cwd ? { cwd } : {}),
  message: { content: [{ type: 'tool_use', name, input }] },
});
const repo = (key: string): Repo => ({ key, name: key, root: `/r/${key}`, worktree: false });
const known: Record<string, Repo> = { '/a': repo('A'), '/a/sub': repo('A'), '/b': repo('B'), '/c': repo('C') };
const repoOf = (folder: string) => known[folder];

describe('touchOf', () => {
  it('reports the folder of a file an edit tool changed', () => {
    expect(touchOf(assistant('Edit', { file_path: '/a/sub/x.ts' }))).toEqual({ edited: ['/a/sub'] });
    expect(touchOf(assistant('Write', { file_path: '/b/y.md' }))).toEqual({ edited: ['/b'] });
    expect(touchOf(assistant('MultiEdit', { file_path: '/c/z.ts' }))).toEqual({ edited: ['/c'] });
    expect(touchOf(assistant('NotebookEdit', { notebook_path: '/c/n.ipynb' }))).toEqual({ edited: ['/c'] });
  });

  it('does not count reading, an unknown tool or a relative path as an edit', () => {
    expect(touchOf(assistant('Read', { file_path: '/a/x.ts' })).edited).toEqual([]);
    expect(touchOf(assistant('Grep', { path: '/a' })).edited).toEqual([]);
    expect(touchOf(assistant('Edit', { file_path: 'x.ts' })).edited).toEqual([]);
    expect(touchOf(assistant('Edit', {})).edited).toEqual([]);
  });

  it('reports the cwd a record carries, and none when it carries none', () => {
    expect(touchOf({ type: 'user', cwd: '/a' }).cwd).toBe('/a');
    expect(touchOf({ type: 'user' }).cwd).toBeUndefined();
    expect(touchOf({ type: 'user', cwd: '' }).cwd).toBeUndefined();
  });
});

describe('foldFacts', () => {
  it('keeps distinct edited folders, latest last, and the newest cwd', () => {
    const facts = emptyFacts();
    foldFacts(facts, [
      assistant('Edit', { file_path: '/a/x.ts' }, '/a'),
      assistant('Edit', { file_path: '/b/y.ts' }, '/b'),
      assistant('Edit', { file_path: '/a/z.ts' }, '/a'),
    ]);
    expect(facts).toEqual({ cwd: '/a', edited: ['/b', '/a'] });
  });

  it('drops the oldest folder past the cap', () => {
    const facts = emptyFacts();
    foldFacts(facts, Array.from({ length: EDITED_CAP + 3 }, (_, i) => assistant('Edit', { file_path: `/d${i}/f.ts` })));
    expect(facts.edited).toHaveLength(EDITED_CAP);
    expect(facts.edited[0]).toBe('/d3');
    expect(facts.edited.at(-1)).toBe(`/d${EDITED_CAP + 2}`);
  });
});

describe('whereOf', () => {
  it('prefers the repository of the last edited folder', () => {
    const facts = { cwd: '/b', edited: ['/c', '/a/sub'] };
    const where = whereOf(facts, '/session', repoOf);
    expect(where).toMatchObject({ folder: '/a/sub', source: 'edited', repo: { key: 'A' } });
  });

  it('lists the other repositories it edited, latest first, never the current one twice', () => {
    const facts = { edited: ['/c', '/b', '/a', '/a/sub'] };
    const where = whereOf(facts, '/session', repoOf);
    expect(where?.repo?.key).toBe('A');
    expect(where?.also.map((r) => r.key)).toEqual(['B', 'C']);
  });

  it('falls back to its own reported folder when it has edited nothing', () => {
    expect(whereOf({ cwd: '/b', edited: [] }, '/a', repoOf)).toMatchObject({ folder: '/b', source: 'reported', repo: { key: 'B' }, also: [] });
  });

  it('falls back to the session folder, marked inherited', () => {
    expect(whereOf(undefined, '/a', repoOf)).toMatchObject({ folder: '/a', source: 'inherited', repo: { key: 'A' } });
    expect(whereOf(emptyFacts(), '/a', repoOf)?.source).toBe('inherited');
  });

  it('shows the folder alone when it is not in a repository', () => {
    const where = whereOf({ edited: ['/tmp/scratch'] }, '/a', repoOf);
    expect(where).toEqual({ folder: '/tmp/scratch', source: 'edited', also: [] });
  });

  it('answers nothing when there is no fact and no session folder', () => {
    expect(whereOf(undefined, '', repoOf)).toBeUndefined();
  });
});
```

- [ ] **Step 2: Write the failing tests for `work.ts`**

Create `src/shared/work.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { NOT_REPORTED, WORK_CAP, workOf } from './work';

describe('workOf', () => {
  it('takes the task first, then the dispatched description, then the latest prompt', () => {
    expect(workOf({ task: 'Write the parser', dispatched: 'Explore', prompt: 'hi' })).toEqual({ text: 'Write the parser', source: 'task' });
    expect(workOf({ dispatched: 'Explore the repo', prompt: 'hi' })).toEqual({ text: 'Explore the repo', source: 'dispatched' });
    expect(workOf({ prompt: 'fix the flaky test' })).toEqual({ text: 'fix the flaky test', source: 'prompt' });
  });

  it('skips a source that is blank', () => {
    expect(workOf({ task: '   ', dispatched: '', prompt: 'go' })?.source).toBe('prompt');
  });

  it('shortens a long prompt on one line', () => {
    const work = workOf({ prompt: `first line\nsecond ${'x'.repeat(300)}` });
    expect(work?.text.startsWith('first line second x')).toBe(true);
    expect(work?.text).toHaveLength(WORK_CAP);
    expect(work?.text.endsWith('…')).toBe(true);
  });

  it('shows the running tool beside the work and never in its place', () => {
    expect(workOf({ task: 'Write the parser', tool: 'Edit x.ts' })).toEqual({ text: 'Write the parser', source: 'task', tool: 'Edit x.ts' });
    expect(workOf({ tool: 'Edit x.ts' })).toBeUndefined();
  });

  it('says not reported yet only when a live agent has nothing else', () => {
    expect(workOf({ unreported: true })).toEqual({ text: NOT_REPORTED, source: 'unreported' });
    expect(workOf({ unreported: true, dispatched: 'first · Read' })?.source).toBe('dispatched');
  });

  it('answers nothing when an agent has none of the sources', () => {
    expect(workOf({})).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run src/shared/where.test.ts src/shared/work.test.ts`
Expected: FAIL, the modules `./where` and `./work` do not exist.

- [ ] **Step 4: Add the shared types**

In `src/shared/transcript.ts`, add one optional field to `TranscriptRecord` (after `isSidechain?: boolean;` on the first line of the interface):

```ts
  /** The folder the harness says the agent was in when it wrote the record. */
  cwd?: string;
```

In `src/shared/domain.ts`, add before `export interface Agent`:

```ts
/**
 * A repository as a folder resolves to it. `key` is the main repository's git
 * directory, so every linked worktree of one repository shares it. There is no
 * remote URL here on purpose: the name is all that is read off it, and a URL
 * can hold credentials.
 */
export interface Repo {
  key: string;
  /** The remote's last path segment without `.git`, else the folder name. */
  name: string;
  /** The working tree the folder belongs to (a linked worktree's own root). */
  root: string;
  /** Absent on a detached HEAD. */
  branch?: string;
  worktree: boolean;
}

export type WorkSource = 'task' | 'dispatched' | 'prompt' | 'unreported';

/** What an agent is working on, with where that came from. The tool is shown beside the text. */
export interface Work { text: string; source: WorkSource; tool?: string }

export type WhereSource = 'edited' | 'reported' | 'inherited';

/** Where an agent works. `repo` is absent outside git; `also` are the other repositories it edited, latest first. */
export interface Where { folder: string; repo?: Repo; source: WhereSource; also: Repo[] }
```

Then add the optional fields, each with a one-line comment `/** Absent when nothing is known, see workOf. */` or `/** Absent when nothing is known, see whereOf. */`:
- `Agent`: `work?: Work;` and `where?: Where;` after `currentTool?: string;`
- `Subagent`: `work?: Work;` and `where?: Where;` after `returnedSummary?: string;`
- `WorkflowAgent`: `work?: Work;` and `where?: Where;` after `lastTool?: string;`
- `SessionRow` and `PastSession`: `repo?: Repo;` after each interface's `branch?: string;`

- [ ] **Step 5: Write `where.ts`**

Create `src/shared/where.ts`:

```ts
import type { Repo, Where, WhereSource } from './domain';
import type { TranscriptRecord } from './transcript';

/** What is known about where one agent works, folded off its records. */
export interface WhereFacts {
  /** The newest folder a record said the agent was in. */
  cwd?: string;
  /** Distinct folders of files it edited, latest last. */
  edited: string[];
}

export const EDITED_CAP = 20;

/** What a fold needs to place an agent: how a folder resolves, and the session's own folder. */
export interface WhereDeps {
  repoOf?: (folder: string) => Repo | undefined;
  sessionFolder?: string;
}

export const emptyFacts = (): WhereFacts => ({ edited: [] });

/** The tool calls that change a file. Reading, searching and running never count. */
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

const ABSOLUTE = /^(\/|[A-Za-z]:[\\/])/;

const folderOf = (file: string): string => {
  const at = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return at <= 0 ? file.slice(0, at + 1) || '/' : file.slice(0, at);
};

/** The two facts one record carries. Pure, so the fold can run it on every record. */
export function touchOf(rec: TranscriptRecord): { cwd?: string; edited: string[] } {
  const cwd = typeof rec.cwd === 'string' && rec.cwd !== '' ? rec.cwd : undefined;
  const edited: string[] = [];
  const content = rec.message?.content;
  if (rec.type === 'assistant' && Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as { type?: string; name?: string; input?: unknown };
      if (b.type !== 'tool_use' || !b.name || !EDIT_TOOLS.has(b.name)) continue;
      const input = (b.input && typeof b.input === 'object' ? b.input : {}) as Record<string, unknown>;
      const file = input.file_path ?? input.notebook_path;
      if (typeof file === 'string' && ABSOLUTE.test(file)) edited.push(folderOf(file));
    }
  }
  return { ...(cwd ? { cwd } : {}), edited };
}

/** Folds records into `facts` in order. Mutates, like the subagent fold. */
export function foldFacts(facts: WhereFacts, records: readonly TranscriptRecord[]): void {
  for (const rec of records) {
    const touched = touchOf(rec);
    if (touched.cwd) facts.cwd = touched.cwd;
    for (const folder of touched.edited) {
      const at = facts.edited.indexOf(folder);
      if (at !== -1) facts.edited.splice(at, 1);
      facts.edited.push(folder);
      if (facts.edited.length > EDITED_CAP) facts.edited.shift();
    }
  }
}

/**
 * Where an agent works: the repository of the last file it edited, else its own
 * last reported folder, else the session's folder, marked inherited. `repoOf`
 * answers for a folder and walks up to the nearest repository itself.
 */
export function whereOf(
  facts: WhereFacts | undefined,
  sessionFolder: string,
  repoOf: (folder: string) => Repo | undefined,
): Where | undefined {
  const edited = facts?.edited ?? [];
  let folder: string;
  let source: WhereSource;
  if (edited.length > 0) {
    folder = edited[edited.length - 1];
    source = 'edited';
  } else if (facts?.cwd) {
    folder = facts.cwd;
    source = 'reported';
  } else if (sessionFolder) {
    folder = sessionFolder;
    source = 'inherited';
  } else return undefined;

  const repo = repoOf(folder);
  const seen = new Set<string>(repo ? [repo.key] : []);
  const also: Repo[] = [];
  for (const f of [...edited].reverse()) {
    const other = repoOf(f);
    if (!other || seen.has(other.key)) continue;
    seen.add(other.key);
    also.push(other);
  }
  return { folder, ...(repo ? { repo } : {}), source, also };
}
```

- [ ] **Step 6: Write `work.ts`**

Create `src/shared/work.ts`:

```ts
import type { Work } from './domain';

/** One line is all the views have room for; the full text stays in the transcript. */
export const WORK_CAP = 120;
export const NOT_REPORTED = 'not reported yet';

export interface WorkParts {
  /** The in-progress task the agent owns (its active form, else its subject). */
  task?: string;
  /** The description it was dispatched with; for a workflow agent its label and phase. */
  dispatched?: string;
  /** Its latest prompt. */
  prompt?: string;
  /** The tool or command it is running now. */
  tool?: string;
  /** A live workflow agent whose label is not on disk yet. */
  unreported?: boolean;
}

const tidy = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const cap = (s: string): string => (s.length > WORK_CAP ? `${s.slice(0, WORK_CAP - 1)}…` : s);

/** What an agent is working on: the first source that has text. The tool rides beside it. */
export function workOf(parts: WorkParts): Work | undefined {
  const tool = tidy(parts.tool) || undefined;
  const beside = tool ? { tool } : {};
  const task = tidy(parts.task);
  if (task) return { text: cap(task), source: 'task', ...beside };
  const dispatched = tidy(parts.dispatched);
  if (dispatched) return { text: cap(dispatched), source: 'dispatched', ...beside };
  const prompt = tidy(parts.prompt);
  if (prompt) return { text: cap(prompt), source: 'prompt', ...beside };
  if (parts.unreported) return { text: NOT_REPORTED, source: 'unreported', ...beside };
  return undefined;
}
```

- [ ] **Step 7: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/shared/where.test.ts src/shared/work.test.ts src/shared/domain.test.ts src/shared/transcript.test.ts`
Expected: PASS. If `ABSOLUTE` or the `\\` escapes read wrong in the file, they must be a regular expression `^(\/|[A-Za-z]:[\\/])` and the character `'\\'` (one backslash): fix the file, not the test.

- [ ] **Step 8: Prove a test can fail**

In `where.ts` change `EDIT_TOOLS` to include `'Read'`, run `npx vitest run src/shared/where.test.ts`, see "does not count reading" fail, then restore the file with `git checkout -- src/shared/where.ts` only if it is still uncommitted, otherwise undo the one-word change by hand.

- [ ] **Step 9: Commit**

```bash
git add src/shared/where.ts src/shared/where.test.ts src/shared/work.ts src/shared/work.test.ts
git commit -m "feat(shared): decide an agent's work and where from what it did" -m "Adds the shared types and two pure functions. whereOf picks the last edited folder, then the reported one, then the session's; workOf picks the owned task, then the dispatched description, then the prompt. touchOf reads the folders off a transcript record." -m "<Co-Authored-By line>" -- src/shared/where.ts src/shared/where.test.ts src/shared/work.ts src/shared/work.test.ts src/shared/domain.ts src/shared/transcript.ts
```

### Task 2: Resolve a folder to a repository

**Files:**
- Create: `src/server/repos.ts`, `src/server/repos.test.ts`

**Interfaces:**
- Consumes: `Repo` from `src/shared/domain.ts` (Task 1).
- Produces: `createRepos(options?): Repos` with `of(folder): Promise<Repo | undefined>`, `peek(folder): Repo | undefined` (cached answer; a miss starts one lookup), `onResolved(cb: () => void): () => void`.

- [ ] **Step 1: Write the failing tests**

Create `src/server/repos.test.ts`. Every case builds its folders in a real temporary directory; nothing mocks `git` and nothing starts it.

```ts
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepos } from './repos';

let dir: string;
let clock: number;
const now = () => clock;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repos-'));
  clock = 1_000_000;
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const write = async (file: string, text: string) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
};

/** A plain clone: `<name>/.git` with a HEAD and, when given, an origin remote. */
async function clone(name: string, opts: { remote?: string; head?: string } = {}): Promise<string> {
  const root = path.join(dir, name);
  await write(path.join(root, '.git', 'HEAD'), opts.head ?? 'ref: refs/heads/main\n');
  await write(
    path.join(root, '.git', 'config'),
    opts.remote ? `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${opts.remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` : '[core]\n\tbare = false\n',
  );
  return root;
}

/** A linked worktree of `main`, laid out the way `git worktree add` leaves it. */
async function worktree(main: string, name: string, branch: string): Promise<string> {
  const root = path.join(dir, name);
  const gitDir = path.join(main, '.git', 'worktrees', name);
  await write(path.join(gitDir, 'HEAD'), `ref: refs/heads/${branch}\n`);
  await write(path.join(gitDir, 'commondir'), '../..\n');
  await write(path.join(root, '.git'), `gitdir: ${gitDir}\n`);
  return root;
}

describe('repos', () => {
  it('resolves a plain clone by its remote, and any folder below it to the same repository', async () => {
    const root = await clone('checkout', { remote: 'https://github.com/acme/widgets.git' });
    await fs.mkdir(path.join(root, 'src', 'deep'), { recursive: true });
    const repos = createRepos({ now });
    const top = await repos.of(root);
    expect(top).toMatchObject({ name: 'widgets', branch: 'main', worktree: false });
    expect(top?.root).toBe(root);
    expect(await repos.of(path.join(root, 'src', 'deep'))).toEqual(top);
  });

  it('puts a linked worktree under its main repository, marked as a worktree', async () => {
    const main = await clone('main', { remote: 'git@github.com:acme/widgets.git' });
    const linked = await worktree(main, 'feature-tree', 'feature/x');
    const repos = createRepos({ now });
    const a = await repos.of(main);
    const b = await repos.of(linked);
    expect(b).toMatchObject({ name: 'widgets', branch: 'feature/x', worktree: true });
    expect(b?.root).toBe(linked);
    expect(b?.key).toBe(a?.key);
    expect(a?.worktree).toBe(false);
  });

  it('names a clone with no remote after its folder', async () => {
    const root = await clone('local-only');
    expect((await createRepos({ now }).of(root))?.name).toBe('local-only');
  });

  it('prefers origin, else the first remote', async () => {
    const root = await clone('two');
    await write(path.join(root, '.git', 'config'), '[remote "up"]\n\turl = https://h/x/upstream.git\n[remote "origin"]\n\turl = https://h/x/mine.git\n');
    expect((await createRepos({ now }).of(root))?.name).toBe('mine');
    await write(path.join(root, '.git', 'config'), '[remote "up"]\n\turl = https://h/x/upstream.git\n');
    expect((await createRepos({ now }).of(root))?.name).toBe('upstream');
  });

  it('answers nothing outside git and for a folder that is gone', async () => {
    await fs.mkdir(path.join(dir, 'plain'));
    const repos = createRepos({ now });
    expect(await repos.of(path.join(dir, 'plain'))).toBeUndefined();
    expect(await repos.of(path.join(dir, 'gone'))).toBeUndefined();
  });

  it('never lets a credential in a remote URL out', async () => {
    const secret = 'ghp_s3cretT0ken';
    for (const url of [
      `https://user:${secret}@github.com/acme/widgets.git`,
      `https://${secret}@github.com/acme/widgets.git`,
      `ssh://git:${secret}@github.com/acme/widgets.git`,
    ]) {
      const root = await clone(`c-${secret.length}-${url.length}`, { remote: url });
      const repo = await createRepos({ now }).of(root);
      expect(repo?.name).toBe('widgets');
      expect(JSON.stringify(repo)).not.toContain(secret);
    }
    const bare = await clone('host-only', { remote: `https://user:${secret}@github.com` });
    const repo = await createRepos({ now }).of(bare);
    expect(repo?.name).toBe('host-only');
    expect(JSON.stringify(repo)).not.toContain(secret);
  });

  it('has no branch on a detached HEAD', async () => {
    const root = await clone('detached', { head: '4b825dc642cb6eb9a060e54bf8d69288fbee4904\n' });
    expect((await createRepos({ now }).of(root))?.branch).toBeUndefined();
  });

  it('keeps two repositories apart', async () => {
    const a = await clone('a', { remote: 'https://h/o/a.git' });
    const b = await clone('b', { remote: 'https://h/o/b.git' });
    const repos = createRepos({ now });
    expect((await repos.of(a))?.key).not.toBe((await repos.of(b))?.key);
  });

  it('answers a repeat from the cache without touching the disk again', async () => {
    const root = await clone('cached', { remote: 'https://h/o/cached.git' });
    const repos = createRepos({ now });
    const first = await repos.of(root);
    await fs.rm(path.join(root, '.git'), { recursive: true });
    expect(await repos.of(root)).toEqual(first);
  });

  it('re-reads the branch once the cached one is older than five seconds, and only then', async () => {
    const root = await clone('moving');
    const repos = createRepos({ now });
    expect((await repos.of(root))?.branch).toBe('main');
    await write(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/next\n');
    clock += 4_999;
    expect((await repos.of(root))?.branch).toBe('main');
    clock += 2;
    expect((await repos.of(root))?.branch).toBe('next');
  });

  it('looks again at a folder that was not a repository only after thirty seconds', async () => {
    const folder = path.join(dir, 'later');
    await fs.mkdir(folder);
    const repos = createRepos({ now });
    expect(await repos.of(folder)).toBeUndefined();
    await write(path.join(folder, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    clock += 29_999;
    expect(await repos.of(folder)).toBeUndefined();
    clock += 2;
    expect((await repos.of(folder))?.name).toBe('later');
  });

  it('peek answers at once from the cache; a miss starts one lookup and tells listeners when it lands', async () => {
    const root = await clone('peeked', { remote: 'https://h/o/peeked.git' });
    const repos = createRepos({ now });
    const landed = vi.fn();
    repos.onResolved(landed);
    expect(repos.peek(root)).toBeUndefined();
    expect(repos.peek(root)).toBeUndefined();
    await vi.waitFor(() => expect(landed).toHaveBeenCalledTimes(1));
    expect(repos.peek(root)?.name).toBe('peeked');
    expect(landed).toHaveBeenCalledTimes(1);
  });

  it('does not tell listeners about a folder that turned out not to be a repository', async () => {
    const folder = path.join(dir, 'nothing');
    await fs.mkdir(folder);
    const repos = createRepos({ now });
    const landed = vi.fn();
    repos.onResolved(landed);
    repos.peek(folder);
    await repos.of(folder);
    await new Promise((r) => setTimeout(r, 20));
    expect(landed).not.toHaveBeenCalled();
  });

  it('stops telling a listener that unsubscribed', async () => {
    const root = await clone('quiet');
    const repos = createRepos({ now });
    const landed = vi.fn();
    repos.onResolved(landed)();
    repos.peek(root);
    await new Promise((r) => setTimeout(r, 20));
    expect(landed).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/server/repos.test.ts`
Expected: FAIL, `./repos` does not exist.

- [ ] **Step 3: Write `repos.ts`**

Create `src/server/repos.ts`:

```ts
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Repo } from '../shared/domain';

/** A cached branch older than this is read again. */
export const BRANCH_TTL_MS = 5_000;
/** A folder that was not a repository is not looked at again for this long. */
export const MISS_TTL_MS = 30_000;

export interface ReposOptions { now?: () => number }

export interface Repos {
  /** The repository a folder is in, walking up to the nearest `.git`. Undefined outside git. */
  of(folder: string): Promise<Repo | undefined>;
  /**
   * The cached answer, at once. A miss, or a branch past its age, starts one
   * lookup for that folder and tells `onResolved` listeners if it changed what
   * `peek` will answer.
   */
  peek(folder: string): Repo | undefined;
  onResolved(cb: () => void): () => void;
}

interface Entry { repo?: Repo; gitDir?: string; at: number }

const read = (file: string): Promise<string | undefined> => fs.readFile(file, 'utf8').catch(() => undefined);

interface Found { root: string; gitDir: string; commonDir: string; worktree: boolean }

/** Walks up from `folder` to the first `.git`, a directory (a clone) or a file (a worktree or submodule). */
async function locate(folder: string): Promise<Found | undefined> {
  const start = path.resolve(folder);
  if (!(await fs.stat(start).catch(() => undefined))?.isDirectory()) return undefined;
  let dir = start;
  for (;;) {
    const dotGit = path.join(dir, '.git');
    const stat = await fs.stat(dotGit).catch(() => undefined);
    if (stat?.isDirectory()) return { root: dir, gitDir: dotGit, commonDir: dotGit, worktree: false };
    if (stat?.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec((await read(dotGit)) ?? '');
      if (pointer) {
        const gitDir = path.resolve(dir, pointer[1].trim());
        const common = (await read(path.join(gitDir, 'commondir')))?.trim();
        return common
          ? { root: dir, gitDir, commonDir: path.resolve(gitDir, common), worktree: true }
          : { root: dir, gitDir, commonDir: gitDir, worktree: false };
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

async function branchOf(gitDir: string): Promise<string | undefined> {
  const head = (await read(path.join(gitDir, 'HEAD')))?.trim();
  const ref = head && /^ref:\s*refs\/heads\/(.+)$/.exec(head);
  return ref ? ref[1] : undefined;
}

function remoteUrl(config: string): string | undefined {
  const urls = new Map<string, string>();
  let current: string | undefined;
  for (const line of config.split('\n')) {
    const section = /^\s*\[remote "([^"]+)"\]\s*$/.exec(line);
    if (section) { current = section[1]; continue; }
    if (/^\s*\[/.test(line)) { current = undefined; continue; }
    const url = /^\s*url\s*=\s*(.+?)\s*$/.exec(line);
    if (current && url && !urls.has(current)) urls.set(current, url[1]);
  }
  return urls.get('origin') ?? [...urls.values()][0];
}

/**
 * The repository name a remote URL ends in. The user and password are removed
 * FIRST, so nothing past this function can hold a credential, and a URL with no
 * path (host only) names nothing.
 */
export function nameOfRemote(url: string): string | undefined {
  const bare = url
    .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1')
    .replace(/^[^@/:]+@/, '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const parts = bare.split(/[/:]/).filter(Boolean);
  if (parts.length < 2) return undefined;
  return parts[parts.length - 1].replace(/\.git$/, '') || undefined;
}

async function lookup(folder: string): Promise<{ repo: Repo; gitDir: string } | undefined> {
  const found = await locate(folder);
  if (!found) return undefined;
  const key = await fs.realpath(found.commonDir).catch(() => found.commonDir);
  const remote = remoteUrl((await read(path.join(found.commonDir, 'config'))) ?? '');
  const folderName =
    path.basename(found.commonDir) === '.git'
      ? path.basename(path.dirname(found.commonDir))
      : path.basename(found.commonDir).replace(/\.git$/, '');
  const branch = await branchOf(found.gitDir);
  const repo: Repo = {
    key,
    name: (remote && nameOfRemote(remote)) || folderName,
    root: found.root,
    ...(branch ? { branch } : {}),
    worktree: found.worktree,
  };
  return { repo, gitDir: found.gitDir };
}

const same = (a: Repo | undefined, b: Repo | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function createRepos(options: ReposOptions = {}): Repos {
  const now = options.now ?? Date.now;
  const cache = new Map<string, Entry>();
  const lookups = new Map<string, Promise<Repo | undefined>>();
  const kicked = new Set<string>();
  const listeners = new Set<() => void>();

  const fresh = (entry: Entry) => now() - entry.at <= (entry.repo ? BRANCH_TTL_MS : MISS_TTL_MS);

  const resolve = async (folder: string): Promise<Repo | undefined> => {
    const held = cache.get(folder);
    if (held?.repo && held.gitDir) {
      // The root, name and worktree flag do not move; only the branch does.
      const branch = await branchOf(held.gitDir);
      const { branch: _old, ...rest } = held.repo;
      const repo: Repo = { ...rest, ...(branch ? { branch } : {}) };
      cache.set(folder, { repo, gitDir: held.gitDir, at: now() });
      return repo;
    }
    const found = await lookup(folder);
    cache.set(folder, { repo: found?.repo, gitDir: found?.gitDir, at: now() });
    return found?.repo;
  };

  const of = (folder: string): Promise<Repo | undefined> => {
    const held = cache.get(folder);
    if (held && fresh(held)) return Promise.resolve(held.repo);
    const running = lookups.get(folder);
    if (running) return running;
    const next = resolve(folder).finally(() => lookups.delete(folder));
    lookups.set(folder, next);
    return next;
  };

  return {
    of,
    peek(folder) {
      const held = cache.get(folder);
      if (!held || !fresh(held)) {
        if (!kicked.has(folder)) {
          kicked.add(folder);
          const before = held?.repo;
          void of(folder)
            .then((after) => {
              if (!same(before, after)) for (const cb of listeners) cb();
            })
            .catch(() => undefined)
            .finally(() => kicked.delete(folder));
        }
      }
      return held?.repo;
    },
    onResolved(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
```

- [ ] **Step 4: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/repos.test.ts`
Expected: PASS. If a regular expression in the file shows a doubled backslash (`\\s`), it must be a single one (`\s`): the plan's text escapes them; the file does not.

- [ ] **Step 5: Prove two tests can fail**

(1) In `nameOfRemote` remove the first `.replace(...)` (the one that drops `user:password@`), run the tests, see "never lets a credential in a remote URL out" fail, restore it. (2) In `peek`, replace `kicked.has(folder)` with `false`, run the tests, see "starts one lookup" fail with more than one listener call, restore it. Confirm with `git diff --stat src/server/repos.ts` that the file is back to the version you wrote before committing.

- [ ] **Step 6: Commit**

```bash
git add src/server/repos.ts src/server/repos.test.ts
git commit -m "feat(server): resolve a folder to its repository without starting git" -m "Reads .git, its config and a worktree's commondir with node:fs, never starting git. The remote URL is reduced to a name before anything is cached, so a credential cannot leave the module. Lookups are cached by folder; the branch is read again after five seconds." -m "<Co-Authored-By line>" -- src/server/repos.ts src/server/repos.test.ts
```

### Task 3: Teammates and subagents carry work and where

**Files:**
- Modify: `src/server/project.ts`, `src/server/project.test.ts`, `src/shared/subagents.ts`, `src/shared/subagents.test.ts`

**Interfaces:**
- Consumes: `touchOf`, `foldFacts`, `whereOf`, `WhereFacts` (Task 1).
- Produces: `project(events, readOnly, now?, deps?: WhereDeps)` setting `Agent.work` / `Agent.where`; `SubagentDigest.where?: WhereFacts`; `buildSubagentTree(roots, facts, deps?: WhereDeps)` setting `Subagent.work` / `Subagent.where`.

- [ ] **Step 1: Write the failing tests for the subagent fold and tree**

Append to `src/shared/subagents.test.ts` (it already imports `emptySubagentFold`, `foldSubagentRecords`, `digestOf` and `buildSubagentTree`; add any that are missing, plus `import type { Repo } from './domain';`):

```ts
describe('where a subagent works', () => {
  const edit = (file: string, cwd: string): TranscriptRecord => ({
    type: 'assistant',
    uuid: `u-${file}`,
    cwd,
    message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: file } }] },
  });
  const repo = (key: string): Repo => ({ key, name: key, root: `/r/${key}`, worktree: false });
  const spawn = { toolUseId: 'toolu_1', siblingGroup: 'g1', queuedAt: 1, name: 'scout', description: 'Look around the parser' };

  it('keeps the folders its own records edited in its digest, and none before it has any', () => {
    const fold = emptySubagentFold();
    expect(digestOf(fold).where).toBeUndefined();
    foldSubagentRecords(fold, [edit('/a/src/x.ts', '/a'), edit('/b/y.ts', '/a')]);
    expect(digestOf(fold).where).toEqual({ cwd: '/a', edited: ['/a/src', '/b'] });
  });

  it('copies the facts, so a later drain cannot change a digest already published', () => {
    const fold = emptySubagentFold();
    foldSubagentRecords(fold, [edit('/a/x.ts', '/a')]);
    const published = digestOf(fold);
    foldSubagentRecords(fold, [edit('/b/y.ts', '/b')]);
    expect(published.where).toEqual({ cwd: '/a', edited: ['/a'] });
  });

  it('puts its dispatched description and its repository on the node, and the session folder when it has none', () => {
    const fold = emptySubagentFold();
    foldSubagentRecords(fold, [edit('/a/x.ts', '/a')]);
    const facts = new Map([['toolu_1', { digest: digestOf(fold) }]]);
    const repoOf = (f: string) => (f === '/a' ? repo('A') : undefined);
    const node = buildSubagentTree([{ agent: 'team-lead', spawns: [spawn] }], facts, { repoOf, sessionFolder: '/session' })['team-lead'][0];
    expect(node.work).toEqual({ text: 'Look around the parser', source: 'dispatched' });
    expect(node.where).toMatchObject({ folder: '/a', source: 'edited', repo: { key: 'A' } });

    const bare = buildSubagentTree([{ agent: 'team-lead', spawns: [spawn] }], new Map(), { repoOf, sessionFolder: '/a' })['team-lead'][0];
    expect(bare.where).toMatchObject({ source: 'inherited', repo: { key: 'A' } });
    expect(buildSubagentTree([{ agent: 'team-lead', spawns: [spawn] }], new Map())['team-lead'][0].where).toBeUndefined();
  });
});
```

- [ ] **Step 2: Write the failing tests for the project fold**

Append to `src/server/project.test.ts`. They start from `buildLog()` with its task events dropped, so the fixture's own tasks cannot own anything. Add `import type { Repo } from '../shared/domain';` and `import { AGENT_STALE_MS }` is already there.

```ts
describe('what each agent works on and where', () => {
  const noTasks = () => buildLog().filter((e) => e.kind !== 'task');
  let nextSeq = 10_000;
  const add = (events: StoredEvent[], kind: EventKind, payload: unknown, agent?: string) =>
    events.push({ seq: ++nextSeq, ts: 1787843500000 + nextSeq, kind, agent, payload });
  const task = (over: Partial<TaskPayload>): TaskPayload => ({
    id: 't1', subject: 'Write the parser', description: '', status: 'in_progress', blocks: [], blockedBy: [], owner: 'probe-alpha', ...over,
  });
  const edit = (file: string, cwd: string, uuid: string): TranscriptRecord => ({
    type: 'assistant', uuid, cwd, timestamp: '2026-08-27T12:00:00Z',
    message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: file } }] },
  });
  const repo = (key: string): Repo => ({ key, name: key, root: `/r/${key}`, worktree: false });
  const repoOf = (f: string) => (f.startsWith('/work/api') ? repo('api') : f.startsWith('/work/web') ? repo('web') : undefined);
  const agent = (events: StoredEvent[], name: string, deps = {}) => project(events, true, Date.now(), deps).agents.find((a) => a.name === name)!;

  it('shows the in-progress task it owns, ahead of what it was dispatched with', () => {
    const events = noTasks();
    add(events, 'task', task({ activeForm: 'Writing the parser' }));
    expect(agent(events, 'probe-alpha').work).toMatchObject({ text: 'Writing the parser', source: 'task' });
  });

  it('falls back to what it was dispatched with when it owns no task', () => {
    const a = agent(noTasks(), 'probe-alpha');
    expect(a.role).not.toBe('');
    expect(a.work).toMatchObject({ source: 'dispatched' });
    expect(a.work?.text).toBe(a.role.replace(/\s+/g, ' ').trim().slice(0, 120));
  });

  it('shows its running tool beside the work and never in its place', () => {
    const events = noTasks();
    add(events, 'task', task({}));
    add(events, 'transcript', { agent: 'probe-alpha', records: [edit('/work/api/x.ts', '/work/api', 'e1')] }, 'probe-alpha');
    const a = agent(events, 'probe-alpha');
    expect(a.currentTool).toBeTruthy();
    expect(a.work).toEqual({ text: 'Write the parser', source: 'task', tool: a.currentTool });
  });

  it('keeps the last task and the last repository of an agent that has left', () => {
    const config = readJson<TeamConfig>('config-4-members.json');
    const gone = { ...config, members: config.members.filter((m) => m.name !== 'probe-bravo') };
    const events = buildLog(gone).filter((e) => e.kind !== 'task');
    add(events, 'task', task({ id: 't9', owner: 'probe-bravo', status: 'completed', subject: 'Review the diff' }));
    add(events, 'transcript', { agent: 'probe-bravo', records: [edit('/work/web/a.ts', '/work/web', 'g1')] }, 'probe-bravo');
    const a = agent(events, 'probe-bravo', { repoOf });
    expect(a.status).toBe('departed');
    expect(a.work).toEqual({ text: 'Review the diff', source: 'task' });
    expect(a.where).toMatchObject({ source: 'edited', repo: { key: 'web' } });
  });

  it('changes with the next frame when a task is claimed, finished or handed over', () => {
    const events = noTasks();
    const dispatched = agent(events, 'probe-alpha').work;
    expect(dispatched?.source).toBe('dispatched');
    add(events, 'task', task({ id: 't1', subject: 'Write the parser' }));
    expect(agent(events, 'probe-alpha').work).toMatchObject({ text: 'Write the parser', source: 'task' });
    add(events, 'task', task({ id: 't1', subject: 'Write the parser', status: 'completed' }));
    expect(agent(events, 'probe-alpha').work).toEqual(dispatched);
    add(events, 'task', task({ id: 't2', subject: 'Review the parser' }));
    expect(agent(events, 'probe-alpha').work).toMatchObject({ text: 'Review the parser', source: 'task' });
  });

  it('places an agent in the repository of the last file it edited', () => {
    const events = noTasks();
    add(events, 'transcript', { agent: 'probe-alpha', records: [edit('/work/web/a.ts', '/work/web', 'e1'), edit('/work/api/b.ts', '/work/api', 'e2')] }, 'probe-alpha');
    const a = agent(events, 'probe-alpha', { repoOf, sessionFolder: '/work/session' });
    expect(a.where).toMatchObject({ folder: '/work/api', source: 'edited', repo: { key: 'api' } });
    expect(a.where?.also.map((r) => r.key)).toEqual(['web']);
  });

  it('inherits the session folder when it has reported nothing, and shows nothing without one', () => {
    const events = noTasks();
    const inherited = agent(events, 'probe-bravo', { repoOf, sessionFolder: '/work/web' });
    expect(inherited.where).toMatchObject({ source: 'inherited', repo: { key: 'web' } });
    expect(agent(events, 'probe-bravo').where).toBeUndefined();
  });

  it('forgets nothing when its transcript is read again from the start', () => {
    const events = noTasks();
    add(events, 'transcript', { agent: 'probe-alpha', fromStart: true, records: [edit('/work/api/x.ts', '/work/api', 'f1')] }, 'probe-alpha');
    expect(agent(events, 'probe-alpha', { repoOf }).where).toMatchObject({ folder: '/work/api', repo: { key: 'api' } });
  });
});
```

- [ ] **Step 3: Run both files to see the new cases fail**

Run: `npx vitest run src/shared/subagents.test.ts src/server/project.test.ts`
Expected: the new cases FAIL (`work` and `where` are undefined); every existing case still passes. If a fixture name or the `role` assumption is wrong, read `fixtures/config-4-members.json` and `fixtures/meta-sidecars.json` and fix the test's names, not the intent.

- [ ] **Step 4: Fold the facts in `subagents.ts` and put work and where on a node**

In `src/shared/subagents.ts`:

1. Import: `import { emptyFacts, foldFacts, whereOf, type WhereDeps, type WhereFacts } from './where';` and `import { workOf } from './work';`.
2. `SubagentDigest` gains `/** Absent until a record of its own says where it works, and in a log from before it was recorded. */ where?: WhereFacts;`
3. `SubagentFold` gains `where: WhereFacts;` and `emptySubagentFold()` returns `where: emptyFacts(),`.
4. `digestOf` returns, after `spawns: fold.spawns,`:

```ts
    ...(fold.where.cwd !== undefined || fold.where.edited.length > 0
      ? { where: { ...(fold.where.cwd !== undefined ? { cwd: fold.where.cwd } : {}), edited: [...fold.where.edited] } }
      : {}),
```

5. In `foldSubagentRecords`, after the `for (const rec of records)` loop ends and before the `usageRecordsOf` block: `foldFacts(fold.where, records);`
6. `nodesOf` and `buildSubagentTree` take a trailing `deps: WhereDeps = {}` argument and pass it down in the recursive call. In `nodesOf`, after `if (description) node.description = description;` add:

```ts
    const work = workOf({ dispatched: description ?? spawn.name ?? found?.meta?.name });
    if (work) node.work = work;
    const where = whereOf(digest?.where, deps.sessionFolder ?? '', deps.repoOf ?? (() => undefined));
    if (where) node.where = where;
```

- [ ] **Step 5: Fold the facts in `project.ts` and set work and where on each agent**

In `src/server/project.ts`:

1. Import `{ emptyFacts, foldFacts, whereOf, type WhereDeps, type WhereFacts } from '../shared/where'`, `{ workOf } from '../shared/work'`, and `isPromptTurn` if it is not imported already.
2. `export function project(events: StoredEvent[], readOnly: boolean, now = Date.now(), deps: WhereDeps = {}): TeamState`.
3. Next to `const currentTool = new Map...` add `const whereFacts = new Map<string, WhereFacts>();`.
4. In the `case 'transcript'` block: inside `if (p.fromStart) { ... }` add `whereFacts.set(p.agent, emptyFacts());`; after `const spawns = ...` add `const facts = whereFacts.get(p.agent) ?? emptyFacts();`; after `list.push(rec);` add `foldFacts(facts, [rec]);`; after the `for (const rec of p.records)` loop closes, add `whereFacts.set(p.agent, facts);`.
5. In the `agents` map, just before the final `return {`, compute:

```ts
    const owned = [...tasksRaw.values()].filter((t) => t.owner === id.name);
    const doing = owned.find((t) => t.status === 'in_progress');
    const finished = status === 'departed'
      ? owned.filter((t) => t.status === 'completed').sort((a, b) => Number(b.id) - Number(a.id))[0]
      : undefined;
    const lastPrompt = (() => {
      const fromLines = [...lines].reverse().find((l) => l.marker === '\u276f');
      if (fromLines) return fromLines.text;
      for (let i = recs.length - 1; i >= 0; i--) {
        if (isPromptTurn(recs[i])) return linesOf(recs[i], id.name).find((l) => l.marker === '\u276f')?.text;
      }
      return undefined;
    })();
    const work = workOf({
      task: doing ? doing.activeForm || doing.subject : finished?.subject,
      dispatched: id.role,
      prompt: lastPrompt,
      tool: status === 'departed' ? undefined : currentTool.get(id.name),
    });
    const where = whereOf(whereFacts.get(id.name), deps.sessionFolder ?? '', deps.repoOf ?? (() => undefined));
```

and in the returned object after `currentTool: currentTool.get(id.name),` add `...(work ? { work } : {}), ...(where ? { where } : {}),`.
6. Pass the deps to the tree: `buildSubagentTree(..., subagentFacts, deps)`.

- [ ] **Step 6: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/shared/subagents.test.ts src/server/project.test.ts src/server/store.test.ts`
Expected: PASS. The derivation-count tests at the top of `project.test.ts` must still pass unchanged; if the extra `linesOf` call for the last prompt breaks one, restrict that fallback so it runs only when `lastPrompt` is needed (no `task` and no `dispatched`), and say so in your report.

- [ ] **Step 7: Prove a test can fail**

Change `status === 'departed'` in the `finished` line to `false`, run `npx vitest run src/server/project.test.ts`, see "keeps the last task of an agent that has left" fail, undo it. Then drop `foldFacts(facts, [rec]);`, see the two "where" cases fail, undo it.

- [ ] **Step 8: Commit**

```bash
git commit -m "feat(project): show what teammates and subagents work on, and where" -m "A teammate shows its owned task, else what it was dispatched with, else its latest prompt, and keeps its last task when it leaves. Teammates and subagents carry the folders they edited, folded in the project fold and the subagent digest." -m "<Co-Authored-By line>" -- src/shared/subagents.ts src/shared/subagents.test.ts src/server/project.ts src/server/project.test.ts
```

### Task 4: Workflow agents carry work and where

**Files:**
- Modify: `src/shared/workflow-usage.ts`, `src/shared/workflow-usage.test.ts`, `src/server/workflow.ts`, `src/server/workflow.test.ts`

**Interfaces:**
- Consumes: `foldFacts`, `whereOf`, `WhereFacts`, `workOf` (Task 1).
- Produces: `WorkflowAgentUsage.where?: WhereFacts`; `WorkflowAgent.work` and `WorkflowAgent.where` set where the run's agents are assembled, given a `WhereDeps` (Task 1).

- [ ] **Step 1: Write the failing tests for the usage fold**

Append to `src/shared/workflow-usage.test.ts` (reuse its imports; add `emptyWorkflowUsageFold`, `foldWorkflowAgentRecords`, `workflowUsageOf` and `TranscriptRecord` if missing):

```ts
describe('where a workflow agent works', () => {
  const turn = (uuid: string, file: string | undefined, cwd?: string): TranscriptRecord => ({
    type: 'assistant',
    uuid,
    ...(cwd ? { cwd } : {}),
    timestamp: '2026-08-27T12:00:00Z',
    message: {
      id: `m-${uuid}`,
      model: 'claude-sonnet-5',
      usage: { input_tokens: 1, output_tokens: 1 },
      content: file ? [{ type: 'tool_use', name: 'Edit', input: { file_path: file } }] : [{ type: 'text', text: 'ok' }],
    },
  });
  const AGENT = 'a1111111111111111';

  it('publishes the folders an agent edited beside its usage', () => {
    const fold = emptyWorkflowUsageFold();
    foldWorkflowAgentRecords(fold, AGENT, [turn('u1', '/a/src/x.ts', '/a')]);
    expect(workflowUsageOf('wf_1', fold).agents[0].where).toEqual({ cwd: '/a', edited: ['/a/src'] });
  });

  it('leaves it out for an agent that has not said where it works', () => {
    const fold = emptyWorkflowUsageFold();
    foldWorkflowAgentRecords(fold, AGENT, [turn('u1', undefined)]);
    expect(workflowUsageOf('wf_1', fold).agents[0]).not.toHaveProperty('where');
  });

  it('copies the facts, so a later drain cannot change a payload already published', () => {
    const fold = emptyWorkflowUsageFold();
    foldWorkflowAgentRecords(fold, AGENT, [turn('u1', '/a/x.ts', '/a')]);
    const published = workflowUsageOf('wf_1', fold);
    foldWorkflowAgentRecords(fold, AGENT, [turn('u2', '/b/y.ts', '/b')]);
    expect(published.agents[0].where).toEqual({ cwd: '/a', edited: ['/a'] });
  });
});
```

- [ ] **Step 2: Write the failing tests for the run fold**

Append to `src/server/workflow.test.ts` (it already has `ev` and `run` helpers inside `describe('foldWorkflows')`; add a new `describe` at the file's top level that redefines the two small helpers it needs, and import `emptySplit` from `../shared/workflow-usage` and `type { Repo, WorkflowAgent }` from `../shared/domain`):

```ts
describe('foldWorkflows: what an agent works on, and where', () => {
  const row = (payload: unknown, seq: number, kind: 'workflow' | 'workflow-usage' = 'workflow'): StoredEvent =>
    ({ seq, ts: seq, kind, payload }) as StoredEvent;
  const wfRun = (over: Partial<WorkflowRun>): WorkflowRun => ({
    runId: 'wf_a', status: 'completed', agents: [], phases: [], logs: [], live: false, ...over,
  });
  const agent = (over: Partial<WorkflowAgent>): WorkflowAgent => ({ agentId: 'a1111111111111111', state: 'done', ...over });
  const only = (events: StoredEvent[], deps = {}) => foldWorkflows(events, deps)[0].agents[0];
  const repo: Repo = { key: 'A', name: 'api', root: '/r/a', worktree: true };

  it('reads its label and phase as what it was dispatched with', () => {
    const a = only([row(wfRun({ agents: [agent({ label: 'first', phaseTitle: 'Read', prompt: 'Read the files' })] }), 1)]);
    expect(a.work).toEqual({ text: 'first · Read', source: 'dispatched' });
  });

  it('falls back to its prompt, and shows the tool only while it runs', () => {
    const running = only([row(wfRun({ live: false, agents: [agent({ state: 'run', prompt: 'Read the files', lastTool: 'Grep foo' })] }), 1)]);
    expect(running.work).toEqual({ text: 'Read the files', source: 'prompt', tool: 'Grep foo' });
    const done = only([row(wfRun({ agents: [agent({ state: 'done', prompt: 'Read the files', lastTool: 'Grep foo' })] }), 1)]);
    expect(done.work).toEqual({ text: 'Read the files', source: 'prompt' });
  });

  it('says not reported yet for an agent of a live run whose label is not on disk', () => {
    const a = only([row(wfRun({ live: true, status: 'running', agents: [agent({ state: 'run' })] }), 1)]);
    expect(a.work).toEqual({ text: 'not reported yet', source: 'unreported' });
  });

  it('shows nothing for a finished agent with no label and no prompt', () => {
    expect(only([row(wfRun({ agents: [agent({})] }), 1)]).work).toBeUndefined();
  });

  it('places an agent from its own transcript, and inherits the session folder without one', () => {
    const measured = { runId: 'wf_a', agents: [{ agentId: 'a1111111111111111', split: emptySplit(), where: { edited: ['/r/a/src'] } }], split: emptySplit(), burn: { startedAt: 0, stepMs: 1, cumulative: [] } };
    const events = [row(wfRun({ agents: [agent({})] }), 1), row(measured, 2, 'workflow-usage')];
    const deps = { repoOf: (f: string) => (f.startsWith('/r/a') ? repo : undefined), sessionFolder: '/r/a' };
    expect(only(events, deps).where).toMatchObject({ folder: '/r/a/src', source: 'edited', repo: { name: 'api', worktree: true } });
    expect(only([row(wfRun({ agents: [agent({})] }), 1)], deps).where).toMatchObject({ source: 'inherited', repo: { name: 'api' } });
    expect(only([row(wfRun({ agents: [agent({})] }), 1)]).where).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run both files to see the new cases fail**

Run: `npx vitest run src/shared/workflow-usage.test.ts src/server/workflow.test.ts`
Expected: the new cases FAIL; every existing case passes. If `burn` needs a different shape to type-check, copy the one an existing test in the file uses.

- [ ] **Step 4: Carry the facts in `workflow-usage.ts`**

In `src/shared/workflow-usage.ts`:
1. `import { emptyFacts, foldFacts, type WhereFacts } from './where';`
2. `WorkflowUsageFold` gains `where: Map<string, WhereFacts>;`; `emptyWorkflowUsageFold()` returns `{ agents: new Map(), where: new Map() }`.
3. `WorkflowAgentUsage` gains `/** Absent until a record of its own says where it works. */ where?: WhereFacts;`
4. In `foldWorkflowAgentRecords`, as the first statements after the signature: 

```ts
  const facts = fold.where.get(agentId) ?? emptyFacts();
  fold.where.set(agentId, facts);
  foldFacts(facts, records);
```

5. In `workflowUsageOf`, inside the loop, before `agents.push`, `const facts = fold.where.get(agentId);` and change the push to:

```ts
    agents.push({
      agentId,
      split: own,
      ...(model ? { model } : {}),
      ...(facts && (facts.cwd !== undefined || facts.edited.length > 0)
        ? { where: { ...(facts.cwd !== undefined ? { cwd: facts.cwd } : {}), edited: [...facts.edited] } }
        : {}),
    });
```

- [ ] **Step 5: Set work and where in `foldWorkflows`**

In `src/server/workflow.ts`:

```ts
import type { ConsoleMode, WorkflowAgent, WorkflowRun } from '../shared/domain';
import { whereOf, type WhereDeps, type WhereFacts } from '../shared/where';
import { workOf } from '../shared/work';
```

Add above `foldWorkflows`:

```ts
/**
 * What one workflow agent works on and where. Its label and phase are what it
 * was dispatched with; a live run has no snapshot yet, so an agent without a
 * label reads "not reported yet" rather than blank. The tool shows only while
 * the agent runs.
 */
export function placeAgent(live: boolean, agent: WorkflowAgent, facts: WhereFacts | undefined, deps: WhereDeps): WorkflowAgent {
  const dispatched = agent.label ? (agent.phaseTitle ? `${agent.label} · ${agent.phaseTitle}` : agent.label) : undefined;
  const work = workOf({
    dispatched,
    prompt: agent.prompt,
    tool: agent.state === 'run' ? agent.lastTool : undefined,
    unreported: live && !agent.label,
  });
  const where = whereOf(facts, deps.sessionFolder ?? '', deps.repoOf ?? (() => undefined));
  if (!work && !where) return agent;
  return { ...agent, ...(work ? { work } : {}), ...(where ? { where } : {}) };
}
```

Change the signature to `foldWorkflows(events: readonly StoredEvent[], deps: WhereDeps = {}): WorkflowRun[]` and replace the `const runs = ...` block with:

```ts
  const runs = [...byRun.values()].map((run) => {
    const measured = usage.get(run.runId);
    const attached = measured && measured.agents.length > 0 ? attachWorkflowUsage(run.agents, measured) : undefined;
    const base: WorkflowRun = attached ? { ...run, agents: attached.agents, usage: attached.usage } : run;
    const facts = new Map((measured?.agents ?? []).map((a) => [a.agentId, a.where] as const));
    return { ...base, agents: base.agents.map((a) => placeAgent(run.live, a, facts.get(a.agentId), deps)) };
  });
```

- [ ] **Step 6: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/shared/workflow-usage.test.ts src/server/workflow.test.ts src/server/harness/claude/workflow-agents.test.ts`
Expected: PASS.

- [ ] **Step 7: Prove a test can fail**

Change `unreported: live && !agent.label` to `unreported: !agent.label`, see "shows nothing for a finished agent" fail, undo. Remove `foldFacts(facts, records);`, see the first usage case fail, undo.

- [ ] **Step 8: Commit**

```bash
git commit -m "feat(workflow): show what a workflow agent works on, and where" -m "A workflow agent shows its label and phase, or not reported yet while a live run has no label, and carries the folders it edited with its usage." -m "<Co-Authored-By line>" -- src/shared/workflow-usage.ts src/shared/workflow-usage.test.ts src/server/workflow.ts src/server/workflow.test.ts
```

### Task 5: The server resolves repositories and annotates sessions

**Files:**
- Modify: `src/server/harness/registry.ts`, `src/server/harness/registry.test.ts`, `src/server/index.ts`, `src/server/index.wiring.test.ts`

**Interfaces:**
- Consumes: `createRepos`, `Repos` (Task 2); `WhereDeps` (Task 1) as taken by `project` (Task 3); `Repo` (Task 1).
- Produces: `createRegistry(harnesses, repos?)` whose `listLive` rows and `listPast` sessions carry `repo` when the folder is a repository; the published frame's agents, subagents and workflow agents carry `work` and `where`.

- [ ] **Step 1: Write the failing registry tests**

Append to `src/server/harness/registry.test.ts` (import `Repo` from `../../shared/domain` and `pastRow` from `./fake.testkit` if they are not imported yet):

```ts
describe('the repository on a session', () => {
  const api: Repo = { key: 'K', name: 'api', root: '/r/api', worktree: false };
  const repos = { of: async (folder: string) => (folder.startsWith('/r/api') ? api : undefined) };
  const codex = () => fakeHarness(
    [liveRow({ id: 'codex__in', folder: '/r/api/src' }), liveRow({ id: 'codex__out', folder: '/tmp/x' })],
    [pastRow({ id: 'codex__old', folder: '/r/api' }), pastRow({ id: 'codex__loose', folder: '/tmp/y' })],
  );

  it('puts it on each live row and each ended session, and leaves it off outside git', async () => {
    const registry = createRegistry([codex()], repos);
    const { rows } = await registry.listLive('');
    expect(rows.find((r) => r.id === 'codex__in')?.repo).toEqual(api);
    expect(rows.find((r) => r.id === 'codex__out')).not.toHaveProperty('repo');
    const past = await registry.listPast();
    expect(past.find((r) => r.id === 'codex__old')?.repo).toEqual(api);
    expect(past.find((r) => r.id === 'codex__loose')).not.toHaveProperty('repo');
  });

  it('costs a row its repository, and nothing more, when the lookup fails', async () => {
    const broken = { of: async () => { throw new Error('unreadable'); } };
    const { rows } = await createRegistry([codex()], broken).listLive('');
    expect(rows.map((r) => r.id).sort()).toEqual(['codex__in', 'codex__out']);
    expect(rows.every((r) => r.repo === undefined)).toBe(true);
  });

  it('keeps it on the rows it holds when a listing fails', async () => {
    let fail = false;
    const flaky = { ...codex(), listLive: async (current: string) => { if (fail) throw new Error('x'); return codex().listLive(current); } };
    const registry = createRegistry([flaky], repos);
    await registry.listLive('');
    fail = true;
    const { rows } = await registry.listLive('');
    expect(rows.find((r) => r.id === 'codex__in')?.repo).toEqual(api);
  });
});
```

- [ ] **Step 2: Write the failing wiring test**

In `src/server/index.wiring.test.ts`, give `liveSession` an optional third argument and use it:

```ts
  async function liveSession(dir: string, sessionId: string, cwd = process.cwd()) {
    await fs.writeFile(path.join(dir, 'projects', SLUG, `${sessionId}.jsonl`), '');
    await fs.writeFile(
      path.join(dir, 'sessions', `${process.pid}.json`),
      JSON.stringify({ sessionId, pid: process.pid, cwd }),
    );
  }
```

Then add, next to the other solo-session tests (add `vi` to the vitest import if it is missing):

```ts
  it('places a session, and the agent working in it, in the repository its folder belongs to', async () => {
    const dir = await emptyHome();
    await fs.mkdir(path.join(dir, 'projects', SLUG), { recursive: true });
    const secret = 's3cret-token';
    const repo = path.join(dir, 'work', 'api');
    await fs.mkdir(path.join(repo, '.git'), { recursive: true });
    await fs.writeFile(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/feat\n');
    await fs.writeFile(path.join(repo, '.git', 'config'), `[remote "origin"]\n\turl = https://user:${secret}@github.com/acme/api.git\n`);
    await liveSession(dir, SOLO_SESSION, repo);
    await fs.writeFile(
      path.join(dir, 'projects', SLUG, `${SOLO_SESSION}.jsonl`),
      assistantLine('44444444-4444-4444-4444-444444444444', SOLO_LINE),
    );
    const url = await boot(dir, ['--session', SOLO_SESSION], null);

    expect((await sessionsOf(url))[0].repo).toMatchObject({ name: 'api', branch: 'feat', worktree: false });
    await vi.waitFor(async () => {
      const state = await snapshot(url);
      expect(state.agents[0]?.where).toMatchObject({ source: 'inherited', repo: { name: 'api', branch: 'feat' } });
      expect(JSON.stringify(state)).not.toContain(secret);
    }, { timeout: 10_000 });
  }, 20_000);
```

- [ ] **Step 3: Run both files to see the new cases fail**

Run: `npx vitest run src/server/harness/registry.test.ts src/server/index.wiring.test.ts -t "repository"`
Expected: FAIL: `createRegistry` takes one argument and rows carry no `repo`.

- [ ] **Step 4: Annotate sessions in the registry**

In `src/server/harness/registry.ts`: `import type { Repos } from '../repos';` and `import type { Repo } from '../../shared/domain';`. Change the signature to `createRegistry(harnesses: readonly Harness[], repos?: Pick<Repos, 'of'>): Registry`. Above `return`, add:

```ts
  /** The repository of each row's folder. One that cannot be read costs its row the label and nothing else. */
  const withRepo = async <T extends { folder: string; repo?: Repo }>(rows: T[]): Promise<T[]> => {
    if (!repos) return rows;
    return Promise.all(
      rows.map(async (row) => {
        try {
          const repo = await repos.of(row.folder);
          return repo ? { ...row, repo } : row;
        } catch (err) {
          logError('repository of a session', err);
          return row;
        }
      }),
    );
  };
```

In `listLive`, make the returned `rows` value `await withRepo(<the expression it returns today>)` so rows kept from an earlier read are annotated too. In `listPast`, return `withRepo(answers.flatMap(...).sort(...))` (await it).

- [ ] **Step 5: Wire `repos` into the server**

In `src/server/index.ts`:

1. `import { createRepos } from './repos';`
2. Above the registry: `const repos = createRepos();` and `createRegistry([claude, ...extra], repos)`.
3. In `publish`, before `const team = project(...)`:

```ts
    // The agents with no folder of their own inherit the one of the session on screen.
    const sessionFolder = liveRows ? markCurrent(liveRows, currentSession, currentTeam).find((r) => r.current)?.folder : undefined;
    const where = { repoOf: (folder: string) => repos.peek(folder), sessionFolder };
```

   and call `project(events, cli.readOnly, Date.now(), where)` and `foldWorkflows(events, where)` (the first call site, in `publish`; the other `foldWorkflows`/`project` calls, which serve other purposes, stay as they are).
4. Right after `const hub = createStream(publish);` add `repos.onResolved(() => hub.publish());`, with one comment line saying a lookup that lands changes the frame.

- [ ] **Step 6: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/server/harness src/server/index.wiring.test.ts src/server/index.test.ts src/server/http.test.ts`
Expected: PASS. If `liveRows` or `currentTeam` is declared after `publish` in a way the compiler rejects, move the two lines you added next to the declaration they need, keeping the order of the existing switch operations.

- [ ] **Step 7: Prove the tests can fail**

(1) In `withRepo`, return `row` unconditionally; see the registry cases and the wiring case fail; undo. (2) Delete the `repos.onResolved(...)` line; see the wiring case time out on `where`; undo.

- [ ] **Step 8: Commit**

```bash
git commit -m "feat(server): place sessions and their agents in a repository" -m "The registry puts the repository on each live and ended session, the server passes the resolver to the fold, and a lookup that lands republishes the frame." -m "<Co-Authored-By line>" -- src/server/harness/registry.ts src/server/harness/registry.test.ts src/server/index.ts src/server/index.wiring.test.ts
```

### Task 6: One component for work, one for where, in four views

**Files:**
- Create: `src/web/components/AgentWork.tsx`, `AgentWork.test.tsx`, `AgentWhere.tsx`, `AgentWhere.test.tsx`
- Modify: `src/web/views/Overview.tsx`, `src/web/views/overview-rows.ts`, `src/web/views/Wall.tsx`, `src/web/views/Trace.tsx`, `src/web/views/WorkflowAgents.tsx`, and the tests beside each

**Interfaces:**
- Consumes: `Work`, `Where` on `Agent`, `Subagent`, `WorkflowAgent` (Task 1).
- Produces: `<AgentWork work={Work | undefined} />` and `<AgentWhere where={Where | undefined} />`.

- [ ] **Step 1: Write the failing component tests**

Create `src/web/components/AgentWork.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AgentWork } from './AgentWork';

afterEach(cleanup);

it('draws the work, and says where it came from', () => {
  render(<AgentWork work={{ text: 'Write the parser', source: 'task' }} />);
  const el = screen.getByTestId('agent-work');
  expect(el.textContent).toBe('Write the parser');
  expect(el.getAttribute('data-source')).toBe('task');
  expect(el.getAttribute('title')).toBe('the task it owns');
});

it('draws the running tool beside the work, never in its place', () => {
  render(<AgentWork work={{ text: 'Write the parser', source: 'task', tool: 'Edit parser.ts' }} />);
  expect(screen.getByTestId('agent-work-text').textContent).toBe('Write the parser');
  expect(screen.getByTestId('agent-work-tool').textContent).toBe('Edit parser.ts');
});

it('names each source in the hover text', () => {
  const sources = { dispatched: 'what it was dispatched with', prompt: 'its latest prompt', unreported: 'its label has not reached disk yet' } as const;
  for (const [source, note] of Object.entries(sources)) {
    render(<AgentWork work={{ text: 'x', source: source as keyof typeof sources }} />);
    expect(screen.getByTestId('agent-work').getAttribute('title')).toBe(note);
    cleanup();
  }
});

it('draws nothing for an agent with no work', () => {
  const { container } = render(<AgentWork work={undefined} />);
  expect(container.firstChild).toBeNull();
});
```

Create `src/web/components/AgentWhere.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Repo, Where } from '../../shared/domain';
import { AgentWhere, repoLabel } from './AgentWhere';

afterEach(cleanup);

const repo = (name: string, over: Partial<Repo> = {}): Repo => ({ key: name, name, root: `/r/${name}`, worktree: false, ...over });
const where = (over: Partial<Where> = {}): Where => ({ folder: '/r/api/src', repo: repo('api', { branch: 'feat/x' }), source: 'edited', also: [], ...over });

it('labels a repository with its branch', () => {
  expect(repoLabel(repo('api', { branch: 'main' }))).toBe('api:main');
  expect(repoLabel(repo('api'))).toBe('api');
});

it('draws repository and branch, with the full path on demand', () => {
  render(<AgentWhere where={where()} />);
  expect(screen.getByTestId('agent-where-repo').textContent).toBe('api:feat/x');
  expect(screen.getByTestId('agent-where').getAttribute('title')).toContain('/r/api/src');
});

it('marks a worktree, and a folder it only inherited', () => {
  render(<AgentWhere where={where({ repo: repo('api', { worktree: true }), source: 'inherited' })} />);
  expect(screen.getByTestId('agent-where-worktree')).toBeTruthy();
  expect(screen.getByTestId('agent-where-inherited')).toBeTruthy();
});

it('does not mark an ordinary clone or an edited folder', () => {
  render(<AgentWhere where={where()} />);
  expect(screen.queryByTestId('agent-where-worktree')).toBeNull();
  expect(screen.queryByTestId('agent-where-inherited')).toBeNull();
  expect(screen.queryByTestId('agent-where-also')).toBeNull();
});

it('counts the other repositories it edited and lists them on demand', () => {
  render(<AgentWhere where={where({ also: [repo('web', { branch: 'main' }), repo('docs')] })} />);
  const more = screen.getByTestId('agent-where-also');
  expect(more.textContent).toBe('+2');
  expect(more.getAttribute('title')).toBe('web:main\ndocs');
});

it('shows the folder alone outside git', () => {
  render(<AgentWhere where={{ folder: '/tmp/scratch/play', source: 'reported', also: [] }} />);
  expect(screen.getByTestId('agent-where-repo').textContent).toBe('play');
  expect(screen.getByTestId('agent-where').getAttribute('title')).toContain('/tmp/scratch/play');
});

it('draws nothing for an agent with no where', () => {
  const { container } = render(<AgentWhere where={undefined} />);
  expect(container.firstChild).toBeNull();
});
```

- [ ] **Step 2: Write the failing view tests**

For each of the four views, add one case to the view's existing test file that renders the view the way its first existing case does, with an agent that carries `work` and `where`, and asserts both components are drawn. Use these agents and assertions, adapting only the render call to the file's own fixtures:

- `Overview.test.tsx`: a teammate `{ ...an existing fixture agent, work: { text: 'Write the parser', source: 'task', tool: 'Edit parser.ts' }, where: { folder: '/r/api', repo: { key: 'api', name: 'api', root: '/r/api', branch: 'main', worktree: false }, source: 'edited', also: [] } }` → `screen.getByTestId('agent-work-text').textContent` is `Write the parser` and `screen.getByTestId('agent-where-repo').textContent` is `api:main`. Another agent in the same render without either draws neither (`queryAllByTestId('agent-work')` has length 1).
- `Wall.test.tsx`: the same agent in a wall column → the same two assertions inside `within(screen.getByTestId('wall-column'))`.
- `Trace.test.tsx`: a subagent `{ ...an existing fixture subagent, work: { text: 'Look around the parser', source: 'dispatched' }, where: { folder: '/r/api', repo: <the same repo>, source: 'inherited', also: [] } }` → the same two assertions, plus `agent-where-inherited` is present.
- `WorkflowAgents.test.tsx`: the first `AGENTS` entry gains `work: { text: 'impl:task-9 · Build', source: 'dispatched', tool: 'Grep foo' }` and `where: { folder: '/r/api/wt', repo: { key: 'api', name: 'api', root: '/r/api/wt', branch: 'impl', worktree: true }, source: 'edited', also: [] }`; the column headers include `WORK` and `WHERE`; row one draws `agent-work-text` `impl:task-9 · Build` and `agent-where-worktree`; row two (no work, no where) draws neither.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run src/web/components/AgentWork.test.tsx src/web/components/AgentWhere.test.tsx src/web/views/Overview.test.tsx src/web/views/Wall.test.tsx src/web/views/Trace.test.tsx src/web/views/WorkflowAgents.test.tsx`
Expected: the two component files fail to import; the four view cases FAIL; every other case passes.

- [ ] **Step 4: Write `AgentWork.tsx`**

Create `src/web/components/AgentWork.tsx`:

```tsx
import type { CSSProperties } from 'react';
import type { Work, WorkSource } from '../../shared/domain';

const NOTE: Record<WorkSource, string> = {
  task: 'the task it owns',
  dispatched: 'what it was dispatched with',
  prompt: 'its latest prompt',
  unreported: 'its label has not reached disk yet',
};

const CLIP: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

/** What an agent is working on. The tool it is running rides beside the text and never replaces it. */
export function AgentWork({ work }: { work: Work | undefined }) {
  if (!work) return null;
  return (
    <span
      data-testid="agent-work"
      data-source={work.source}
      title={NOTE[work.source]}
      style={{ display: 'flex', gap: '6px', alignItems: 'baseline', fontSize: '10.5px', ...CLIP }}
    >
      <span
        data-testid="agent-work-text"
        style={{ ...CLIP, color: work.source === 'unreported' ? 'var(--color-neutral-600)' : 'var(--color-neutral-300)', fontStyle: work.source === 'unreported' ? 'italic' : undefined }}
      >
        {work.text}
      </span>
      {work.tool && (
        <span data-testid="agent-work-tool" style={{ ...CLIP, flex: 'none', maxWidth: '45%', color: 'var(--color-neutral-600)' }}>
          {work.tool}
        </span>
      )}
    </span>
  );
}
```

Note: the first test reads `el.textContent` of the whole span, which is the text alone when there is no tool. Keep it that way.

- [ ] **Step 5: Write `AgentWhere.tsx`**

Create `src/web/components/AgentWhere.tsx`:

```tsx
import type { CSSProperties } from 'react';
import type { Repo, Where } from '../../shared/domain';

const CLIP: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const MARK: CSSProperties = { flex: 'none', fontSize: '9.5px', color: 'var(--color-neutral-600)' };

const base = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** `name:branch`, or the name alone on a detached HEAD. */
export const repoLabel = (repo: Repo): string => (repo.branch ? `${repo.name}:${repo.branch}` : repo.name);

/**
 * Where an agent works: repository and branch, a mark for a linked worktree and
 * for a folder it only inherited from its session, `+N` when it edited more than
 * one repository (the others on hover) and the full path on hover. Outside git
 * the folder is shown.
 */
export function AgentWhere({ where }: { where: Where | undefined }) {
  if (!where) return null;
  const { repo, also } = where;
  return (
    <span
      data-testid="agent-where"
      title={[where.folder, ...also.map(repoLabel)].join('\n')}
      style={{ display: 'flex', gap: '6px', alignItems: 'baseline', fontSize: '10.5px', ...CLIP }}
    >
      <span data-testid="agent-where-repo" style={{ ...CLIP, color: 'var(--color-neutral-400)' }}>
        {repo ? repoLabel(repo) : base(where.folder)}
      </span>
      {repo?.worktree && <span data-testid="agent-where-worktree" style={MARK}>worktree</span>}
      {where.source === 'inherited' && <span data-testid="agent-where-inherited" style={MARK}>inherited</span>}
      {also.length > 0 && (
        <span data-testid="agent-where-also" title={also.map(repoLabel).join('\n')} style={MARK}>
          {`+${also.length}`}
        </span>
      )}
    </span>
  );
}
```

The outer `title` joins the folder and the other repositories with a newline character; check the escapes in the file read `'\n'` (one backslash), not `'\\n'`.

- [ ] **Step 6: Draw them in the four views**

- `src/web/views/Overview.tsx`: in the cell that draws the agent's name and status, under the existing lines, add `<AgentWork work={agent.work} />` and `<AgentWhere where={agent.where} />`, each on its own line (a flex column with `gap: 2px`). No new column. `overview-rows.ts` does not change.
- `src/web/views/Wall.tsx`: after the `LINE` that holds `wall-status`/`wall-role`, add two more lines with the two components, inside the column header.
- `src/web/views/Trace.tsx`: in each subagent row, after the subagent's name, draw both components from `subagent.work` and `subagent.where`.
- `src/web/views/WorkflowAgents.tsx`: add a `WORK` and a `WHERE` column between `PROMPT` and `MODEL` (widths `'200px'` and `'150px'`, header and row), drawing `agent.work` and `agent.where`; keep the `PROMPT` column.

- [ ] **Step 7: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/web`
Expected: PASS, the whole `src/web` directory, so no other view test broke.

- [ ] **Step 8: Prove a test can fail**

In `AgentWork.tsx` render the tool in place of the text when the tool is set, see the "beside the work" case fail, undo. In `AgentWhere.tsx` remove the `where.source === 'inherited'` check, see the "does not mark" case fail, undo.

- [ ] **Step 9: Commit**

```bash
git add src/web/components/AgentWork.tsx src/web/components/AgentWork.test.tsx src/web/components/AgentWhere.tsx src/web/components/AgentWhere.test.tsx
git commit -m "feat(web): draw what each agent works on and where, in four views" -m "AgentWork and AgentWhere are the only two components that draw the fields; the overview, wall, trace and workflow agents views use them." -m "<Co-Authored-By line>" -- src/web/components/AgentWork.tsx src/web/components/AgentWork.test.tsx src/web/components/AgentWhere.tsx src/web/components/AgentWhere.test.tsx src/web/views/Overview.tsx src/web/views/Overview.test.tsx src/web/views/Wall.tsx src/web/views/Wall.test.tsx src/web/views/Trace.tsx src/web/views/Trace.test.tsx src/web/views/WorkflowAgents.tsx src/web/views/WorkflowAgents.test.tsx
```

### Task 7: Session repository on every session surface, and the filter

**Files:**
- Modify: `src/web/views/sessions-list.ts`, `src/web/views/sessions-list.test.ts`, `src/web/views/Sessions.tsx`, `src/web/views/Sessions.test.tsx`, `src/web/chrome/TeamSelect.tsx`, `src/web/chrome/StatusBar.tsx`, and the tests beside them

**Interfaces:**
- Consumes: `SessionRow.repo`, `PastSession.repo` (Tasks 1 and 5).
- Produces: `reposAcross(live, past): Repo[]`, `matchesRepo(row, key)`.

- [ ] **Step 1: Write the failing tests for the list helpers**

Append to `src/web/views/sessions-list.test.ts` (it already imports from `./sessions-list`; add `matchesRepo` and `reposAcross`, and `import type { Repo } from '../../shared/domain';`):

```ts
describe('repositories across sessions', () => {
  const repo = (key: string, name: string, over: Partial<Repo> = {}): Repo => ({ key, name, root: `/w/${key}`, worktree: false, ...over });
  const row = (id: string, r?: Repo) => ({ id, folder: '/w', ...(r ? { repo: r } : {}) });

  it('lists each repository once, worktrees together, by name', () => {
    const live = [row('1', repo('K2', 'web')), row('2', repo('K1', 'api', { worktree: true, root: '/w/api-wt' })), row('3')];
    const past = [row('4', repo('K1', 'api')), row('5', repo('K3', 'docs'))];
    expect(reposAcross(live as never, past as never).map((r) => r.key)).toEqual(['K1', 'K2', 'K3']);
  });

  it('keeps two repositories that share a name apart', () => {
    const rows = [row('1', repo('K1', 'app')), row('2', repo('K2', 'app'))];
    expect(reposAcross(rows as never, []).map((r) => r.key)).toEqual(['K1', 'K2']);
  });

  it('matches every row for no repository, else only its own, and never a session outside git', () => {
    expect(matchesRepo(row('1'), '')).toBe(true);
    expect(matchesRepo(row('1', repo('K1', 'api')), 'K1')).toBe(true);
    expect(matchesRepo(row('1', repo('K1', 'api')), 'K2')).toBe(false);
    expect(matchesRepo(row('1'), 'K1')).toBe(false);
  });
});
```

- [ ] **Step 2: Write the failing page tests**

Append to `src/web/views/Sessions.test.tsx`:

```tsx
const API = { key: 'K1', name: 'api', root: '/w/api', worktree: false };
const API_TREE = { key: 'K1', name: 'api', root: '/w/api-tree', branch: 'feat', worktree: true };
const WEB = { key: 'K2', name: 'web', root: '/w/web', worktree: false };
const liveRow = (title: string, folder: string, repo?: SessionRow['repo']): SessionRow => ({
  ...LIVE[0], id: `live-${title}`, title, folder, current: false, ...(repo ? { repo } : {}),
});
const REPO_LIVE = [liveRow('api main', '/w/api', API), liveRow('api tree', '/w/api-tree', API_TREE), liveRow('web live', '/w/web', WEB), liveRow('plain live', '/tmp/plain')];
const repoPast = () => [
  past(1, { title: 'api old', folder: '/w/api', repo: API }),
  past(2, { title: 'web old', folder: '/w/web', repo: WEB }),
  past(3, { title: 'loose old', folder: '/tmp/loose' }),
];
const repoSelect = () => screen.getByRole('combobox', { name: 'repository' });

it('offers each repository once, worktrees together', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  expect(within(repoSelect()).getAllByRole('option').map((o) => o.textContent)).toEqual(['all repositories', 'api', 'web']);
});

it('narrows live and ended sessions to one repository, and its worktrees come with it', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(repoSelect(), { target: { value: 'K1' } });
  expect(titles('sessions-live')).toEqual(['api main', 'api tree']);
  expect(titles('sessions-ended')).toEqual(['api old']);
});

it('combines the repository with the search and the folder, and a clear puts everything back', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(repoSelect(), { target: { value: 'K1' } });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tree' } });
  expect(titles('sessions-live')).toEqual(['api tree']);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/w/api' } });
  expect(titles('sessions-live')).toEqual(['api main']);
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '' } });
  fireEvent.change(repoSelect(), { target: { value: '' } });
  expect(titles('sessions-live')).toEqual(['api main', 'api tree', 'web live', 'plain live']);
});

it('still finds a session outside git by its folder', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/tmp/plain' } });
  expect(titles('sessions-live')).toEqual(['plain live']);
});

it('says when the filters leave nothing, and clears them on a click', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  fireEvent.change(repoSelect(), { target: { value: 'K1' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'folder' }), { target: { value: '/w/web' } });
  expect(screen.getByText('nothing matches these filters')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'clear filters' }));
  expect(titles('sessions-live')).toHaveLength(4);
  expect(screen.queryByText('nothing matches these filters')).toBeNull();
});

it('shows the repository on each row, marks a worktree, and the folder outside git', async () => {
  listing = repoPast();
  await show({ live: REPO_LIVE, here: REPO_LIVE[0].id });
  const where = within(screen.getByTestId('sessions-live')).getAllByTestId('session-where').map((el) => el.textContent);
  expect(where).toEqual(['api', 'api · worktree', 'web', 'plain']);
});

it('tells two repositories with one name apart by their path', async () => {
  listing = [];
  const twin = { key: 'K9', name: 'api', root: '/other/api', worktree: false };
  await show({ live: [liveRow('a', '/w/api', API), liveRow('b', '/other/api', twin)], here: 'live-a' });
  const labels = within(repoSelect()).getAllByRole('option').map((o) => o.textContent);
  expect(labels.slice(1).every((l) => l?.includes('·'))).toBe(true);
  expect(new Set(labels).size).toBe(labels.length);
});
```

(Import `SessionRow` next to `PastSession` at the top of the file.) Then, in `src/web/chrome/TeamSelect.test.tsx` add one case that renders the picker the way its first case does with a row `{ ...row, repo: { key: 'K1', name: 'api', root: '/w/api-tree', worktree: true } }` and expects `screen.getByTestId('team-repo').textContent` to be `api · worktree`, and that a row without `repo` draws none. In `src/web/chrome/StatusBar.test.tsx` add one case with a state whose `sessions` holds `[{ ...a row, current: true, repo: { key: 'K1', name: 'api', root: '/w/api', worktree: false } }]` and expect `status-repo` to read `api`; with no current row's repo, `queryByTestId('status-repo')` is null.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run src/web/views/sessions-list.test.ts src/web/views/Sessions.test.tsx src/web/chrome/TeamSelect.test.tsx src/web/chrome/StatusBar.test.tsx`
Expected: the new cases FAIL; the existing ones pass.

- [ ] **Step 4: Add the helpers**

In `src/web/views/sessions-list.ts` (add `Repo` to the first import):

```ts
/** Every repository in the sessions, once, worktrees of one repository together; by name, then key. */
export function reposAcross(live: readonly SessionRow[], past: readonly PastSession[]): Repo[] {
  const byKey = new Map<string, Repo>();
  for (const r of [...live, ...past]) if (r.repo && !byKey.has(r.repo.key)) byKey.set(r.repo.key, r.repo);
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** No repository chosen matches every row; a session outside git matches none that was chosen. */
export const matchesRepo = (row: { repo?: Repo }, key: string): boolean => key === '' || row.repo?.key === key;
```

- [ ] **Step 5: Draw the filter and the repository on the sessions page**

In `src/web/views/Sessions.tsx`:

1. Import `matchesRepo, reposAcross` from `./sessions-list`.
2. Next to `const [folder, setFolder] = useState('');` add `const [repoKey, setRepoKey] = useState('');`.
3. Replace the `scope`/`wanted` lines with:

```tsx
  const folders = useMemo(() => foldersAcross(live, ended), [live, ended]);
  const repos = useMemo(() => reposAcross(live, ended), [live, ended]);
  // A folder or repository whose last session went away takes its filter with it.
  const scope = folders.includes(folder) ? folder : '';
  const repoScope = repos.some((r) => r.key === repoKey) ? repoKey : '';
  const wanted = (r: SessionRow | PastSession) =>
    (scope === '' || r.folder === scope) && matchesRepo(r, repoScope) && matches(r, query);
  // Two repositories can share a name; the path tells them apart.
  const repoName = (r: Repo) => (repos.filter((o) => o.name === r.name).length > 1 ? `${r.name} · ${shortPath(r.root)}` : r.name);
```

(keep the existing `folders` line only once). Import `type Repo` with the other domain types.
4. Replace the `nothing` line with:

```tsx
  const filtered = scope !== '' || repoScope !== '';
  const nothing = (query.trim() !== '' || filtered) && liveRows.length === 0 && endedRows.length === 0 && past.kind === 'ready';
  const clearFilters = () => narrow(() => { setFolder(''); setRepoKey(''); });
```

5. After the folder `<select>` add:

```tsx
        <select
          aria-label="repository"
          value={repoScope}
          onChange={(e) => narrow(() => setRepoKey(e.target.value))}
          style={{ ...CONTROL, flex: '0 1 auto', minWidth: 90, maxWidth: 200 }}
        >
          <option value="">all repositories</option>
          {repos.map((r) => (
            <option key={r.key} value={r.key}>{repoName(r)}</option>
          ))}
        </select>
```

6. Replace the `{nothing && ...}` line with:

```tsx
        {nothing && (
          <p style={{ ...QUIET, padding: '0 10px', display: 'flex', gap: 10 }}>
            <span>{query.trim() !== '' ? `nothing matches "${query.trim()}"` : 'nothing matches these filters'}</span>
            {filtered && <button type="button" onClick={clearFilters} style={LINK}>clear filters</button>}
          </p>
        )}
```

7. Replace the folder cell in `row(...)` with:

```tsx
        <span data-testid="session-where" title={shortPath(r.repo?.root ?? r.folder)} style={{ ...CELL, ...QUIET }}>
          {r.repo ? `${r.repo.name}${r.repo.worktree ? ' · worktree' : ''}` : folderBase(r.folder)}
        </span>
```

- [ ] **Step 6: Draw the repository in the picker and the header**

In `src/web/chrome/TeamSelect.tsx`, just before the `{row.branch && (` block add:

```tsx
          {row.repo && (
            <span data-testid="team-repo" title={row.repo.root} style={{ color: 'var(--color-neutral-500)', fontSize: '10.5px', whiteSpace: 'nowrap', flex: 'none' }}>
              {`${row.repo.name}${row.repo.worktree ? ' · worktree' : ''}`}
            </span>
          )}
```

In `src/web/chrome/StatusBar.tsx`, above `const metrics`, add `const repo = state.sessions?.find((r) => r.current)?.repo;` and inside `metrics`, before the `state.branch` entry:

```tsx
    ...(repo
      ? [
          <span key="repo" data-testid="status-repo" title={repo.root} style={{ color: 'var(--color-neutral-500)', ...METRIC }}>
            {`${repo.name}${repo.worktree ? ' · worktree' : ''}`}
          </span>,
        ]
      : []),
```

If the metric ranking (`METRIC_RANK`) needs a rank for the new key, give `repo` the rank just below `branch`'s, so it sheds first when the bar runs out of room.

- [ ] **Step 7: Run the tests and the type check**

Run: `npx tsc --noEmit && npx vitest run src/web`
Expected: PASS for the whole `src/web` directory.

- [ ] **Step 8: Prove a test can fail**

In `matchesRepo` return `true` when `row.repo` is undefined, see "never a session outside git" fail, undo. In the page, drop `matchesRepo(r, repoScope)` from `wanted`, see "narrows live and ended sessions" fail, undo.

- [ ] **Step 9: Commit**

```bash
git commit -m "feat(web): show each session's repository and filter sessions by it" -m "Sessions show their repository in the picker, the header and the sessions page, which can be narrowed to one repository together with the search and folder filters." -m "<Co-Authored-By line>" -- src/web/views/sessions-list.ts src/web/views/sessions-list.test.ts src/web/views/Sessions.tsx src/web/views/Sessions.test.tsx src/web/chrome/TeamSelect.tsx src/web/chrome/TeamSelect.test.tsx src/web/chrome/StatusBar.tsx src/web/chrome/StatusBar.test.tsx
```

### Task 8: Check it on the whole console

**Files:** none in the repo, unless the check finds a defect.

**Interfaces:**
- Consumes: everything above.
- Produces: nothing.

- [ ] **Step 1: Run everything**

Run: `npx tsc --noEmit && npx vitest run`
Expected: PASS.

- [ ] **Step 2: Write the browser check**

Write the script below to a new folder from `mktemp -d`, outside the repo. It builds one throwaway Claude home with: a plain clone whose remote URL holds a credential, a linked worktree of it, a second repository, a folder outside git, and five live sessions (a team, a solo session with a subagent, a workflow session, one session in the second repository, one outside git). It drives the server of the repo you name through open, switch, switch back and restart, prints what the state held at each stop (`report.json`: the fields that existed before this batch, which must not change), and, unless the third argument is `base`, waits for and checks the new fields (`placed.json`), failing when one is missing.

```js
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [server, out] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const checking = process.argv[4] !== 'base';
const repo = process.cwd();
const { chromium } = await import(pathToFileURL(path.join(repo, 'node_modules/playwright/index.mjs')).href);
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'where-home-'));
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

const WORK = path.join(home, 'work');
const REPO = path.join(WORK, 'api');
const TREE = path.join(WORK, 'api-tree');
const OTHER = path.join(WORK, 'web');
const LOOSE = path.join(WORK, 'loose');
const SECRET = 'ghp_demoTokenValue';
const CWD = REPO;
const LEAD = 'aaaaaaaa-0000-4000-8000-000000000001';
const SOLO = 'bbbbbbbb-0000-4000-8000-000000000002';
const FLOW = 'cccccccc-0000-4000-8000-000000000003';
const WEBS = 'dddddddd-0000-4000-8000-000000000004';
const LOOS = 'eeeeeeee-0000-4000-8000-000000000005';
const TEAM = 'session-aaaaaaaa';
const slug = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-');
const project = path.join(home, 'projects', slug(CWD));
const put = async (file, body) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof body === 'string' ? body : JSON.stringify(body));
};
let n = 0;
const line = (o) => `${JSON.stringify({ cwd: CWD, entrypoint: 'cli', gitBranch: 'main', timestamp: new Date(Date.now() - 60_000 + n * 1000).toISOString(), uuid: `uuid-${++n}`, ...o })}\n`;
const says = (text, cwd = CWD) => line({ cwd, type: 'assistant', message: { id: `msg-${n}`, model: 'claude-sonnet-4-5-20250929', role: 'assistant', usage: { input_tokens: 500, output_tokens: 1000 }, content: [{ type: 'text', text }] } });
const edits = (file, cwd) => line({ cwd, type: 'assistant', message: { id: `msg-${n}`, model: 'claude-sonnet-4-5-20250929', role: 'assistant', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', id: `toolu_e${n}`, name: 'Edit', input: { file_path: file, old_string: 'a', new_string: 'b' } }] } });

try {
  // Two repositories, a linked worktree of the first, and a folder outside git.
  await put(path.join(REPO, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  await put(path.join(REPO, '.git', 'config'), `[remote "origin"]\n\turl = https://user:${SECRET}@github.com/acme/api.git\n`);
  await put(path.join(REPO, '.git', 'worktrees', 'api-tree', 'HEAD'), 'ref: refs/heads/feature\n');
  await put(path.join(REPO, '.git', 'worktrees', 'api-tree', 'commondir'), '../..\n');
  await put(path.join(TREE, '.git'), `gitdir: ${path.join(REPO, '.git', 'worktrees', 'api-tree')}\n`);
  await put(path.join(OTHER, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  await put(path.join(OTHER, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:acme/web.git\n');
  await fs.mkdir(LOOSE, { recursive: true });

  for (const [id, name, cwd] of [[LEAD, 'the team', CWD], [SOLO, 'the solo one', CWD], [FLOW, 'the workflow', CWD], [WEBS, 'the web one', OTHER], [LOOS, 'the loose one', LOOSE]]) {
    const pid = start('sleep', ['900']).pid;
    await put(path.join(home, 'sessions', `${pid}.json`), { pid, sessionId: id, cwd, status: 'busy', name });
  }
  await put(path.join(home, 'projects', slug(OTHER), `${WEBS}.jsonl`), says('the web session speaks', OTHER));
  await put(path.join(home, 'projects', slug(LOOSE), `${LOOS}.jsonl`), says('the loose session speaks', LOOSE));

  const members = ['team-lead', 'probe'].map((name) => ({ agentId: `${name}@${TEAM}`, name, joinedAt: 1, tmuxPaneId: 'in-process', subscriptions: [], cwd: CWD }));
  await put(path.join(home, 'teams', TEAM, 'config.json'), { name: TEAM, createdAt: Date.now(), leadAgentId: `team-lead@${TEAM}`, leadSessionId: LEAD, members });
  await put(path.join(home, 'teams', TEAM, 'inboxes', 'probe.json'), [{ from: 'team-lead', text: 'start with the parser', timestamp: new Date().toISOString(), read: false, type: 'message' }]);
  await put(path.join(home, 'tasks', TEAM, '1.json'), { id: '1', subject: 'Write the parser', description: 'd', status: 'in_progress', owner: 'probe', blocks: [], blockedBy: [] });
  await put(path.join(project, `${LEAD}.jsonl`), says('the lead speaks'));
  await put(path.join(project, LEAD, 'subagents', 'agent-aprobe-1111111111111111.meta.json'), { agentType: 'probe', description: 'x', name: 'probe', spawnDepth: 0, model: 'claude-opus-5', taskKind: 'in_process_teammate', teamName: TEAM });
  // The teammate edits the second repository first and the worktree last.
  await put(path.join(project, LEAD, 'subagents', 'agent-aprobe-1111111111111111.jsonl'), says('the teammate speaks') + edits(path.join(OTHER, 'src', 'a.ts'), OTHER) + edits(path.join(TREE, 'src', 'x.ts'), TREE));
  const dispatch = line({ type: 'assistant', message: { id: 'msg-dispatch', model: 'claude-sonnet-4-5-20250929', role: 'assistant', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { description: 'look around', prompt: 'look', subagent_type: 'Explore' } }] } });
  await put(path.join(project, `${SOLO}.jsonl`), dispatch + says('the solo session speaks'));
  await put(path.join(project, SOLO, 'subagents', 'agent-a2222222222222222.meta.json'), { agentType: 'Explore', description: 'look around', toolUseId: 'toolu_1', spawnDepth: 0 });
  await put(path.join(project, SOLO, 'subagents', 'agent-a2222222222222222.jsonl'), says('the subagent speaks') + edits(path.join(LOOSE, 'notes.md'), LOOSE));
  await put(path.join(project, `${FLOW}.jsonl`), says('the workflow session speaks'));
  await put(path.join(project, FLOW, 'subagents', 'workflows', 'wf_demo', 'journal.jsonl'), `${JSON.stringify({ type: 'started', key: 'k', agentId: 'a3333333333333333', label: 'first', phase: 'Read' })}\n`);
  await put(path.join(project, FLOW, 'subagents', 'workflows', 'wf_demo', 'agent-a3333333333333333.jsonl'), says('the workflow agent speaks') + edits(path.join(REPO, 'src', 'y.ts'), REPO));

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
  const placed = {};
  // What each stop must show once the repositories have resolved. Run on the new code only.
  const subagentOf = (s) => Object.values(s.subagents ?? {}).flat().find((c) => c.name === 'look around');
  const solo = (s) => {
    const c = subagentOf(s);
    return !!c && c.work?.text === 'look around' && c.where?.folder === LOOSE && !c.where.repo && s.sessions?.some((r) => r.id === SOLO && r.repo?.name === 'api');
  };
  const team = (s) => {
    const probe = s.agents.find((a) => a.name === 'probe');
    const lead = s.agents.find((a) => a.isLead);
    return probe?.work?.source === 'task' && probe.work.text === 'Write the parser' && probe.where?.source === 'edited' && probe.where.repo?.name === 'api' && probe.where.repo.worktree === true &&
      probe.where.also.map((r) => r.name).join() === 'web' && lead?.where?.source === 'inherited' && lead.where.repo?.name === 'api' && lead.where.repo.worktree === false;
  };
  const flow = (s) => {
    const a = s.workflows?.[0]?.agents.find((x) => x.label === 'first');
    return !!a && a.work?.text.startsWith('first') && a.where?.repo?.name === 'api';
  };
  const expected = { '1-solo': solo, '2-team': team, '3-workflow': flow, '4-solo-again': solo, '5-team-after-restart': team };

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const visit = async (label, session, ready) => {
    await page.goto(`http://127.0.0.1:${web}/s/${session}`);
    await page.getByTestId('splash').waitFor({ state: 'detached' });
    await until(label, async () => ready(await frame()));
    if (checking) await until(`${label}: work and where`, async () => expected[label](await frame()));
    const s = await frame();
    if (JSON.stringify(s).includes(SECRET)) throw new Error(`${label}: a credential reached the frame`);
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
    const place = (w) => w && { folder: w.folder, source: w.source, repo: w.repo && [w.repo.name, w.repo.branch, w.repo.worktree], also: w.also.map((r) => r.name) };
    placed[label] = {
      agents: s.agents.map((a) => [a.name, a.work, place(a.where)]),
      subagents: Object.values(s.subagents ?? {}).flat().map((c) => [c.name, c.work, place(c.where)]),
      workflowAgents: (s.workflows ?? []).flatMap((w) => w.agents.map((a) => [a.label, a.work, place(a.where)])),
      rows: (s.sessions ?? []).map((r) => [r.title, r.repo && [r.repo.name, r.repo.branch, r.repo.worktree]]).sort(),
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

  // The sessions page, narrowed by repository.
  await page.goto(`http://127.0.0.1:${web}/sessions`);
  await page.getByTestId('splash').waitFor({ state: 'detached' });
  const shown = async () => (await page.getByTestId('session-title').allTextContents()).sort();
  await until('the sessions page lists every live session', async () => (await shown()).length >= 5);
  placed.sessionsPage = { all: await shown() };
  if (checking) {
    await page.getByLabel('repository').selectOption({ label: 'api' });
    placed.sessionsPage.api = await shown();
    await page.screenshot({ path: path.join(out, '6-sessions-by-repo.png') });
    await page.getByLabel('repository').selectOption({ label: 'web' });
    placed.sessionsPage.web = await shown();
    if (placed.sessionsPage.api.join() !== ['the solo one', 'the team', 'the workflow'].join() || placed.sessionsPage.web.join() !== 'the web one') {
      throw new Error(`the repository filter showed ${JSON.stringify(placed.sessionsPage)}`);
    }
  }
  await browser.close();
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  await fs.writeFile(path.join(out, 'placed.json'), JSON.stringify(placed, null, 2));
  console.log(`report, placed and screenshots in ${out}`);
} finally {
  for (const child of children) child.kill('SIGTERM');
  await fs.rm(home, { recursive: true, force: true });
}
```

The script fails by itself when the new code does not show what it should, so a pass is evidence. If it fails on something that is plainly the made-up files (a path, a name), correct the script and say so; if it fails because the console does not show the field, that is a defect in the batch: report it with the frame fragment.

- [ ] **Step 3: Run it on the code before this batch and after it**

The old code needs a checkout of its own, with the dependencies this one already has. Run them one after the other, never together:

```bash
base=$(git merge-base HEAD origin/main)
git worktree add --detach <folder>/before "$base"
ln -s "$PWD/node_modules" <folder>/before/node_modules
node <folder>/check.mjs <folder>/before <folder>/out-before base
node <folder>/check.mjs "$PWD" <folder>/out-after
diff <folder>/out-before/report.json <folder>/out-after/report.json && echo SAME
```

Both use the browser code of this checkout; the old server is what differs. `report.json` holds only what existed before this batch.

Expected: `SAME`, and the second run prints its last line. Then read `out-after/placed.json`: the probe teammate in the worktree of `api` with `+1` (`web`), the lead inherited in `api`, the subagent in the folder outside git, the workflow agent in `api`, session rows with their repository and `worktree: true` nowhere (every session here is in a plain clone), and the page's `api` and `web` lists. Then open the screenshots and look: `2-team` (the teammate's work and where, in whichever view the team opens on; click the other views' tabs and save one extra screenshot per view that draws them, named `<label>-<view>.png`: the overview, the wall, the trace and the workflow agents), `1-solo` (the subagent's row), `3-workflow` (the WORK and WHERE columns) and `6-sessions-by-repo`. Say what each one showed.

Remove the extra checkout with `rm <folder>/before/node_modules` and then `git worktree remove <folder>/before`. The link goes first, so removing the checkout cannot reach this one's packages.

- [ ] **Step 4: Check the tree**

Run: `git status --porcelain`
Expected: nothing. If a check found a defect, the fix goes in its own commit, by path, with a test that fails without it.
