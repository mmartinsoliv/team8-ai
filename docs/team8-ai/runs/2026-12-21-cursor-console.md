# Run log — cursor-console

spec: docs/team8-ai/specs/2026-12-21-cursor-console-design.md
plan: docs/team8-ai/plans/2026-12-21-cursor-console.md
branch: cursor-console
pr: <url, at close>

## Brainstorm
- path: architectural
- repro: n/a — feature; the #12 investigation ran first (headless 2026.09.10 and interactive 2026.12.15 probes in a throwaway project)
- spec rounds with the user: 1 (4 scope/approach questions, 3 design sections, spec approved first time)

## Plan
- plan: written by the lead · self-review fixes: 5 (ToolResult.at required; subagent discovery on every read; stray import in the contract test; usage record never without a model; spec wording on where tokens land)
- tasks: 9 · tracks: 3 · waves: 2 · peak: 2 at once · mode: subagents — the user's choice, as recommended — one serial line with B beside A
- estimate: ≈$21.00

## Run
- manual pass (Task 9): Cursor CLI 2026.12.15-99da7c2 · interactive, composer-2.5, Run Everything toggled off in the session (the machine's cli-config has approvalMode unrestricted) · project hooks via `--cursor-home <probe>/.cursor`, console of this build on 4999 booted with `--session cursor__<id>` (id from `cursor-agent create-chat`) so it never followed the user's Claude teams · track-a e7de8a8, track-b ae14b02 · first run: not met — Cursor ignored the whole project hooks.json because a command held "://" (bisected: `echo '://'` alone silences every entry in the file, a script path fires); fixed in setup-cursor.ts (URL without scheme, 9e18c1c) and re-run from Step 1 · Cursor still asked before `echo e2e-ok` and before both subagent shell calls: met · live row `cursor__4875a2dd…` harness cursor, mode subagents once the subagent ran: met · page shows the prompt, the assistant text, Shell/Write/Task with their results (`e2e-ok`, write success, Task success), the subagent as `explore` / "List folder files", model composer-2.5: met · usage view "Tokens · 47.9k", "Tokens counted while the console was running", "Spend: not reported by this harness": met · no approve or deny control, needsYou empty: met · no cost: not met in the trace view, which still shows "SPEND · DERIVED ≈$0.00" (usage view is right) · console log has no Claude-route line: met · /quit: row left the live list within 4 s and the sessions page lists it ended with `cd '<probe>' && cursor-agent --resume 4875a2dd-…`: met · also seen: the lead stays "working" (header and panel) after the turn's `done` and after /quit; the subagent's durationMs is negative (-1265: queuedAt is the read time of the Task line, after the hook-stamped returnedAt); a session /quit before its hooks worked stays live for 15 min by the file-write rule
- executors: <name> · <model> · <effort> · track <X> · wave <n>
- lead: <model> · <effort> · <n> calls · ≈$<n>
- reviews: <entries>
- actual: ≈$<total>
- estimate vs actual: <one line>
- went wrong / change next time: the lead deleted the first headless probe's hook payloads before copying them aside; the headless fixtures are re-recorded in Task 3
