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
import { observedModeOf, type SessionMode } from '../../../shared/session-mode';
import { agentFilesOf, ranWorkflow } from './agent-files';
import { transcriptMeta } from './transcript-meta';

const execFileAsync = promisify(execFile);

/**
 * How recently a team's files must have moved for it to read as live, in the
 * picker and for the `auto` watch.
 */
export const IDLE_GRACE_MS = 10 * 60 * 1000;

export interface DiscoveredTeam {
  teamName: string;
  leadSessionId: string;
  projectSlug: string;
}

function toDiscovered(config: TeamConfig): DiscoveredTeam {
  const leadCwd = config.members.find((m) => m.agentId === config.leadAgentId)?.cwd ?? '';
  return {
    teamName: config.name,
    leadSessionId: config.leadSessionId,
    projectSlug: leadCwd.replace(/[^a-zA-Z0-9]/g, '-'),
  };
}

export async function discoverTeam(
  teamsRoot: string,
  sessionsRoot: string,
  explicitTeam?: string,
  opts: { session?: string; projectsRoot?: string } = {},
): Promise<DiscoveredTeam | null> {
  if (explicitTeam) {
    // The launcher can name a team before its directory exists at all (it
    // announces before the spawn that creates config.json). Falling through
    // to the scan below would let discovery latch onto a different,
    // already-existing team and never let go — worse than reporting unknown.
    const config = await readJsonSafe<TeamConfig>(path.join(teamsRoot, explicitTeam, 'config.json'));
    return config ? toDiscovered(config) : null;
  }

  const walk = await walkTeams(teamsRoot, sessionsRoot, '', opts.projectsRoot);
  // A named session is shown as itself unless it drives a team — any other
  // team on the machine is somebody else's work.
  const best = opts.session
    ? teamOfSession(walk.teams, walk.drivers, await forkChainOf(opts.projectsRoot, opts.session))
    : autoTeam(walk.teams);
  if (!best) return null;
  const config = await readJsonSafe<TeamConfig>(path.join(teamsRoot, best.name, 'config.json'));
  return config ? toDiscovered(config) : null;
}

/**
 * Session ids whose recorded pid is still running. The file is named for the
 * PID and carries the session id INSIDE it — `sessions/<sessionId>.json` does
 * not exist on a real machine.
 */
export interface SessionFacts {
  live: Set<string>;
  /**
   * sessionId -> mid-turn, read from the sidecar's `status` field. A sidecar
   * with no `status` (older Claude Code) is treated as busy, so those
   * sessions keep today's behaviour: live for as long as the pid answers.
   */
  busy: Set<string>;
  /** sessionId -> the conversation name `/branch` writes, used as the row's goal. */
  names: Map<string, string>;
  /**
   * sessionId -> the cwd it STARTED in, never updated when the session `cd`s.
   * A resolution hint for `sessionProjectDir` and the tree to diffstat — not
   * where the session's files are, which is the slug fixed at transcript
   * creation.
   */
  cwds: Map<string, string>;
  /**
   * Live pids whose sidecar could not be read or parsed. Each is a session that
   * is running under an id nobody knows, so it counts but cannot be listed.
   */
  unreadable: Set<number>;
  /** Why the folder itself could not be read: the sets above then say nothing. */
  folderError?: unknown;
}

const SIDECAR_FILE = /^(\d+)\.json$/;

export async function readSessions(sessionsRoot: string): Promise<SessionFacts> {
  const facts: SessionFacts = {
    live: new Set(), busy: new Set(), names: new Map(), cwds: new Map(), unreadable: new Set(),
  };
  let entries: string[];
  try {
    entries = await fs.readdir(sessionsRoot);
  } catch (err) {
    // No folder yet is a machine with no sessions, not a failure.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') facts.folderError = err;
    return facts;
  }
  const unread: number[] = [];
  const docs: { sessionId: string; pid?: number; name?: string; cwd?: string; status?: string }[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    const doc = await readJsonSafe<{
      sessionId?: string;
      pid?: number;
      name?: string;
      cwd?: string;
      status?: string;
    }>(path.join(sessionsRoot, entry));
    if (doc === null) {
      const pid = SIDECAR_FILE.exec(entry)?.[1];
      if (pid && !(await isGone(path.join(sessionsRoot, entry)))) unread.push(Number(pid));
      continue;
    }
    if (typeof doc.sessionId !== 'string') continue;
    docs.push({ sessionId: doc.sessionId, pid: doc.pid, name: doc.name, cwd: doc.cwd, status: doc.status });
  }

  // A pid that answers is not proof the session behind it is still there:
  // Claude Code recycles a finished background session's process into its spare
  // pool, where it survives for hours. Asked once for every pid, not per row.
  const spares = await recycledSpares(
    [...docs.map((d) => d.pid), ...unread].filter((p): p is number => typeof p === 'number'),
  );
  // A dead one is a corrupt leftover, which must not hold the console up for good.
  for (const pid of unread) if (isPidAlive(pid) && !spares.has(pid)) facts.unreadable.add(pid);

  for (const doc of docs) {
    if (typeof doc.pid === 'number' && isPidAlive(doc.pid) && !spares.has(doc.pid)) {
      facts.live.add(doc.sessionId);
    }
    if (doc.status !== 'idle') facts.busy.add(doc.sessionId);
    if (typeof doc.name === 'string' && doc.name !== '') facts.names.set(doc.sessionId, doc.name);
    if (typeof doc.cwd === 'string' && doc.cwd !== '') facts.cwds.set(doc.sessionId, doc.cwd);
  }
  return facts;
}

/** Deleted between the listing and the read, as a session's sidecar is when it ends. */
async function isGone(file: string): Promise<boolean> {
  try {
    await fs.stat(file);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

/**
 * The branch a team is on. `branch` reaches the header via the statusline hook,
 * which is push-only and only ever describes the CURRENT session — so for every
 * other team in the listing it has to come off disk. Reading .git/HEAD beats
 * spawning git per team: one small file, no subprocess, and a detached HEAD
 * simply yields nothing rather than a bogus name.
 */
async function branchOf(cwd: string | undefined): Promise<string | undefined> {
  if (!cwd) return undefined;
  try {
    const head = await fs.readFile(path.join(cwd, '.git', 'HEAD'), 'utf8');
    const ref = /^ref:\s+refs\/heads\/(.+)$/m.exec(head.trim());
    return ref ? ref[1] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How much work is sitting uncommitted in a team's tree.
 *
 * `branchOf` above deliberately avoids a subprocess; this one cannot. A
 * diffstat means reading the index and diffing blobs, which is git's job and
 * nobody else's — so the listing pays for it once per DIRECTORY rather than
 * once per team, since several sessions open on one repo is ordinary.
 *
 * The timeout is not decoration: this runs on every follower tick, and a git
 * that never returns is a frame whose rows never refresh.
 */
const GIT_TIMEOUT_MS = 2000;

async function diffstatOf(cwd: string | undefined): Promise<TeamSummary['diffstat']> {
  if (!cwd) return undefined;
  try {
    const { stdout } = await execFileAsync('git', ['diff', '--shortstat', 'HEAD'], {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
    });
    return parseShortstat(stdout);
  } catch {
    // Not a repo, no git on PATH, no HEAD to diff against yet, or a tree so
    // large the read timed out. None of those is a number to report.
    return undefined;
  }
}

/** ` 3 files changed, 14 insertions(+), 2 deletions(-)` — either clause can be absent. */
export function parseShortstat(out: string): TeamSummary['diffstat'] {
  const added = Number(/(\d+) insertions?\(\+\)/.exec(out)?.[1] ?? 0);
  const removed = Number(/(\d+) deletions?\(-\)/.exec(out)?.[1] ?? 0);
  return added === 0 && removed === 0 ? undefined : { added, removed };
}

/**
 * config.json is rewritten only when membership changes, so a team that has
 * done nothing all day but exchange mail would read as idle on its mtime alone.
 * The team's own event log is not usable here: it exists only for teams this
 * console has already watched, which is the opposite of the paging-back case.
 */
async function lastActivityOf(teamDir: string, configMtimeMs: number): Promise<number> {
  let latest = configMtimeMs;
  let entries: string[];
  try {
    entries = await fs.readdir(path.join(teamDir, 'inboxes'));
  } catch {
    return latest;
  }
  for (const entry of entries) {
    // `.json.lock` ends in `.lock`, so this also excludes the lockfile siblings.
    if (!entry.endsWith('.json')) continue;
    try {
      const st = await fs.stat(path.join(teamDir, 'inboxes', entry));
      if (st.mtimeMs > latest) latest = st.mtimeMs;
    } catch {
      // Vanished between readdir and stat.
    }
  }
  return latest;
}

/**
 * The newest workflow run in one session, for the picker's row.
 *
 * A run leaves two files, in two DIFFERENT subtrees of the same session:
 *
 *   <session>/subagents/workflows/<runId>/journal.jsonl   while it runs
 *   <session>/workflows/<runId>.json                      once it terminates
 *
 * so the snapshot's existence, not the journal's age, is what ends a run — a
 * run that finished a minute ago has a journal as fresh as a running one's.
 * The age is only here for the run killed mid-flight, whose snapshot never
 * lands and which would otherwise read as running for good.
 *
 * One stat per run directory, and for the winner alone one stat and one small
 * read — the snapshot is the only place the run's name exists.
 */
async function workflowOf(
  sessionDir: string | null,
  now: number,
): Promise<TeamSummary['workflow']> {
  if (!sessionDir) return undefined;
  const runsDir = path.join(sessionDir, 'subagents', 'workflows');
  let entries: string[];
  try {
    entries = await fs.readdir(runsDir);
  } catch {
    return undefined;
  }
  let runId = '';
  let journalMtimeMs = 0;
  for (const entry of entries) {
    try {
      const st = await fs.stat(path.join(runsDir, entry, 'journal.jsonl'));
      if (st.mtimeMs > journalMtimeMs) {
        journalMtimeMs = st.mtimeMs;
        runId = entry;
      }
    } catch {
      // Not a run directory, or its journal is gone — either way, not a run.
    }
  }
  if (!runId) return undefined;

  const snapshot = path.join(sessionDir, 'workflows', `${runId}.json`);
  let ended = false;
  try {
    ended = (await fs.stat(snapshot)).isFile();
  } catch {
    // No snapshot: still running, or killed before it could write one.
  }
  const name = ended ? await workflowNameOf(snapshot) : undefined;
  return {
    runId,
    ...(name ? { name } : {}),
    live: !ended && now - journalMtimeMs < IDLE_GRACE_MS,
  };
}

/**
 * Deliberately not `readJsonSafe`: its retry exists for files rewritten under
 * us, and a snapshot is written once. A torn or nameless one simply has no name
 * to give, which the row already renders as the run id.
 */
async function workflowNameOf(snapshot: string): Promise<string | undefined> {
  try {
    const raw = JSON.parse(await fs.readFile(snapshot, 'utf8')) as { workflowName?: unknown };
    return typeof raw.workflowName === 'string' && raw.workflowName ? raw.workflowName : undefined;
  } catch {
    return undefined;
  }
}

/** The first entry of `dir` the caller recognises, joined — never a built path. */
async function entryIn(dir: string, match: (entry: string) => boolean): Promise<string | null> {
  try {
    const entry = (await fs.readdir(dir)).find(match);
    return entry === undefined ? null : path.join(dir, entry);
  } catch {
    return null;
  }
}

/**
 * One run's script, for `GET /api/workflow/:runId/script`. The frame never
 * carries it — `leanRun` strips it, at 65% of the model's bytes — so this is
 * where a view that wants the source gets it.
 *
 * Two copies exist, and they are not the same file:
 *
 *   <session>/workflows/scripts/<name>-<runId>.js   as executed, from run START
 *   <session>/workflows/<runId>.json  → `script`    inline, once it terminated
 *
 * The first wins, and is why a LIVE run can show its source at all. Neither is
 * `snapshot.scriptPath`, which points at the original in the repo and may have
 * been edited since.
 *
 * `runId` comes from the browser and is about to name a file, so it is gated
 * twice and interpolated into a path neither time: it must name a run already
 * ingested off disk, and it is then matched against real directory entries.
 */
export async function workflowScriptOf(
  sessionDir: string,
  runId: string,
  knownRuns: ReadonlySet<string>,
): Promise<{ source: 'as-executed' | 'snapshot'; path: string; script: string } | null> {
  if (!knownRuns.has(runId)) return null;

  const workflows = path.join(sessionDir, 'workflows');
  const asExecuted = await entryIn(path.join(workflows, 'scripts'), (e) => e.endsWith(`-${runId}.js`));
  if (asExecuted) {
    try {
      return { source: 'as-executed', path: asExecuted, script: await fs.readFile(asExecuted, 'utf8') };
    } catch {
      // Deleted under us; the snapshot below may still hold a copy.
    }
  }

  const snapshot = await entryIn(workflows, (e) => e === `${runId}.json`);
  if (!snapshot) return null;
  const raw = await readJsonSafe<{ script?: unknown }>(snapshot);
  const script = typeof raw?.script === 'string' && raw.script ? raw.script : null;
  return script === null ? null : { source: 'snapshot', path: snapshot, script };
}

/**
 * Which teams a live session is actually driving.
 *
 * `config.leadSessionId` cannot answer this: once a team is re-keyed it holds a
 * fresh id belonging to no session, so joining live sessions on it marked every
 * real team `done` while its lead sat there working. The teammates' sidecars
 * can — they live under the lead session's OWN directory and name their team —
 * and looking only under sessions already known to be live keeps this to a
 * handful of reads rather than a walk of every project.
 */
async function teamsOfLiveSessions(
  projectsRoot: string,
  sessions: SessionFacts,
): Promise<Map<string, string>> {
  const teams = new Map<string, string>();
  for (const sessionId of sessions.live) {
    const sessionDir = await sessionProjectDir(projectsRoot, sessionId, sessions.cwds.get(sessionId));
    if (!sessionDir) continue;
    const dir = path.join(sessionDir, 'subagents');
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.endsWith('.meta.json')) continue;
      const meta = await readJsonSafe<{ teamName?: string; taskKind?: string }>(
        path.join(dir, entry),
      );
      if (meta?.taskKind !== 'in_process_teammate') continue;
      if (typeof meta.teamName === 'string' && meta.teamName !== '') {
        teams.set(meta.teamName, sessionId);
      }
    }
  }
  return teams;
}

/**
 * Where a session's records live — the only thing that makes a config-less
 * session selectable, since it has no config.json to check the way a team does.
 *
 * The slug comes off the session's recorded cwd when there is a record; the
 * scan is the fallback for a session whose `sessions/<id>.json` was never
 * written or has since been reaped, which is exactly the long-lived,
 * team-less session this path exists for.
 *
 * **The transcript counts, not just the directory.** Claude Code writes
 * `<slug>/<sessionId>.jsonl` for every session, but only creates the sibling
 * `<slug>/<sessionId>/` directory once that session spills a tool result or
 * spawns a subagent. A bare solo window has the file and no directory — so
 * requiring the directory 404'd `/api/select-session` for precisely the
 * sessions the route was widened to serve. Returns the DIRECTORY either way,
 * since that is what the caller ingests; it just no longer has to exist yet.
 */
export async function sessionProjectDir(
  projectsRoot: string,
  sessionId: string,
  cwd?: string,
): Promise<string | null> {
  const isDir = async (dir: string): Promise<boolean> => {
    try {
      return (await fs.stat(dir)).isDirectory();
    } catch {
      return false;
    }
  };
  const isFile = async (file: string): Promise<boolean> => {
    try {
      return (await fs.stat(file)).isFile();
    } catch {
      return false;
    }
  };
  const found = async (slug: string): Promise<string | null> => {
    const dir = path.join(projectsRoot, slug, sessionId);
    if (await isDir(dir)) return dir;
    return (await isFile(`${dir}.jsonl`)) ? dir : null;
  };
  if (cwd) {
    const hit = await found(cwd.replace(/[^a-zA-Z0-9]/g, '-'));
    if (hit) return hit;
  }
  let slugs: string[];
  try {
    slugs = await fs.readdir(projectsRoot);
  } catch {
    return null;
  }
  for (const slug of slugs) {
    const hit = await found(slug);
    if (hit) return hit;
  }
  return null;
}

/** The `forkedFrom` header Claude Code writes as a `/branch`'d transcript's first record. */
async function forkParentOf(transcript: string): Promise<string | undefined> {
  let head: string;
  try {
    const fh = await fs.open(transcript, 'r');
    try {
      const buf = Buffer.alloc(65536);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      head = buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      await fh.close();
    }
  } catch {
    return undefined;
  }
  try {
    const first = JSON.parse(head.split('\n', 1)[0]) as { forkedFrom?: { sessionId?: unknown } };
    const parent = first.forkedFrom?.sessionId;
    return typeof parent === 'string' && parent !== '' ? parent : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The session, then each `/branch` ancestor. `/branch` gives the fork a new id
 * but never touches config.json, so a forked lead's team is keyed on an
 * ancestor. Capped at 20 hops, like the launcher's walk.
 */
export async function forkChainOf(projectsRoot: string | undefined, sessionId: string): Promise<string[]> {
  const chain = [sessionId];
  if (!projectsRoot) return chain;
  while (chain.length <= 20) {
    const dir = await sessionProjectDir(projectsRoot, chain[chain.length - 1]);
    const parent = dir ? await forkParentOf(`${dir}.jsonl`) : undefined;
    if (!parent || chain.includes(parent)) break;
    chain.push(parent);
  }
  return chain;
}

/** What a session's own folder says about its mode, and the subagent count its row draws. */
export async function modeOfSession(
  sessionDir: string | null,
  members = 1,
): Promise<{ observedMode: SessionMode; subagents: number }> {
  const { teammates, subagents } = await agentFilesOf(sessionDir);
  const workflow = await ranWorkflow(sessionDir);
  return { observedMode: observedModeOf({ members, teammates, workflow, subagents }), subagents };
}

/**
 * An adopted team as the session driving it makes it. The config names another
 * lead, so the walk read that one's folder; what this session did, and what it
 * planned, is in its own. Nothing of the other lead's is kept: adoption lapses,
 * and the row would lose again what was never this session's.
 */
async function seenFrom(team: TeamSummary, sessionDir: string | null, now: number): Promise<TeamSummary> {
  return {
    ...team,
    ...(await modeOfSession(sessionDir, team.members)),
    plannedMode: sessionDir ? (await transcriptMeta(`${sessionDir}.jsonl`)).mode : undefined,
    workflow: await workflowOf(sessionDir, now),
  };
}

/** A team's row, named by the session actually driving it. */
export function toSessionRow(
  team: TeamSummary,
  driver: string,
  facts: { busy: boolean; folder: string; diffstat?: SessionRow['diffstat'] },
): SessionRow {
  return {
    id: driver || team.leadSessionId,
    harness: 'claude',
    team: team.name,
    title: team.goal ?? team.name,
    members: team.members,
    folder: facts.folder,
    busy: facts.busy,
    current: team.current,
    ...(team.branch ? { branch: team.branch } : {}),
    observedMode: team.observedMode,
    ...(team.plannedMode ? { plannedMode: team.plannedMode } : {}),
    ...(team.workflow ? { workflow: team.workflow } : {}),
    ...(team.subagents ? { subagents: team.subagents } : {}),
    ...(facts.diffstat ? { diffstat: facts.diffstat } : {}),
  };
}

/**
 * The picker's rows: one per session whose process is running, right now.
 * Computed by the follower every tick and carried on the frame, so the cost
 * here is paid continuously — which is why it is O(live sessions) and nothing
 * on disk is enumerated. A past session is reached by resuming it from the
 * terminal, which makes it live and therefore listed.
 */
export async function listLive(
  teamsRoot: string,
  sessionsRoot: string,
  projectsRoot: string,
  current: string,
): Promise<{ rows: SessionRow[]; walk: TeamWalk }> {
  const walk = await walkTeams(teamsRoot, sessionsRoot, current, projectsRoot);
  const { sessions, now, leadSessions, adopted } = walk;
  // One git invocation per DIRECTORY, not per row: two sessions open on the
  // same repo report the same tree.
  const diffstats = new Map<string, SessionRow['diffstat']>();
  const diffstatOfCached = async (folder: string) => {
    if (!diffstats.has(folder)) diffstats.set(folder, await diffstatOf(folder));
    return diffstats.get(folder);
  };
  const rows: SessionRow[] = [];

  for (const team of walk.teams) {
    // Cheap records are for discovery, not for the picker.
    if (!team.leadAlive) continue;
    const driver = leadSessions.get(team.name) ?? team.leadSessionId;
    const folder = team.folder ?? sessions.cwds.get(driver) ?? walk.needsDiffstat.get(team.name) ?? '';
    const seen = adopted.has(driver)
      ? await seenFrom(team, await sessionProjectDir(projectsRoot, driver, sessions.cwds.get(driver)), now)
      : team;
    rows.push(
      toSessionRow(seen, driver, {
        busy: sessions.busy.has(driver),
        folder,
        diffstat: folder ? await diffstatOfCached(folder) : undefined,
      }),
    );
  }

  // A session represented by a team row must not also appear as a bare one.
  const covered = new Set([
    ...walk.teams.map((t) => t.leadSessionId),
    ...walk.teams.flatMap((t) => leadSessions.get(t.name) ?? []),
    ...adopted,
  ]);
  for (const sessionId of sessions.live) {
    if (covered.has(sessionId)) continue;
    const cwd = sessions.cwds.get(sessionId);
    const dir = await sessionProjectDir(projectsRoot, sessionId, cwd);
    if (!dir) continue;
    const transcript = await transcriptMeta(`${dir}.jsonl`);
    // `claude -p` and SDK runs (the console's own briefs, headless reviewers)
    // are not sessions anyone switches to; /resume leaves them out too.
    if (transcript.entrypoint === 'sdk-cli') continue;
    // Where the session last worked — never only the sidecar's started-in
    // cwd, which filed moved sessions under the wrong folder for good.
    const folder = transcript.lastCwd ?? cwd;
    if (!folder) continue;
    const workflow = await workflowOf(dir, now);
    const { observedMode, subagents } = await modeOfSession(dir);
    const diffstat = await diffstatOfCached(folder);
    const branch = transcript.branch ?? (await branchOf(folder));
    rows.push({
      id: sessionId,
      harness: 'claude',
      title: sessions.names.get(sessionId) ?? transcript.title ?? `session-${sessionId.slice(0, 8)}`,
      members: 1,
      folder,
      busy: sessions.busy.has(sessionId),
      current: sessionId === current,
      ...(branch ? { branch } : {}),
      observedMode,
      ...(transcript.mode ? { plannedMode: transcript.mode } : {}),
      ...(workflow ? { workflow } : {}),
      ...(subagents > 0 ? { subagents } : {}),
      ...(diffstat ? { diffstat } : {}),
    });
  }
  return { rows, walk };
}

const TRANSCRIPT_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

/**
 * Every session on the machine whose process is gone, newest first, for
 * `/sessions`. Asked for by a page, never by the follower: it stats every
 * transcript there is. Their facts are remembered by `transcriptMeta`, so only
 * the first call reads them.
 */
export async function listPast(projectsRoot: string, sessionsRoot: string): Promise<PastSession[]> {
  const { live, folderError } = await readSessions(sessionsRoot);
  // Which sessions are live is unknown, and every one of them would list as ended.
  if (folderError !== undefined) throw folderError;
  const entriesOf = async (dir: string): Promise<string[]> => {
    try {
      return await fs.readdir(dir);
    } catch {
      return [];
    }
  };
  const rows: PastSession[] = [];
  for (const slug of await entriesOf(projectsRoot)) {
    for (const entry of await entriesOf(path.join(projectsRoot, slug))) {
      const id = TRANSCRIPT_FILE.exec(entry)?.[1];
      if (!id || live.has(id)) continue;
      const file = path.join(projectsRoot, slug, entry);
      try {
        const st = await fs.stat(file);
        if (!st.isFile()) continue;
        const meta = await transcriptMeta(file);
        const folder = meta.lastCwd ?? meta.cwd;
        // `claude -p` and SDK runs are left out by /resume too, and a window
        // opened and closed without a word has nothing to go back to.
        if (meta.entrypoint === 'sdk-cli' || !meta.spoke || !folder) continue;
        const { observedMode, subagents } = await modeOfSession(path.join(projectsRoot, slug, id));
        rows.push({
          id,
          harness: 'claude',
          title: meta.title ?? meta.prompt ?? meta.command ?? `session-${id.slice(0, 8)}`,
          folder,
          resumeFrom: meta.cwd ?? folder,
          endedAt: st.mtimeMs,
          ...(meta.branch ? { branch: meta.branch } : {}),
          observedMode,
          ...(meta.mode ? { plannedMode: meta.mode } : {}),
          ...(subagents > 0 ? { subagents } : {}),
        });
      } catch (err) {
        // Deleted or locked under us: one row less, never an empty page.
        logError(`list ${id}`, err);
      }
    }
  }
  return rows.sort((a, b) => b.endedAt - a.endedAt);
}

/** One read of `teams/` and the sidecars, shared by the listing and the follower's targeting. */
export interface TeamWalk {
  sessions: SessionFacts;
  now: number;
  teams: TeamSummary[];
  leadSessions: Map<string, string>;
  /** `leadSessions` before adoptByCwd: only a sidecar or config.leadSessionId. */
  drivers: Map<string, string>;
  needsDiffstat: Map<string, string>;
  adopted: Set<string>;
}

/**
 * Every team on the machine, dead ones included — paging back through a team
 * that has ended is the point of the selector, and `departed` already renders
 * one. Metadata only: folding each team's log to report cost or tokens measured
 * 48x this whole listing PER TEAM, on the same thread as the SSE flush.
 *
 * A team is omitted only when it could not be selected: no config.json, one
 * that survives readJsonSafe's retry still unparseable, or one whose name and
 * members are not the right shape. The listing is the definition of selectable,
 * so an entry that renders but cannot be picked would be a trap.
 */
export async function walkTeams(
  teamsRoot: string,
  sessionsRoot: string,
  current: string,
  projectsRoot?: string,
): Promise<TeamWalk> {
  let entries: string[] = [];
  try {
    entries = await fs.readdir(teamsRoot);
  } catch {
    // No teams directory at all is the config-less machine, not an empty
    // picker: the session rows below are the only thing it has to offer.
  }

  const sessions = await readSessions(sessionsRoot);
  // team -> the REAL session driving it, which is also the only place its name
  // ("team8-ai", whatever `/rename` last wrote) can be read from.
  const liveTeams = projectsRoot
    ? await teamsOfLiveSessions(projectsRoot, sessions)
    : new Map<string, string>();
  // The folders live sessions started in: the one piece of folder evidence
  // adoptByCwd accepts, and the only reason to read further into a team whose
  // config names a dead lead.
  const liveCwds = new Set(
    [...sessions.live].map((id) => sessions.cwds.get(id)).filter((c): c is string => Boolean(c)),
  );
  const now = Date.now();
  const teams: TeamSummary[] = [];
  // Team directory -> the cwd its lead sits in, kept for the cwd pass below.
  const leadCwds = new Map<string, string>();
  // Team directory -> the session actually driving it (leadSession below),
  // for the folder scope: config.leadSessionId is stale once a team is
  // re-keyed and would attribute the team to the folder it merely started in.
  const leadSessions = new Map<string, string>();
  // Team directory -> the tree to diffstat, read only once the listing's scope
  // has dropped the teams that belong to other folders.
  const needsDiffstat = new Map<string, string>();
  for (const name of entries) {
    const teamDir = path.join(teamsRoot, name);
    let configMtimeMs: number;
    try {
      const st = await fs.stat(path.join(teamDir, 'config.json'));
      if (!st.isFile()) continue;
      configMtimeMs = st.mtimeMs;
    } catch {
      continue;
    }
    const config = await readJsonSafe<TeamConfig>(path.join(teamDir, 'config.json'));
    if (!config || typeof config.name !== 'string' || !Array.isArray(config.members)) continue;

    // A team whose lead session id is missing is still selectable: its log
    // history is exactly what paging back means.
    const leadSessionId = typeof config.leadSessionId === 'string' ? config.leadSessionId : '';
    // Either answer proves the lead is there: the sidecars say a live session
    // is driving this team, or config.json's leadSessionId is a real session
    // that is still running (a team that has never been re-keyed).
    const leadSession = liveTeams.get(name) ?? leadSessionId;
    const leadAlive = liveTeams.has(name) || (leadSessionId !== '' && sessions.live.has(leadSessionId));
    const lead = config.members.find((m) => m.agentId === config.leadAgentId) ?? config.members[0];
    const leadCwd = lead?.cwd ?? '';
    // Decided on config.json alone. A team with no live lead and no live
    // session in its folder is recorded from its config and nothing else —
    // enough for `teamOfSession` to still match a `/branch` ancestor's team,
    // and for `autoTeam` and the picker to skip it — before its inboxes, its
    // lead's transcript or its tree are read. That was most of the walk's
    // time on a machine with a hundred finished teams.
    if (!leadAlive && !liveCwds.has(leadCwd)) {
      leadSessions.set(name, leadSession);
      teams.push({
        name,
        members: config.members.length,
        createdAt: typeof config.createdAt === 'number' ? config.createdAt : 0,
        leadSessionId,
        leadAlive: false,
        lastActivityAt: configMtimeMs,
        // For boot discovery only, never a row: recency off the stat already
        // taken lets `autoTeam` pick a just-written team before its lead's
        // sidecar exists. `listLive` filters on `leadAlive`, which stays false.
        live: now - configMtimeMs < IDLE_GRACE_MS,
        current: false,
        state: 'done',
        observedMode: observedModeOf({ members: config.members.length, teammates: 0, workflow: false, subagents: 0 }),
      });
      continue;
    }

    const lastActivityAt = await lastActivityOf(teamDir, configMtimeMs);
    leadCwds.set(name, leadCwd);
    leadSessions.set(name, leadSession);
    // Where the lead's files actually are: the sidecar cwd is the started-in
    // directory and a re-keyed team's members[] can name another one, so both
    // are only hints. `leadSession` must be non-empty — `sessionProjectDir`
    // with `''` resolves to the slug dir itself.
    const leadDir =
      projectsRoot && leadSession
        ? await sessionProjectDir(projectsRoot, leadSession, sessions.cwds.get(leadSession) ?? lead?.cwd)
        : null;
    const workflow = await workflowOf(leadDir, now);
    const { observedMode, subagents } = await modeOfSession(leadDir, config.members.length);
    // A folder candidate adoption passes over below keeps `done`; adoptByCwd
    // rewrites the one it takes.
    const state: TeamSummary['state'] = !leadAlive ? 'done' : sessions.busy.has(leadSession) ? 'live' : 'idle';
    needsDiffstat.set(name, leadCwd);
    const leadTranscript = leadDir ? await transcriptMeta(`${leadDir}.jsonl`) : {};
    teams.push({
      // The DIRECTORY name, not config.name: the ingest gates its own team's
      // config.json on the directory, so a mismatch would make the team
      // unselectable in practice.
      name,
      members: config.members.length,
      createdAt: typeof config.createdAt === 'number' ? config.createdAt : 0,
      leadSessionId,
      leadAlive,
      lastActivityAt,
      live: leadAlive || now - lastActivityAt < IDLE_GRACE_MS,
      current: false,
      branch: leadTranscript.branch ?? (await branchOf(lead?.cwd)),
      // Named after the session actually driving the team. Keyed on
      // config.leadSessionId this was blank for every re-keyed team — the live
      // one showed no name while a four-hour-dead one showed its own.
      goal: sessions.names.get(leadSession) ?? leadTranscript.title,
      state,
      // Where the lead last worked — never members[].cwd, which a re-keyed
      // team leaves naming the folder its stale lead joined from.
      ...(leadTranscript.lastCwd ? { folder: leadTranscript.lastCwd } : {}),
      observedMode,
      ...(leadTranscript.mode ? { plannedMode: leadTranscript.mode } : {}),
      ...(workflow ? { workflow } : {}),
      ...(subagents > 0 ? { subagents } : {}),
    });
  }

  // Runs first: a session it hands a team to is represented by that team's row
  // and must not also appear in a listing as a bare session.
  const drivers = new Map(leadSessions);
  const adopted = adoptByCwd(teams, leadCwds, leadSessions, sessions, now);
  // After adoption, against every identity the session on screen can carry:
  // `/s/<uuid>` hands over a session id, and the only row for a session that
  // drives a team is the team's, named by its directory. The `''` guard is
  // load-bearing — at boot with neither `--team` nor `--session` it would
  // otherwise match every team whose leadSessionId was coerced to `''` above.
  for (const t of teams) {
    t.current =
      current !== '' &&
      (t.name === current || t.leadSessionId === current || drivers.get(t.name) === current);
  }
  return { sessions, now, teams, leadSessions, drivers, needsDiffstat, adopted };
}

/**
 * Links a team to the live session driving it by the directory they share.
 *
 * The sidecar route can only answer once a TEAMMATE has spawned, because a
 * sidecar is a teammate's own file. A session that has just started — the lead
 * alone, no teammates yet — therefore had no name and no proof of life: the
 * picker offered `session-e9044edd · 1 agent · idle` for a session that was
 * running at that moment, and the row said nothing a person could recognise.
 *
 * Evidence, not derivation: members[] records each member's cwd, and the
 * session records its own. Two guards keep it honest — a cwd running more than
 * one live session is ambiguous and is skipped rather than guessed at, and only
 * the most recently active team in a directory is claimed, so yesterday's
 * leftover team in the same repo is not resurrected as live.
 */
function adoptByCwd(
  teams: TeamSummary[],
  leadCwds: Map<string, string>,
  leadSessions: Map<string, string>,
  sessions: SessionFacts,
  now: number,
): Set<string> {
  const adopted = new Set<string>();
  const byCwd = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const sessionId of sessions.live) {
    const cwd = sessions.cwds.get(sessionId);
    if (!cwd) continue;
    if (byCwd.has(cwd)) ambiguous.add(cwd);
    else byCwd.set(cwd, sessionId);
  }
  for (const cwd of ambiguous) byCwd.delete(cwd);
  if (byCwd.size === 0) return adopted;

  const claimed = new Set(teams.filter((t) => t.leadAlive).map((t) => t.name));
  // A session already driving a team is represented by that team's row. A
  // resume leaves a fresh lead-only directory in its folder, and adopting it
  // too listed the same session twice.
  const driving = new Set([...claimed].map((name) => leadSessions.get(name)));
  for (const [cwd, sessionId] of byCwd) {
    if (driving.has(sessionId)) continue;
    const best = teams
      .filter(
        (t) =>
          !claimed.has(t.name) &&
          leadCwds.get(t.name) === cwd &&
          // Bounded, and this bound is the whole point. Sharing a working
          // directory is weak evidence — two sessions open on the same repo is
          // ordinary — so without it a live session with no team of its own
          // adopts the most recent LEFTOVER team in that directory and reports
          // it as live. Observed: a session adopting a team last touched 26
          // hours earlier, which then showed as `1 agent live` in the picker.
          // A session genuinely driving a re-keyed team is writing to it, so
          // requiring recent movement keeps the `/branch` case and drops the
          // corpses.
          now - t.lastActivityAt < IDLE_GRACE_MS,
      )
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0];
    if (!best) continue;
    claimed.add(best.name);
    adopted.add(sessionId);
    leadSessions.set(best.name, sessionId);
    best.leadAlive = true;
    best.live = true;
    best.state = 'live';
    // The running session's own name wins over a title read from the stale
    // lead's transcript.
    best.goal = sessions.names.get(sessionId) ?? best.goal;
  }
  return adopted;
}
