import type { ConsoleMode, WorkflowAgent, WorkflowRun } from '../shared/domain';
import { whereOf, type WhereDeps, type WhereFacts } from '../shared/where';
import { workOf } from '../shared/work';
import type { StoredEvent } from './store';
import { attachWorkflowUsage, type WorkflowUsagePayload } from '../shared/workflow-usage';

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

/**
 * Last-write-wins per `runId`, with one asymmetry: a LIVE run never replaces a
 * run already carrying its snapshot. The sweep re-reads `journal.jsonl` on an
 * mtime change, and a snapshot landing bumps nothing in that directory, so
 * without this guard an ordinary re-read after termination would throw away the
 * phases and usage that had just arrived and put the run back to "running".
 *
 * Newest first by `startedAt`, which a live run does not have — those sort last
 * rather than to the top, since "no start time" means "not known yet", not "the
 * beginning of time".
 */
export function foldWorkflows(events: readonly StoredEvent[], deps: WhereDeps = {}): WorkflowRun[] {
  const byRun = new Map<string, WorkflowRun>();
  // Measured usage arrives on its own rows, from the run's agent transcripts
  // rather than from either file the run model is built out of. Cumulative and
  // last-wins per runId, like the run itself.
  const usage = new Map<string, WorkflowUsagePayload>();

  for (const event of events) {
    if (event.kind === 'workflow-usage') {
      const payload = event.payload as WorkflowUsagePayload | undefined;
      if (payload?.runId) usage.set(payload.runId, payload);
      continue;
    }
    if (event.kind !== 'workflow') continue;
    const run = event.payload as WorkflowRun | undefined;
    const runId = run?.runId;
    if (!runId) continue;
    if (run.live && byRun.get(runId)?.live === false) continue;
    byRun.set(runId, run);
  }

  // Joined after the fold, not during it: the usage row and the run row arrive
  // in either order, and a run re-read AFTER its usage landed would otherwise
  // drop what had already been measured. The phase rollup needs the run model's
  // own `phaseIndex`, which is why this cannot happen in the ingest.
  const runs = [...byRun.values()].map((run) => {
    const measured = usage.get(run.runId);
    const attached = measured && measured.agents.length > 0 ? attachWorkflowUsage(run.agents, measured) : undefined;
    const base: WorkflowRun = attached ? { ...run, agents: attached.agents, usage: attached.usage } : run;
    const facts = new Map((measured?.agents ?? []).map((a) => [a.agentId, a.where] as const));
    return { ...base, agents: base.agents.map((a) => placeAgent(run.live, a, facts.get(a.agentId), deps)) };
  });

  return runs.sort((a, b) => (b.startedAt ?? -1) - (a.startedAt ?? -1));
}

/**
 * Which shell to draw. A team WINS whenever there is one, so nothing about
 * workflow mode can regress the console's existing behaviour: a session that
 * ran a workflow alongside a team still renders as the team it is.
 *
 * "A team" is the two-member bar, not "any agents at all" — the same bar the
 * launcher and the picker use. That distinction is the whole feature: Claude
 * Code writes a `teams/<session>/config.json` for EVERY session, holding just
 * that session's own lead, so a roster of one is what a session with no team
 * looks like, and it is never absent. Keyed on zero this returned `team` for
 * every real session on disk and workflow mode was unreachable — the console
 * ingested the runs, held them on the frame, and drew the empty wall anyway.
 */
export function modeOf(teamAgents: number, runs: readonly WorkflowRun[]): ConsoleMode {
  return teamAgents < 2 && runs.length > 0 ? 'workflow' : 'team';
}
