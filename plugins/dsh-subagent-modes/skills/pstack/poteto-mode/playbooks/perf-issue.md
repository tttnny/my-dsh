### Perf issue

**You own the measurement story. Plan, review, verify the numbers.** Tie every fix to a measurement, don't read source instead of measuring.

1. Capture a baseline trace via the matching local control surface (the project's `verify-*` skill read from its `SKILL.md`, profiler, or CDP/trace harness). Vet the baseline, and each later number, with `<skill-root>/benchmark-checklist/SKILL.md`.
2. Trace the code to ground hypotheses. Don't claim a perf ceiling without running it first.
   Try the performance mantras in order, cheapest first:
   1. Don't do it. Stop work whose result nothing uses rather than cheapening it.
   2. Do it, but don't do it again.
   3. Do it less.
   4. Do it later.
   5. Do it when they're not looking.
   6. Do it concurrently.
   7. Do it cheaper.

   When an earlier mantra meets the target, stop.
3. Plan the fix from the trace. If it crosses a function boundary, read `<skill-root>/architect/SKILL.md` and apply it first. Delegate implementation via `pstack_subagent` with `role: "perf-issue"`, `type: "poteto-agent"`, and `seat` when `perf-issue` has multiple seats in the system prompt role table (model from the PStack settings page role seat, default `inherit-parent`). Set `role` and `seat` (when multi-seat) and omit `reasoning_effort` for seat defaults, or pass `reasoning_effort` for an explicit effort override, per the Subagents section of `<skill-root>/poteto-mode/SKILL.md`. Review the diff. Capture a post-fix trace.
   Read `<skill-root>/principle-sequence-verifiable-units/SKILL.md` and apply it, verifying each attempt before trying the next.
4. Parse and compare the artifacts (JSON to sqlite, diff). "Inconclusive" or wrong-surface is not a pass. Flag it.
5. Cite the measurement in the PR.
6. Read `opening-a-pr.md` beside this file and run **Opening a PR**.

For sustained improvement against a metric rather than a one-off fix, use the Hillclimb playbook (`playbooks/hillclimb.md`).

**Reply:** baseline number, post-fix number, delta, artifact path.
