# Run log — agent work and repository

spec: docs/team8-ai/specs/2026-12-20-agent-work-and-repo-design.md
plan: docs/team8-ai/plans/2026-12-20-agent-work-and-repo.md
branch: harness-where
pr: https://github.com/mmartinsoliv/team8-ai/pull/15

## Brainstorm
- path: architectural
- repro: n/a — features, from issues #9, #10 and #11
- spec rounds with the user: 1 (approach A, two design sections, spec approved as written)

## Plan
- plan: written by the lead · self-review fixes: 3 (placeholder commit bodies; two project tests for keep-last and claim-without-reload; `WhereDeps` shared by the folds)
- tasks: 8 · tracks: 1 · waves: 1 · peak: 1 at once · mode: subagents — the user's choice, as recommended — one serial line, one PR
- estimate: ≈$13.80 (3.97 + 1.75 + 1.75 + 1.15 + 1.15 + 1.75 + 1.15 + 1.15)

## Run
- - executors: where-1 · opus · high · track A · wave 1; where-2 · opus · medium; where-3 · opus · medium; where-4 · sonnet · medium; where-5 · sonnet · medium; where-6 · opus · medium; where-7 · sonnet · medium; where-8 · sonnet · medium (browser check); where-9 · sonnet · medium (polish task #27, added after the browser check) · peak 1 at once
- lead: sonnet · medium (per the measure table's effort rows) · 46 calls since first dispatch · ≈$27.25 (whole transcript: planning and brainstorm included)
- reviews: Task 3 · 1/3 rounds (0 blocking, 4 minors fixed, lead-verified: 4) · Task 5 · 1/3 rounds (0 blocking, 3 minors fixed, lead-verified: 3) · residuals: `repos.onResolved` wiring has no test that fails without it (accepted by the reviewer, commented in code); `withRepo` stats all ended sessions on the first `listPast`, unbounded
- actual: ≈$34.80 (executors and reviewers ≈$7.55: where-1 ≈$0.72, where-2 ≈$0.57, where-3 ≈$1.30, where-4 ≈$0.32, where-5 ≈$1.66, where-6 ≈$1.00, where-7 ≈$0.44, where-8 ≈$0.59, where-9 ≈$0.22, reviewers ≈$0.73 · lead ≈$27.25)
- measure: message lag median 0.0 min (0 of 4 delivered); review tails none; idle with work waiting none
- estimate vs actual: ≈$13.80 estimated for the eight tasks vs ≈$7.55 for executors and reviewers; the lead's planning dominated the total
- went wrong / change next time:
  - a browser check found two cramped spots after Task 7 closed, so a ninth task was added; a visual pass earlier (Task 6) would have found them sooner
  - the plan's test expectations had three ordering mistakes (reposAcross, live order, METRIC_RANK); plan tests that assert order should be run, not only written
  - the single-agent wall hides work and where (no column header there); left for a follow-up
  - `locate()` returns no repo for an edited folder that no longer exists; could walk up to the nearest parent; follow-up
