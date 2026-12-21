import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, type Store, type EventKind, type StoredEvent } from './store';
import { project, transcriptHistory, transcriptLineText } from './project';
import { createHookHandlers } from './ingest/hooks';
import { createPermits } from './control/permits';
import { createOutbox } from './control/outbox';
import { createBriefs } from './brief';
import { createStream, type StreamHub } from './stream';
import { foldWorkflows, modeOf } from './workflow';
import { createBootingServer, createHttpHandler, listen, type SelectTeamOutcome } from './http';
import { createPlanReader } from './plan';
import { installedVersion, readBuildInfo, withInstalled } from './build-info';
import { recordPathFor, writeConsoleRecord } from './console-record';
import { checkClaudeVersion, readClaudeVersion, runSetup } from './setup';
import { runCursorSetup } from './setup-cursor';
import { runConsole } from './console-cmd';
import { PLUGIN_DIR, RESTART_SCRIPT } from './lifecycle';
import { logError, logInfo } from './log';
import { runMeasure } from './measure/cli';
import { createClaudeHarness } from './harness/claude';
import { createCursorHarness } from './harness/cursor';
import type { Feed, Harness, Look, ResumeMarker, SessionTarget, TargetFacts } from './harness/contract';
import { createRepos } from './repos';
import { createRegistry, markCurrent, type Looks } from './harness/registry';
import { parseSessionKey } from '../shared/harness';
import { higherMode, observedModeOf, type SessionMode } from '../shared/session-mode';
import type { DecidedMode, SessionRow, TeamState, Watching, WorkflowRun } from '../shared/domain';

export const DEFAULT_PORT = 4823;
/**
 * How often the console checks whether a real team has appeared beside the one
 * it is showing. Short: this is the gap between spawning a teammate and seeing
 * it, and it costs one readdir over ~/.claude/teams.
 */
export const FOLLOW_INTERVAL_MS = 3000;

/**
 * The folder of the session the frame is about: the row of the session shown,
 * else the row flagged current (a team's row is named by the session driving
 * it, which can differ from its configured lead). Never a teammate's row.
 */
export function folderOfShown(rows: SessionRow[], shown: string, session: string, team: string): string | undefined {
  return (rows.find((r) => r.id === shown) ?? markCurrent(rows, session, team).find((r) => r.current))?.folder;
}
/** How long a read-only secondary stream outlives its last tab, so a reload does not rebuild its feed. */
export const SECONDARY_IDLE_MS = 30_000;
/**
 * Follower ticks with no Claude session running before the console stops
 * itself — the backstop for a session killed without its SessionEnd hook; a
 * clean exit stops the console at once (see onSessionEnd). Ten, not one: a
 * `claude` restart is a gap between sidecars, and the wiring tests boot on an
 * empty sessions/ dir and run for up to twenty seconds.
 */
export const IDLE_EXIT_TICKS = 10;

export interface Cli {
  command: 'run' | 'setup' | 'uninstall' | 'measure' | 'console';
  /** setup and uninstall: which harness's hooks. */
  harness: 'claude' | 'cursor';
  /** A flag value that cannot be acted on; main prints it and does nothing else. */
  invalid?: string;
  port: number;
  readOnly: boolean;
  confirm: boolean;
  claudeHome: string;
  /** Where Cursor keeps its sessions; its adapter is registered only when this exists. */
  cursorHome: string;
  settingsPath: string;
  dbPath: string;
  team?: string;
  /**
   * The session whose workflow runs to read. A session that never formed a team
   * has no config.json to discover, so this is the only way to scope its runs —
   * without it the feed fails closed and workflow mode is unreachable.
   */
  session?: string;
  /**
   * The working copy this console belongs to, the fallback for finding the lead
   * session's files. Defaults to where the process was started, which
   * IS the session's cwd: the plugin launches the server from inside the
   * session that asked for it.
   */
  cwd: string;
  /** measure: print JSON instead of markdown. */
  json: boolean;
  /** measure: only count from this ISO time on. */
  since?: string;
}

export function parseArgs(argv: string[]): Cli {
  let command: Cli['command'] = 'run';
  let harness: Cli['harness'] = 'claude';
  let port = DEFAULT_PORT;
  let readOnly = false;
  let confirm = false;
  // bin/console-launch.sh already resolves the team config through
  // CLAUDE_CONFIG_DIR, so the server it starts has to agree — otherwise the
  // launcher announces a team the server is not watching.
  let claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  let cursorHome = path.join(os.homedir(), '.cursor');
  // The launcher already knows which team it announced; --team lets it tell
  // the server directly instead of trusting discovery to land on the same one.
  let team: string | undefined;
  let session: string | undefined;
  // Where the process was started, which is the session's own working copy —
  // the plugin launches the server from inside the session that asked for it.
  let cwd = process.cwd();
  let json = false;
  let since: string | undefined;
  let invalid: string | undefined;
  const harnessOf = (value: string | undefined): Cli['harness'] => {
    if (value === 'claude' || value === 'cursor') return value;
    invalid = `unknown --harness ${JSON.stringify(value ?? '')}: use claude or cursor`;
    return harness;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === 'setup' || arg === 'uninstall' || arg === 'measure' || arg === 'console') command = arg;
    else if (arg === '--harness') harness = harnessOf(argv[++i]);
    else if (arg.startsWith('--harness=')) harness = harnessOf(arg.slice('--harness='.length));
    else if (arg === '--read-only') readOnly = true;
    else if (arg === '--yes') confirm = true;
    else if (arg === '--cwd') cwd = argv[++i];
    else if (arg.startsWith('--cwd=')) cwd = arg.slice('--cwd='.length);
    else if (arg === '--port') port = Number(argv[++i]);
    else if (arg.startsWith('--port=')) port = Number(arg.slice('--port='.length));
    else if (arg === '--claude-home') claudeHome = argv[++i];
    else if (arg.startsWith('--claude-home=')) claudeHome = arg.slice('--claude-home='.length);
    else if (arg === '--cursor-home') cursorHome = argv[++i];
    else if (arg.startsWith('--cursor-home=')) cursorHome = arg.slice('--cursor-home='.length);
    else if (arg === '--team') team = argv[++i];
    else if (arg.startsWith('--team=')) team = arg.slice('--team='.length);
    else if (arg === '--session') session = argv[++i];
    else if (arg.startsWith('--session=')) session = arg.slice('--session='.length);
    else if (arg === '--json') json = true;
    else if (arg === '--since') since = argv[++i];
    else if (arg.startsWith('--since=')) since = arg.slice('--since='.length);
    else if (command === 'measure' && !arg.startsWith('-')) session = arg; // measure <session-id>; the last one wins
  }

  return {
    command,
    harness,
    port,
    readOnly,
    confirm,
    claudeHome,
    cursorHome,
    settingsPath: path.join(claudeHome, 'settings.json'),
    dbPath: path.join(claudeHome, 'team8-ai', 'events.db'),
    team,
    session,
    cwd,
    json,
    since,
    ...(invalid ? { invalid } : {}),
  };
}

/**
 * A store wrapper that only writes while its generation is the current one.
 *
 * A feed's `close()` need not stop work already in flight. Claude Code's file
 * reader is the case in point: `close()` stops the timers and the watchers,
 * but `sweep()` tests its `closed` flag between files, so the file it is
 * awaiting completes, and a debounced watcher callback that has already fired
 * never tests it at all. A retired feed therefore keeps writing — measured,
 * one roster row landing in the NEXT team's log — and its `onTarget` could
 * yank the console back to the team the operator just left, with nothing on
 * screen to explain it; `openTarget` checks the generation there too. Its
 * resume marker covers only what was in the log when `close()` returned, so a
 * read let through here would land twice on a return. Since the generation is
 * bumped BEFORE close(), everything already scheduled is inert from that instant.
 */
export function fencedSink(live: Store, generation: number, current: () => number): Store {
  const mine = () => generation === current();
  return {
    // No caller reads this event back; the return only satisfies the contract.
    append: (kind: EventKind, payload: unknown, agent?: string): StoredEvent =>
      mine() ? live.append(kind, payload, agent) : { seq: 0, ts: Date.now(), kind, agent, payload },
    replay: () => live.replay(),
    setTeam: (name: string) => {
      if (mine()) live.setTeam(name);
    },
    close: () => {},
  };
}

interface ModeFacts { observedMode?: SessionMode; plannedMode?: DecidedMode }

/**
 * The mode and plan of the session a frame is about, with the same two written
 * on its own row, so the header and the picker cannot differ. Its events arrive
 * before the next listing reads its files, and after a restart the files know
 * more than the log, so the highest mode any of them shows is the answer, and
 * none while nothing has been read yet.
 * `facts` are read off `session` itself, which has no row once it has ended. A
 * fork of a live lead has a row flagged beside that lead's; only `session`'s is
 * this frame's. A re-keyed team's lead id has no row, so the row of `team`, the
 * team on the frame, stands in.
 */
function modesOnFrame(
  state: TeamState,
  runs: readonly WorkflowRun[],
  rows: SessionRow[] | undefined,
  session: string | undefined,
  team: string | undefined,
  facts: ModeFacts,
): Pick<TeamState, 'observedMode' | 'plannedMode' | 'sessions'> {
  const row = rows?.find((r) => r.current && r.id === session) ?? (team ? rows?.find((r) => r.current && r.team === team) : undefined);
  const plannedMode = row?.plannedMode ?? facts.plannedMode;
  const known = row || facts.observedMode || state.agents.length > 0 || runs.length > 0;
  if (!known) return { plannedMode, ...(rows ? { sessions: rows } : {}) };
  const shown = observedModeOf({
    members: state.agents.length,
    teammates: 0,
    workflow: runs.length > 0,
    subagents: Object.values(state.subagents ?? {}).filter((list) => list.length > 0).length,
  });
  const observedMode = higherMode(higherMode(shown, row?.observedMode), facts.observedMode);
  return {
    observedMode,
    plannedMode,
    ...(rows ? { sessions: rows.map((r) => (r === row ? { ...r, observedMode, plannedMode } : r)) } : {}),
  };
}

/**
 * The adapters of the harnesses installed here, Claude Code first. With
 * neither, Claude Code alone, as before Cursor. Claude Code counts as installed
 * by what only it writes: the console itself creates `<claudeHome>/team8-ai`
 * (its store, console-restart.sh's lock), so the folder alone proves nothing.
 */
export function harnessesFor(cli: Cli, exists: (dir: string) => boolean): Harness[] {
  const found: Harness[] = [];
  const claudeHere = exists(path.join(cli.claudeHome, 'projects')) || exists(path.join(cli.claudeHome, 'settings.json'));
  if (claudeHere) found.push(createClaudeHarness({ home: cli.claudeHome, cwd: cli.cwd }));
  if (exists(cli.cursorHome)) found.push(createCursorHarness({ home: cli.cursorHome }));
  return found.length > 0 ? found : [createClaudeHarness({ home: cli.claudeHome, cwd: cli.cwd })];
}

/** What `team8-ai console` starts the server with: its port and the homes it was given. */
export function consoleStartArgs(cli: Cli, server: string): string[] {
  return [server, '--port', String(cli.port), '--claude-home', cli.claudeHome, '--cursor-home', cli.cursorHome];
}

/** `extra` adapters come after the installed ones. Only tests pass any. */
export async function main(argv: string[], extra: readonly Harness[] = []): Promise<number> {
  const cli = parseArgs(argv);
  if (cli.invalid) {
    console.error(cli.invalid);
    return 1;
  }

  if (cli.command === 'measure') {
    if (!cli.session) {
      console.error('usage: measure <session-id> [--since <ISO time>] [--json]');
      return 1;
    }
    return runMeasure({ claudeHome: cli.claudeHome, sessionId: cli.session, json: cli.json, since: cli.since }, (text) => console.log(text));
  }

  if ((cli.command === 'setup' || cli.command === 'uninstall') && cli.harness === 'cursor') {
    console.log(
      await runCursorSetup({
        hooksPath: path.join(cli.cursorHome, 'hooks.json'),
        port: cli.port,
        confirm: cli.confirm,
        uninstall: cli.command === 'uninstall',
        restartScript: RESTART_SCRIPT,
        hasCli: () => new Promise((resolve) => execFile('cursor-agent', ['--version'], (err) => resolve(!err))),
      }),
    );
    return 0;
  }

  if (cli.command === 'console') {
    const server = path.join(PLUGIN_DIR, 'dist', 'server', 'index.js');
    // The same log the plugin's launcher appends the server's output to.
    const logPath = path.join(cli.claudeHome, 'team8-ai.log');
    return runConsole({
      port: cli.port,
      logPath,
      isUp: async () => {
        try {
          const res = await fetch(`http://127.0.0.1:${cli.port}/health`, { signal: AbortSignal.timeout(1000) });
          return res.ok && ((await res.json()) as { ok?: unknown }).ok === true;
        } catch {
          return false;
        }
      },
      start: () => {
        mkdirSync(path.dirname(logPath), { recursive: true });
        const out = openSync(logPath, 'a');
        spawn(process.execPath, consoleStartArgs(cli, server), { detached: true, stdio: ['ignore', out, out] }).unref();
      },
      open: (url) => spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref(),
    });
  }

  if (cli.command === 'setup' || cli.command === 'uninstall') {
    const guard = checkClaudeVersion(await readClaudeVersion());
    if (!guard.ok) console.warn(`warning: ${guard.message}`);
    console.log(
      await runSetup({
        settingsPath: cli.settingsPath,
        port: cli.port,
        confirm: cli.confirm,
        uninstall: cli.command === 'uninstall',
      }),
    );
    return 0;
  }

  // A detached server whose output goes to a log nobody reads must not die
  // silently: log and keep serving rather than taking Node's default exit.
  process.on('unhandledRejection', (err) => logError('unhandled rejection', err));
  process.on('uncaughtException', (err) => logError('uncaught exception', err));

  const installed = harnessesFor(cli, existsSync);
  // A machine with only Cursor has no Claude Code version to warn about.
  if (installed.some((h) => h.info.id === 'claude')) {
    const guard = checkClaudeVersion(await readClaudeVersion());
    console.log(guard.ok ? guard.message : `warning: ${guard.message}`);
  }

  // Claimed before the store and the boot load, which take seconds on a busy
  // ~/.claude. A closed port for that long sends every hook's POST on to
  // console-restart.sh, and each restart it spawned raced this one for the port,
  // writing into the team log before it lost.
  const server = createBootingServer();
  let port: number;
  try {
    port = await listen(server, cli.port);
  } catch (err) {
    logError(`port ${cli.port} unavailable, exiting`, err);
    process.exit(1);
  }

  // What opens when nothing is on screen yet: a Claude Code team when Claude
  // Code is here, else the one harness that is.
  const fallback = installed.find((h) => h.info.id === 'claude') ?? installed[0];
  const repos = createRepos();
  const registry = createRegistry([...installed, ...extra], repos);

  // A team can be named before its config.json is written (the launcher
  // announces before the spawn that creates it); the feed below picks it up.
  const booted = await registry.initial({ team: cli.team, session: cli.session });
  let leadSessionId = booted?.session || undefined;

  const store = openStore(cli.dbPath, booted?.team ?? '');
  const permits = createPermits();
  const outbox = createOutbox();

  /**
   * The published frame. `project()` folds a TEAM and knows nothing about
   * workflows, so mode and runs are layered on here rather than threaded
   * through it — one replay, one place where the two modes meet.
   */
  const briefs = createBriefs({ publish: () => hub.publish(), enabled: () => briefOn() });
  const plans = createPlanReader();

  // A switch is reading its target in, and the select routes answer 409 until
  // it lands. Declared ahead of `publish`, which the boot load already calls.
  let switching = false;
  let build = await readBuildInfo(fileURLToPath(import.meta.url), cli.claudeHome);
  // What the operator asked to see. currentTeam/currentSession below record what
  // is SHOWN; the follower moves that toward this. --session wins over --team: an
  // older launcher passed both, and its team came from that same session.
  let watching: Watching = cli.session
    ? { kind: 'session', id: cli.session }
    : cli.team
      ? { kind: 'team', name: cli.team }
      : { kind: 'auto' };
  const record = recordPathFor(cli.dbPath, port);
  // Chained so two quick watch changes cannot rename out of order and leave the older one on disk.
  let recording = Promise.resolve();
  const watch = (next: Watching): void => {
    watching = next;
    const entry = { pid: process.pid, port, version: build.version, watching };
    // What console-restart.sh and console-hint.sh reopen after a crash or an upgrade.
    recording = recording
      .then(() => writeConsoleRecord(record, entry))
      .catch((err: unknown) => logError('console record', err));
  };
  watch(watching);

  const publish = (): TeamState => {
    const events = store.replay();
    // The agents with no folder of their own inherit the one of the session on screen.
    const sessionFolder = liveRows ? folderOfShown(liveRows, (currentTeam ? leadSessionId : currentSession) ?? '', currentSession, currentTeam) : undefined;
    const where = { repoOf: (folder: string) => repos.peek(folder), sessionFolder };
    const team = project(events, cli.readOnly, Date.now(), where);
    const workflows = foldWorkflows(events, where);
    const lead = (team.agents.find((a) => a.isLead) ?? team.agents[0])?.name;
    // The re-run rule lives here because this is the only place the folded task
    // list exists. It is a signature comparison per frame and a no-op until
    // somebody has asked for a brief at all.
    briefs.observe({ agents: team.agents, tasks: team.tasks }, hub.clients > 0);
    // Holds taken for sessions the console was not showing ride on the permits,
    // not the log (see hooks.ts): the ones for the session on screen join its
    // cards, and every one marks its picker row.
    const foreign = permits.list().filter((p) => p.session !== undefined);
    const rows = liveRows
      ? markCurrent(liveRows, currentSession, currentTeam).map((r) => (foreign.some((p) => p.session === r.id) ? { ...r, needsYou: true as const } : r))
      : undefined;
    return {
      ...team,
      needsYou: [...team.needsYou, ...foreign.flatMap((p) => (p.session === leadSessionId && p.card ? [p.card] : []))],
      // Hook-supplied values win; the disk-derived ones are the floor, so the
      // header is right whether or not the status line is installed.
      sessionName: team.sessionName ?? leadFacts.sessionName,
      branch: team.branch ?? leadFacts.branch,
      // A session with no team config projects '' here; the picker needs the id
      // to name and mark the session on screen.
      leadSessionId: team.leadSessionId || (leadSessionId ?? ''),
      ...(leadSessionId ? { harness: parseSessionKey(leadSessionId).harness } : {}),
      harnesses: registry.infos,
      mode: modeOf(team.agents.length, workflows),
      ...modesOnFrame(team, workflows, rows, currentSession || leadSessionId, currentTeam, leadFacts),
      switching,
      // '' is no session: a team whose config names no lead has none to reach.
      leadReachable: !!leadSessionId && outbox.reachable(leadSessionId),
      watching,
      build,
      workflows,
      brief: briefs.current(),
      // Keyed on the server's own lead session, not team.leadSessionId: a
      // session with no team config projects that as '' for every session.
      plan: lead ? plans.read(events, lead) : undefined,
    };
  };

  const hub = createStream(publish);
  // A lookup that lands changes what the frame says about where agents work.
  // A lookup that lands changes the frame. It republishes when an agent's folder (not the session's)
  // resolves late. No test pins this line: stream coalescing and warm caches hide it, so do not delete it as dead.
  repos.onResolved(() => hub.publish());

  // Every append is a state change, so the store is the single publish point;
  // the fold runs per coalesced flush rather than being cached, which at a few
  // events a second is cheaper than keeping a second copy of the truth.
  const live: Store = {
    append(kind: EventKind, payload: unknown, agent?: string): StoredEvent {
      const ev = store.append(kind, payload, agent);
      hub.publish();
      return ev;
    },
    replay: () => store.replay(),
    setTeam: (name: string) => store.setTeam(name),
    close: () => store.close(),
  };

  // The feed's licence to write — see fencedSink.
  let generation = 0;
  // The authoritative answer to "which team is showing". NOT state().teamName,
  // which is '' for the whole window between setTeam and the load landing.
  let currentTeam = booted?.team ?? '';
  // The session the console is scoped to when there is no team at all — set at
  // boot by `--session`, and by selectSession below. Kept apart from
  // `currentTeam` so neither mode's no-op check can answer for the other.
  let currentSession = booted?.team ? '' : (leadSessionId ?? '');
  /** The session on screen: a team's lead, or the session itself. */
  const shownSession = () => (currentTeam ? leadSessionId : currentSession) ?? '';
  /** Whether the session on screen has a brief; none on screen reads as Claude Code, as the browser does. */
  const briefOn = () => registry.find(shownSession())?.info.capabilities.brief ?? true;
  // The picker's rows, as of the follower's last tick, and their JSON so a
  // tick that changed nothing publishes nothing.
  let liveRows: SessionRow[] | undefined;
  let liveRowsJson = '';
  // What each target's last feed left on close, handed to the next one opened
  // for it: the store keeps the events, this keeps where reading stopped, and a
  // switch back then reads only what was appended since.
  const markers = new Map<string, ResumeMarker>();

  const openTarget = (gen: number, target: SessionTarget | undefined): Feed =>
    // With nothing to show yet, what forms next is a Claude Code team.
    (registry.find(target?.session ?? '') ?? fallback).open(target, fencedSink(live, gen, () => generation), {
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

  // `let`, so the closures below — and `stop`'s close, and the hook's drain —
  // follow the rebind instead of staying frozen on the boot feed.
  let feed = openTarget(generation, booted);
  await feed.load();

  /**
   * Session name, branch, mode and plan read off disk for the CURRENT team, refreshed by
   * the follower. A floor under the `statusline` hook, which is optional.
   */
  let leadFacts: TargetFacts = {};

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

  /**
   * A tab on `/s/<id>` whose session is not the one on screen. The console
   * itself stays single-target — controls, hooks and the follower all aim at
   * the session on screen — so the extra tab gets a read-only view of its own:
   * a feed of its own into a scratch store and a stream hub of its own, torn
   * down once no tab has read it for a while. The session's per-target log
   * belongs to the console on screen, hence the scratch store.
   */
  interface Secondary {
    hub: StreamHub;
    /** Reads its session's facts again, then publishes. `looks` is the follower's own read. */
    refresh(looks: Looks): Promise<void>;
    close(): void;
  }
  const secondaries = new Map<string, Promise<Secondary | null>>();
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
  const secondaryFor = (sessionId: string): Promise<Secondary | null> => {
    let pending = secondaries.get(sessionId);
    if (!pending) {
      pending = openSecondary(sessionId);
      secondaries.set(sessionId, pending);
      pending.then((s) => { if (!s) secondaries.delete(sessionId); }, () => secondaries.delete(sessionId));
    }
    return pending;
  };
  const showing = (sessionId: string): boolean =>
    sessionId === leadSessionId ||
    sessionId === currentSession ||
    // A re-keyed team's config names a lead id no tab ever asks for.
    (watching.kind === 'session' && watching.id === sessionId);
  const streamFor = async (sessionId: string): Promise<StreamHub | null> => {
    if (showing(sessionId)) return hub;
    // The first tab takes the console; the ones after it read along.
    if (hub.clients === 0 && !switching) {
      const outcome = await selectSession(sessionId);
      if (outcome.ok) return hub;
      if (outcome.reason === 'missing') return null;
    }
    return (await secondaryFor(sessionId))?.hub ?? null;
  };
  /**
   * Puts the tab that asked for `sessionId` on the main hub, wherever it was
   * reading from. Every client under its id, not the first: a tab that
   * reconnected can still have its old socket beside the new one. A view still
   * being built has no clients yet, and waiting for it would hold the switch.
   */
  const claimTab = async (tab: string, sessionId: string): Promise<void> => {
    hub.retag(tab, sessionId);
    for (const pending of [...secondaries.values()]) {
      // `pending` itself goes first: anything chained on it settles later and loses.
      const sec = await Promise.race([pending, null]).catch(() => null);
      for (const { res } of sec?.hub.release((who) => who.tab !== tab) ?? []) hub.adopt(res, { session: sessionId, tab });
    }
  };
  /**
   * After the console moved to `target`: the tab that asked comes along, the
   * tabs on another session leave the main hub for a secondary of their own,
   * and the tabs that were reading `target` as a secondary join the main hub,
   * controls and all. Clients are handed over on their open sockets, so no tab
   * reconnects and none can race the move by asking for the console back.
   * `asked` is the id the operator picked, which for a re-keyed team is not the
   * lead id its config carries.
   */
  const rehome = async (target: string, asked = target, tab?: string): Promise<void> => {
    // First, or the tab that asked is released with the ones that did not.
    if (tab) await claimTab(tab, asked);
    const strays = hub.release((who) => who.session === undefined || who.session === target || who.session === asked);
    for (const id of new Set([target, asked])) {
      const promoted = secondaries.get(id);
      if (!promoted) continue;
      secondaries.delete(id);
      const sec = await promoted.catch(() => null);
      if (!sec) continue;
      for (const { res, who } of sec.hub.release(() => false)) hub.adopt(res, who);
      sec.close();
    }
    for (const { res, who } of strays) {
      const sec = who.session === undefined ? null : await secondaryFor(who.session).catch(() => null);
      if (sec) sec.hub.adopt(res, who);
      else res.end();
    }
  };
  const idleSince = new Map<string, number>();
  const reapSecondaries = (): void => {
    for (const [id, pending] of secondaries) {
      void pending.then((sec) => {
        if (!sec || secondaries.get(id) !== pending) return;
        if (sec.hub.clients > 0) {
          idleSince.delete(id);
          return;
        }
        const since = idleSince.get(id) ?? Date.now();
        idleSince.set(id, since);
        if (Date.now() - since < SECONDARY_IDLE_MS) return;
        secondaries.delete(id);
        idleSince.delete(id);
        sec.close();
      }, () => {});
    }
  };

  /**
   * Stops the feed on screen and keeps what it leaves under its own target.
   *
   * A console booted on a session logs to a scratch file, and the store hands a
   * scratch file's events to whatever it is pointed at next. That is right only
   * when the session is moving to the team it formed (`asked` is still its id).
   * For any other target the events are filed under the session first, or they
   * would show up in the target's log and be missing on the way back.
   */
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

  /**
   * Only the feed is rebuilt. The store is RE-POINTED: setTeam already clears
   * the events, loads the target's log and hands the owner stamp over, while
   * reopening it would orphan the hub's snapshot closure, `live`, and the hook
   * handlers' destructured copy. The rebuild is what matters for the feed: the
   * file reader's mtime marks alone would make the new team's config.json look
   * already-seen, and its sweep would skip it forever.
   *
   * A session with no team gets a log named for the SESSION: `setTeam` is what
   * clears the previous target's events, and a session key passes its name
   * gate, so the session gets the per-target log every team already gets.
   * `currentTeam` stays empty — there is no team to highlight in the picker.
   */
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
    // that window would throw inside the mailbox's name guard.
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

  /** Picking the team on screen again is answered at once, so it can land while a switch away is still reading. */
  const overtaken = (target: string): SelectTeamOutcome => ({
    ok: false, reason: 'busy', message: `another pick came in before the switch to ${target}`,
  });

  const selectTeam = async (team: string): Promise<SelectTeamOutcome> => {
    // A rebuild for nothing is visible, not just wasteful: a fresh feed has no
    // config until its history lands, so the console would blink empty.
    if (team === currentTeam) {
      watch({ kind: 'team', name: team });
      return { ok: true, changed: false };
    }
    // Claimed synchronously with the check, before the reads below await — a
    // second request landing in that window would otherwise pass the guard too.
    // Rejected rather than queued: a queued second click resolves after the
    // first and lands the operator on the team they changed their mind about.
    if (switching) {
      return { ok: false, reason: 'busy', message: `a team switch is already running — retry ${team}` };
    }
    switching = true;
    const before = watching;
    try {
      const found = await registry.resolveTeam(team);
      if ('missing' in found) return { ok: false, reason: 'missing', message: found.missing };
      const { target } = found;
      const asked = (await formedBy(target, currentSession)) ? currentSession : undefined;
      const facts = (await factsOf(target.session, target.members)) ?? {};
      if (watching !== before) return overtaken(team);
      await moveTo(target, facts, asked);
      watch({ kind: 'team', name: team });
      return { ok: true, changed: true };
    } finally {
      // In a finally, so a throw cannot wedge the console into permanent 409s.
      switching = false;
      hub.publish();
    }
  };

  /** Where the watch says the console should be; undefined means stay put. */
  const targetOf = async (looks: Looks): Promise<SessionTarget | undefined> => {
    if (watching.kind === 'team') return undefined;
    if (watching.kind === 'auto') return registry.preferred(looks, currentTeam);
    // Not known yet is still the session to show: its feed waits for its files.
    return looks.get(parseSessionKey(watching.id).harness)?.resolve(watching.id);
  };

  const selectSession = async (sessionId: string, tab?: string): Promise<SelectTeamOutcome> => {
    if (switching) {
      return {
        ok: false,
        reason: 'busy',
        message: `a team switch is already running — retry ${sessionId}`,
      };
    }
    switching = true;
    const before = watching;
    try {
      const look = registry.find(sessionId)?.look();
      const target = await look?.resolve(sessionId);
      if (!target?.known) return { ok: false, reason: 'missing', message: `no session ${sessionId}` };
      const facts = shows(target) ? {} : ((await factsOf(target.session, target.members, look)) ?? {});
      if (watching !== before) return overtaken(sessionId);
      watch({ kind: 'session', id: sessionId });
      // Rebuilding what is already on screen would blank it for a whole load,
      // but the tab that asked may still be reading another session.
      if (shows(target)) {
        if (tab) await claimTab(tab, sessionId);
        return { ok: true, changed: false };
      }
      await moveTo(target, facts, sessionId, tab);
      return { ok: true, changed: true };
    } finally {
      switching = false;
      hub.publish();
    }
  };

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(follower);
    feed.close();
    hub.close();
    server.close();
    store.close();
    process.exit(0);
  };
  const stopIdle = async (): Promise<void> => {
    logInfo('no claude session is running, stopping');
    watch({ kind: 'auto' });
    await recording;
    stop();
  };

  server.removeAllListeners('request');
  server.on('request', createHttpHandler({
    permits,
    outbox,
    leadSessionId: () => leadSessionId,
    messaging: () => registry.find(shownSession())?.messaging,
    briefEnabled: briefOn,
    hooks: createHookHandlers({
      store: live,
      translatorFor: (harness) => registry.translatorFor(harness),
      permits,
      readOnly: cli.readOnly,
      leadSessionId: () => leadSessionId,
      publish: () => hub.publish(),
      onAgentActivity: (agent) => void feed.activity(agent),
      // Respond first: the hook's curl treats a dropped reply as a crash and
      // runs console-restart.sh, which would bring this console straight back.
      onSessionEnd: (sid) =>
        setTimeout(() => {
          // The ending session's own pid still answers while its hooks run.
          void registry
            .running(sid)
            .then(({ running, complete }) => (complete && running === 0 ? stopIdle() : undefined))
            .catch((err: unknown) => logError('session end', err));
        }, 250),
    }),
    stream: hub,
    state: publish,
    readOnly: cli.readOnly,
    history: (agent: string) => transcriptHistory(store.replay(), agent),
    lineText: (agent: string, id: string) => transcriptLineText(store.replay(), agent, id),
    planTask: (n: number) => plans.task(n),
    // Only the lead session's own runs are searched: that is the session the
    // feed scopes runs to, so a run on the frame is a run under it.
    workflowScript: async (runId: string) => {
      const lead = leadSessionId ?? '';
      const known = new Set(foldWorkflows(store.replay()).map((run) => run.runId));
      return (await registry.find(lead)?.workflowScript?.(lead, runId, known)) ?? null;
    },
    selectTeam,
    selectSession,
    listPast: () => registry.listPast(),
    streamFor,
    generateBrief: async (sessionId: string) => {
      const state = publish();
      if (sessionId !== state.leadSessionId && sessionId !== state.teamName) return null;
      return briefs.generate({ agents: state.agents, tasks: state.tasks });
    },
    onShutdown: stop,
  }));
  console.log(`team8-ai on http://127.0.0.1:${port}${cli.readOnly ? ' (read-only)' : ''}`);

  /**
   * A console can be running before the team it should show even exists: the
   * launcher starts it on PreToolUse, BEFORE the spawn that writes config.json,
   * and Claude Code gives each new team a fresh directory. The feed only ever
   * learns one team — handleTeamsJson ignores every other directory once it has
   * one — so without this the console sat on whatever it guessed at startup
   * while the real team filled up beside it, and teammates never appeared.
   *
   * Moves what is shown toward the watch (`targetOf`): a watched session to the
   * team it drives, auto to the newest live team. A held team is never moved.
   */
  let idleTicks = 0;
  const followRealTeam = async (): Promise<void> => {
    if (switching) return;
    // Snapshotted before the listing awaits: moveTo bumps
    // `generation` synchronously as its first act, so a switch that starts
    // and finishes entirely during the listing below is detectable here even
    // though it also resets `switching` back to false before we resume — the
    // same bug `onTarget`'s `gen !== generation` check guards against.
    const gen = generation;
    const { rows, running, complete, looks } = await registry.listLive(currentTeam || currentSession);
    // `claude plugin update` can land a newer build while this one serves.
    build = withInstalled(build, await installedVersion(cli.claudeHome));

    // The listing already resolved both of these off disk for every live row,
    // so caching the current one's costs nothing. The frame's own copies come
    // from the `statusline` hook, which only fires when the console owns the
    // `statusLine` key — an optional install step — so on most machines the
    // header fell back to the directory id while the picker row two lines
    // below it showed the real name. A target that is not live has no row, so
    // its facts come off its own transcript.
    const mine = rows.find((r) => r.current);
    const shown = shownSession();
    const facts = mine
      ? { sessionName: mine.title, branch: mine.branch, observedMode: mine.observedMode, plannedMode: mine.plannedMode }
      : ((await factsOf(shown, 1, looks.get(parseSessionKey(shown).harness))) ?? leadFacts);
    // A switch that landed while the reads above awaited has set its own facts;
    // these are the previous target's, and the rows' `current` flags with them.
    if (gen !== generation) return;
    // A session with no row, headless or ended, can still learn something.
    const learned = JSON.stringify(facts) !== JSON.stringify(leadFacts);
    leadFacts = facts;

    // With no Claude session running there is nothing to observe, and the
    // console would otherwise sit on whatever it last showed — a dead session
    // over an empty picker. Recorded as `auto` first, so the hook that brings
    // it back for the next session does not reopen the one that is gone.
    // An adapter that failed says nothing about whether a session is running.
    idleTicks = running > 0 ? 0 : complete ? idleTicks + 1 : idleTicks;
    if (idleTicks >= IDLE_EXIT_TICKS) {
      await stopIdle();
      return;
    }
    const json = JSON.stringify(rows);
    if (json !== liveRowsJson) {
      liveRows = rows;
      liveRowsJson = json;
      hub.publish();
      // The read-only tabs draw the same rows, and one of them may have lost its own.
      for (const pending of secondaries.values()) void pending.then((sec) => sec?.refresh(looks), () => {});
    } else if (learned) {
      hub.publish();
    }

    // A select can claim `switching` and move the watch while the reads above
    // await, before its moveTo bumps `generation`; moving now would race it.
    const asked = watching;
    const target = await targetOf(looks);
    if (!target || shows(target)) return;
    const found = (await factsOf(target.session, target.members, looks.get(parseSessionKey(target.session).harness))) ?? {};
    if (switching || gen !== generation || watching !== asked || shows(target)) return;
    switching = true;
    try {
      logInfo(`following ${target.key}`);
      await moveTo(target, found, asked.kind === 'session' ? asked.id : undefined);
    } catch (err) {
      logError('follow', err);
    } finally {
      switching = false;
      hub.publish();
    }
  };

  const follower = setInterval(() => {
    void followRealTeam();
    reapSecondaries();
  }, FOLLOW_INTERVAL_MS);
  follower.unref();
  void followRealTeam();

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  return 0;
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  // The port is held from the first second, so a throw while reading
  // ~/.claude would otherwise leave it answering 503 with nothing behind it,
  // and no hook would ever restart it.
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      logError('boot failed', err);
      process.exit(1);
    });
}
