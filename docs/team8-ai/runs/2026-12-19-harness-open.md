# Run log — harness open

spec: docs/team8-ai/specs/2026-12-19-harness-open-design.md
plan: docs/team8-ai/plans/2026-12-19-harness-open.md
branch: harness-open
pr: <url, at close>

## Brainstorm
- path: architectural
- repro: n/a — refactor, from issue #4
- spec rounds with the user: 1 (approach, two design sections, spec approved as written)

## Plan
- plan: written by the lead · self-review fixes: 4 (frame field names and the subagent call in the browser check; two spec lines: what the sink gives back, what `preferred` answers)
- tasks: 6 · tracks: 1 · waves: 1 · peak: 1 at once · mode: subagents — the user's choice, as recommended — six tasks in one serial line
- estimate: ≈$12.20 (1.15 + 1.75 + 3.05 + 1.15 + 3.95 + 1.15)

## Run
- first dispatch 2026-12-19T23:04Z; paused once by a usage limit after task 3, resumed 2026-12-20; peak 1 at once
- executors: open-1 · sonnet · medium · task 1; open-2 · opus · medium · task 2; open-3 · opus · medium · task 3; open-4 · sonnet · medium · task 4; open-5 · opus · high · task 5; open-6 · sonnet · medium · task 6
- lead: opus · high, medium · 33 calls (since first dispatch) · ≈$19.24 (whole transcript, planning included)
- reviews: tasks 1, 2, 4 read by the lead; task 3 (review-3) · 1/3 rounds, 1 Blocking + 7 Minor, fixed in 702395e, lead-verified; task 5 (review-5) · 1/3 rounds, 0 Blocking + 6 Minor, three fixed in eb54f90 (lead-verified), three recorded below; residuals: 0
- check: full suite 126 files / 2606 tests passed, tsc clean; browser comparison of ca71b5a vs this branch (solo, team, workflow, switch, switch back, restart) report.json diff SAME
- departures recorded: boot names the team by its folder, not `config.name` (they differ only if Claude Code names a folder differently from its team; a restart could then open a log under another name); a config with `leadSessionId: ""` now falls back to `--session`, like a missing one; `leadReachable` treats session '' as unreachable
- actual: ≈$29.1 · open-1 ≈$0.35, open-2 ≈$0.95, open-3 ≈$1.79, review-3 ≈$1.00, open-4 ≈$0.28, open-5 ≈$3.84, review-5 ≈$1.33, open-6 ≈$0.30, lead ≈$19.24
- estimate vs actual: ≈$12.20 vs ≈$29.1; the gap is the lead (planning, brainstorming and a pause), executors and reviewers came to ≈$9.8
- message lag: 0 of 2 delivered, none over 5 min; review tails: none; idle with work waiting: none
- went wrong / change next time: a usage limit stopped the run for a day; the plan's test code needed small repairs in three tasks (fake uuid, registry type, `claudeLike` capabilities), so plan test code should be checked against the real helpers
