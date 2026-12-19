# Run log — session dashboard

spec: docs/team8-ai/specs/2026-12-19-session-dashboard-design.md
plan: docs/team8-ai/plans/2026-12-19-session-dashboard.md
branch: session-dashboard
pr: https://github.com/mmartinsoliv/team8-ai/pull/1

## Brainstorm
- path: architectural
- repro: reproduced — a lone tab on /s/A stays on A after picking B; failing test in index.wiring.test.ts plus a recorded browser script
- spec rounds with the user: 1 (scope, place, approach, two design sections, spec approved as written)

## Plan
- plan: written by the lead · self-review fixes: 3 (a stale-listing race on unmount, mock typing, the console command's docs)
- tasks: 6 · tracks: 3 · waves: 2 · peak: 2 at once · mode: teammates — the user's choice, as recommended — one feature whose server and web tracks build at once
- estimate: ≈$12.85 (per task in the plan's table)

## Run
- executors: peak 2 at once
  - server · opus · high · track A (tasks 1, 2) · wave 1
  - web · opus · high · track B (tasks 3, 4, 5) · wave 1
  - ship · sonnet · high · track C (task 6) · wave 2
- reviewers: review-server · opus · high; review-web · opus · high
- lead: opus · medium · 50 calls · ≈$10.17 (whole transcript, brainstorm and plan included)
- reviews:
  - track A wave 1 · 2/3 rounds · round 1: 1 Blocking (a tab with two clients was left behind), 3 Minor · round 2, on the fixes: 1 Blocking (the booted session's permission card hidden when its team is picked by name), 1 Minor (a switch waited for unrelated views)
  - track B wave 1 · 1/3 rounds · 2 Blocking (returning to the list during a switch threw the user off it; rows not exposed to assistive tech), 4 Minor
  - track C · no reviewer: docs and the built bundle, checked by the suite and the browser script
- lead-verified: 8 findings, no re-reviewer · track B's 2 Blocking and 3 Minor in 7e83884 · track A round 2's Blocking and Minor in 99475b6 · the stale `current` flag from the browser run in 889055a
- residuals: 3
  - `ago` in sessions-list.ts largely repeats `briefAge` in format.ts
  - a read-only tab's live rows do not show `needs you` for held permission requests
  - not reproduced: a booted session's permission card answered while another session is on screen may reappear on return, as it already does for teams
- found by the browser run, missed by the suite and the reviews: an empty conversation on returning to the booted session (also on main, fixed in b489342); a stale `current` flag that made a pick do nothing (fixed in 889055a)
- checks at 889055a: tsc clean · 2503 tests pass · build clean · browser script PASS 5 times in a row
- message lag: median 0.0 min, p90 0.3, max 0.9 · review tails: web 7.7 min, server 19.3 min · idle with work waiting: 0.0 min
- actual: ≈$22.84 · lead ≈$10.17 · server ≈$3.68 · web ≈$3.53 · review-server ≈$2.72 · ship ≈$1.56 · review-web ≈$1.18
- estimate vs actual: ≈$12.85 estimated for the six tasks; their executors cost ≈$8.77, and the lead and reviewers, which the estimate leaves out, ≈$14.07
- went wrong / change next time:
  - the plan did not cover returning to the session the console was booted on; plan the round trip, not only the switch
  - the push was denied to the executor by auto mode and waited for the user; ask for the push and the PR before dispatching
