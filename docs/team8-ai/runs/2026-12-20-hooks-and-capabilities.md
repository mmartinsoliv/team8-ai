# Run log — hooks and capabilities behind the adapter

spec: docs/team8-ai/specs/2026-12-20-hooks-and-capabilities-design.md
plan: docs/team8-ai/plans/2026-12-20-hooks-and-capabilities.md
branch: harness-hooks-caps
pr: <url, at close>

## Brainstorm
- path: architectural
- repro: n/a — refactor, no bug
- spec rounds with the user: 1

## Plan
- plan: written by the lead · self-review fixes: 3 (a statusline fixture that computed its own expectation; a vague registry test made exact; the `shown()` helper's place named so a closure cannot read it before it exists)
- tasks: 8 · tracks: 1 · waves: 1 · peak: 1 at once · mode: <pending the Mode ask>
- estimate: ≈$13.80 (3.97 + 1.75 + 1.15 + 1.75 + 1.15 + 1.75 + 1.15 + 1.15)

## Run
- executors: hk-1 · opus · high · track A · wave 1; hk-2 · opus · medium; hk-3 · sonnet · medium; hk-4 · opus · medium; hk-5 · sonnet · medium; hk-6 · opus · medium (+ one fix round); hk-7 · sonnet · medium; hk-8 · sonnet · medium (check only, no commits). One track, serial, peak 1 at once.
- lead: model of the session · medium · 68 calls in this window · ≈$35.50 (whole transcript, includes the earlier planning context)
- reviews: tasks 1, 2, 4, 6 · 1 round each · 0 blocking except task 6 (1 blocking: Usage title false for tokens-without-cost; fixed in 73d10b3, lead-verified) · minors: 3+3+4+5, of which 8 were folded into the next task's executor and 4 recorded as follow-ups · residuals: 0
- actual: ≈$46.85 total (executors and reviewers ≈$11.35, lead ≈$35.50). Message lag: 0 of 1 delivered; no review tails; no idle with work waiting.
- estimate vs actual: estimate ≈$13.80 against ≈$11.35 for executors and reviewers; the lead's share (planning in this same transcript) is what the estimate left out.
- end to end (task 8): full suite 134 files / 2788 tests pass; Claude Code report.json before/after SAME; 9 hook cases as expected; a fake non-Claude harness and a minimal-capability copy show no comms, composer, brief, resume button, and "not reported" for usage; message and brief routes answer 409.
- follow-ups (not in this PR): (1) other $0 spots for a harness without cost: Wall agent cost, Overview agent row, TeamTrace, Trace, LeftSession, StatusBar subagent chip; (2) the minimal-capability overview still draws "tasks 0/0", "NEXT UNBLOCK" and a $0.00 per agent; (3) the status bar's "cost/tokens not reported" chips show only in the team layout, so a one-agent non-Claude session never shows them; (4) `teams` and `workflows` capabilities are declared but not read by the browser; (5) usage view hides all figures when only cost is missing (tokens could show); (6) a Claude-route hook for a session not on screen raises no card in another harness's frame (by design, frames are per session).
- went wrong / change next time: the Mode ask was auto-denied once with no answer, costing a round; ask it earlier in the session. The executor used an Opus co-author line on the first commit (task 1), kept as is; later commits carry the Sonnet line.
