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
- paused after task 3 of 6 (usage limit); first dispatch 2026-12-19T23:04Z. Next: registry (plan Task 4), from this branch
- executors: open-1 · sonnet · medium · task 1; open-2 · opus · medium · task 2; open-3 · opus · medium · task 3
- reviews: tasks 1 and 2 read by the lead; task 3 · 1/3 rounds, 1 Blocking and 7 Minor, fixed in 702395e and lead-verified
- for Task 5: keep the fence, since a read in flight at close() still writes and the marker predates it; `auto` on a team with no lead answers session '' where today's is undefined (leadReachable tests !== undefined); the follower must still follow a watched session whose target is `known: false`
