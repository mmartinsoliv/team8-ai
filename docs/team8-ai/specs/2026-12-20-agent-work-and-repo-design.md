# What each agent works on, and where — design

Issues: #9 (current work), #10 (repository and branch), #11 (filter by repository). Parent: PRD #2. Builds on the harness contract and `open()` delivered by #3, #4, #7 and #8.

## Goal

Every teammate, subagent and workflow agent shows **what it is working on** and **in which repository and branch**, in one consistent way in the overview, wall, trace and workflow agents views. Sessions show their repository in the header, picker and sessions page, and the sessions page can be narrowed to one repository. Claude Code is the only adapter shipped; the facts it reports are harness-neutral so Codex and Cursor arrive on a finished screen.

## Decisions

1. **The adapter reports facts; the server resolves them.** The adapter says what it saw (folders and edited files per agent). A neutral `repos` module turns a folder into a repository. A pure shared function decides each field's source.
2. **No `git` process is ever started.** Repository lookups are file reads, cached by folder.
3. **Both fields are pure folds** over the same events as everything else in the project fold, so a replay gives the same answer and a finished agent keeps its last value.

## Facts from the adapter

The adapter already stores each agent's normalised transcript records. Two facts are read off them by one pure function, `touchOf(record)`, in the same place as `currentToolOf`:

- `cwd`: the folder the record says the agent was in (Claude: the `cwd` on the record).
- `edited`: the folder of a file the record's tool call changed. What counts as an edit is a tool_use named `Edit`, `Write`, `MultiEdit` or `NotebookEdit`; reading never counts. A harness whose edits are named differently maps them into this record shape inside its own adapter, as it does for every other tool.

No new store event is added. The facts are folded where the record is already folded:

- a teammate or the lead: in the project fold, per agent;
- a subagent: in its fold (`SubagentFold`), published in its digest;
- a workflow agent: in the per-agent usage fold, published with its usage.

The fold keeps the latest `cwd` and the distinct edited folders, latest last, capped at 20. The contract suite gains cases for `touchOf`: an edit gives `edited`, a read gives nothing, a record without a `cwd` gives no `cwd`, an unknown tool gives nothing.

## Repositories: `repos`

`repos.of(folder)` returns `Repo | undefined`:

```ts
interface Repo {
  key: string;        // the main repository's git directory; the same for every worktree of it
  name: string;       // from the remote, else the folder name
  root: string;       // the working tree this folder belongs to
  branch?: string;    // absent on a detached HEAD
  worktree: boolean;  // true when `root` is a linked worktree
}
```

- Reads `.git/HEAD`, `.git/config` (the `origin` remote, else the first remote) and, in a linked worktree, the `.git` file and its `commondir`. Outside git, `of` answers `undefined` and the folder is shown.
- Credentials in a remote URL (`https://user:token@host/…`, `ssh://user@host/…`) are removed in this module, before the value is cached. Nothing downstream can see them.
- Cached by folder. Root, name and remote are kept for the life of the process; the branch is re-read when its cached value is older than five seconds.
- The project fold is synchronous, so it reads `repos.peek(folder)`. A miss starts one resolution for that folder and the server republishes the frame when it lands. Many tool calls in one folder start one resolution.

## Where an agent works

`whereOf(facts, sessionFolder, repoOf)` is a pure function over an agent's folded facts:

1. the repository of the last `edited` folder (walked up to the nearest repository);
2. else the repository of its last `cwd`;
3. else the session's folder, marked **inherited**.

It returns `{ repo?: Repo, folder: string, source: 'edited' | 'reported' | 'inherited', also: Repo[] }`. `also` lists every other repository the agent has edited, latest first, and the UI draws `+N` when it is not empty, with the full list on demand. The full `folder` path is available on demand. An agent keeps the value of its last event after it finishes.

Sessions use the same `Repo`: `SessionRow` and `PastSession` gain `repo?: { key, name, worktree }`, computed from `folder` by the registry's caller, so the picker, the header, the sessions page and the filter read one field.

## What an agent works on: `workOf`

A pure shared function, `workOf(agent, tasks, dispatched, prompt, tool)` returning `{ text, source, tool? }` or `undefined`, from the first source present:

1. the in-progress task the agent owns (its `activeForm` or `subject`);
2. the description it was dispatched with; for a workflow agent its label and phase;
3. its latest prompt, shortened.

The running tool is `tool`, drawn beside the text and never in place of it. A live workflow agent whose label is not on disk yet reads **not reported yet**. When an agent has none of the three, the field is absent. A finished agent keeps the last value it had: the project fold remembers the last non-empty `workOf` per agent and uses it once the live sources are gone.

Claiming, closing or being handed a task changes the next frame; nothing reloads.

## Screens

- `AgentWork` and `AgentWhere` are the only two components that draw these fields. The overview, wall, trace and workflow agents views use them, and a test per view checks it draws them.
- `AgentWhere` shows repository and branch, a worktree mark, `inherited` when it is, `+N` for more repositories, and the path on demand.
- The header, the picker and the sessions page show the session's repository the same way.
- The sessions page gets a repository filter next to the existing search and folder filter. It narrows live and ended sessions by `repo.key`, so worktrees of one repository appear together. It combines with both existing filters, can be cleared, finds sessions outside git by their folder, and an empty result says so and offers to clear it.

## Errors

- A folder that no longer exists, an unreadable `.git` or a malformed config resolves to "not a repository": the folder is shown and nothing throws.
- A remote that cannot be parsed falls back to the folder name.
- Two records for the same folder never double-count: `edited` holds distinct folders.

## Testing

- `repos`: plain clone, linked worktree, no remote, no git, a remote URL holding credentials (the credential never appears in the result, the cache or a log line), a detached HEAD, a missing folder. They run over real temporary directories built in the test, with no mock of git.
- `whereOf`: each source in order, two repositories, inherited folder, a finished agent.
- `workOf`: each source in order, an agent with none, a live workflow agent without a label, a finished agent keeping its last work.
- Facts: the `touchOf` cases above, and the folds that keep them for a teammate, a subagent and a workflow agent.
- Views: each component once, plus one check per view that it draws them; the sessions filter with search and folder, worktrees together, a session outside git, an empty result.
- A real-browser check against a throwaway Claude home with a clone, a linked worktree and a folder outside git, before and after.

## Out of scope

Hooks and approvals (#5); drawing views from capabilities (#6); the Codex and Cursor adapters; Cursor hook investigation (#12); repository grouping beyond the filter (no new page).
