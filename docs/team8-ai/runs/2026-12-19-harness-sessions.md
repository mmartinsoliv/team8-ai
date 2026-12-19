# Run log — harness sessions

spec: docs/team8-ai/specs/2026-12-19-harness-sessions-design.md
plan: docs/team8-ai/plans/2026-12-19-harness-sessions.md
branch: harness-sessions
pr: https://github.com/mmartinsoliv/team8-ai/pull/13

## Brainstorm
- path: architectural
- repro: n/a — new feature, from issues #3, #7 and #8
- spec rounds with the user: 1 (batch scope, label for a team with a workflow, approach, two design sections, spec approved as written)

## Plan
- plan: written by the lead · self-review fixes: 1 (a contradictory step in Task 5's test)
- tasks: 6 · tracks: 1 · waves: 6 · peak: 1 at once · mode: subagents — the user's choice, as recommended — each task reads what the one before it produces
- estimate: ≈$12.05 (0.35 + 3.95 + 3.95 + 1.50 + 1.15 + 1.15)

## Run
- executors, one at a time, each in its own worktree: discovery · sonnet · medium · wave 1; contract · opus · high · wave 2; mode · opus · high · wave 3; badge · sonnet · high · wave 4; sessions-page · sonnet · medium · wave 5; browser-check · sonnet · medium · wave 6 · peak 1 executor at once
- lead: opus · medium · 37 calls in the run · ≈$10.41 (its whole transcript, planning included)
- reviews: wave 2 · 1/3 rounds, fix commit lead-verified (3 findings, 1 blocking); wave 3 · 2/3 rounds, last fix commit lead-verified (3 findings; 1 blocking in round 1); wave 4 · 1/3 rounds, nothing blocking; waves 1, 5 and 6 read by the lead, no reviewer: a pure move, one column, the README
- measured: message lag, none · review tails, none · idle with work waiting, none
- verification: `tsc --noEmit` clean; full suite 125 files, 2572 tests passed on 4dfd5b3, only README.md and these documents changed after; browser script 7 of 7 at 1180px
- actual: ≈$9.73 without the lead · discovery ≈$0.44, contract ≈$1.59, review-contract ≈$0.68, mode ≈$3.00, review-mode ≈$2.72, badge ≈$0.60, review-badge ≈$0.18, sessions-page ≈$0.22, browser-check ≈$0.30
- estimate vs actual: ≈$12.05 estimated, ≈$9.73 spent, reviews included and the lead left out

### Residuals
- A running session whose sidecar cannot be read counts as running, but can still be listed as ended: its id is unknown. Older behaviour.
- A session in the folder of a finished team with two or more members reads `teammates` until the adoption lapses, then drops. It comes from the adoption rule, which is older.
- After the driver of a re-keyed team ends, its plan can leave the header. Older behaviour.
- On a read-only tab of a headless session, a plan decided there shows only at the next row change.
- With a fork and its live parent, both picker rows are flagged as the current one. Older behaviour.
- The picker's folder button runs past the panel when the folder path is very long. Older behaviour, seen in the browser check.
- The first open of the sessions page is slower: about 0.3 s before and 1.1 s now with 2,000 ended sessions. Later opens take about 0.2 s.

### Went wrong / change next time
- The plan's code had four defects that the executors and reviewers caught: an unreadable sessions folder read as "no sessions", a stale `current` flag on kept rows, a neighbour's mode on an adopted row (corrected in the plan), and an opened adopted team reading `solo`. Probe failure paths against the real reader while planning.
- The browser script took its screenshots behind the opening animation. Wait for it to leave first.
- The lead's `cd` into a worktree moved the session there. Use `git -C` instead.
