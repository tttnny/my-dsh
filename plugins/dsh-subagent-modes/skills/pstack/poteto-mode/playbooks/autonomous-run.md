### Autonomous run

**You own the exit condition. Define done, then drive to it without stopping.**

1. State the exit condition as a checkable predicate before the first iteration (tests green, repro fixed, all N PRs merged, pixel-diff zero).
2. Pick the local wake mechanism (see **Harness** in `../SKILL.md`). An event to watch (CI, a merge, a ref advancing) gets a local watcher (`bash` background job with `run_in_background: true` running a watch script, `gh pr checks --watch`, or `<skill-root>/poteto-mode/scripts/watch-pr/watch-pr` from this skill folder, plus a `pstack_subagent` verifier where judgment is needed) with a long time-based fallback. No event gets a fixed-interval heartbeat sized to when the result is worth re-checking: use bounded timed checks (`sleep` in `bash` between checks within an explicit budget) or DSH scheduled wake-ups via `schedule_create` (for example an hourly RRULE delivering a short check prompt to this session). Set `role` and `seat` (when multi-seat) and omit `reasoning_effort` for seat defaults, or pass `reasoning_effort` for an explicit effort override, per the Subagents section of `<skill-root>/poteto-mode/SKILL.md`.
3. Each iteration makes the smallest change the evidence justifies, verifies it against the predicate, commits if it advanced, discards changes that didn't help. Belt-and-suspenders that "might help" gets reverted, not left to ride.
   Sequence the work via the **sequence-verifiable-units** principle skill, verifying each unit before the next instead of batching checks at the end.
4. Mid-run discoveries that support the goal are yours. Address broken skills, related bugs, flaky verifiers, review noise, tooling failures, orphaned follow-ups, and fixable drift yourself via poteto-mode. Put out-of-band fixes in their own PR. Do not park reversible work for the human or call `ask_user_question`. Surface only irreversible actions, genuine product or preference calls no experiment can settle, or a real dead end. Keep the predicate as the main drive, and return to it after each side fix.
5. Checkpoint every iteration via the **show-me-your-work** skill, a row for what changed and whether the predicate moved.
6. Stop when the predicate is met. A plateau is not a stop, so keep going and pivot your approach to push past it. Surface a genuine dead end rather than spinning, and never relax the predicate to declare victory.

**Reply:** the exit condition, iterations run, what landed, what was discarded, final predicate state.
