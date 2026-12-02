# DSH session evidence

1. Call `session_trace` for the requested session. Take the target ID and the visible descendant IDs in scope. Use the session’s original workspace, even if its current directory is a worktree. Keep any hidden or unavailable branches as coverage gaps.
2. For a JSONL-backed workspace, set `RETRO_LOG_PROJECT` to its project directory in the DSH session store and `RETRO_WORKSPACE` to the exact original workspace. Set `RETRO_ROOT` and the Bash array `RETRO_DESCENDANTS` to the IDs selected in step 1. Set `RETRO_SKILL_DIR` to the base directory shown when `/retro` loads. Run from the repository root.

   ```sh
   mkdir -p tmp
   "$DSH_NODE_EXECUTABLE" "$RETRO_SKILL_DIR/session-index.mjs" \
     --project-dir "$RETRO_LOG_PROJECT" --workspace "$RETRO_WORKSPACE" \
     "$RETRO_ROOT" "${RETRO_DESCENDANTS[@]}" > tmp/retro-session-index.json
   ```

   The project directory is the directory containing the selected session ID directories. The default Web store usually keeps it beneath the DSH home’s `sessions` directory. Use `dsh-doc` if you need to locate the installed runtime or verify its format. For uncompressed V4 logs, pass `--compression none`.

3. Compare `requestedSessions`, `sessions`, and `unavailable` against the chosen scope. The command exits with status 1 when a JSON index includes unavailable sessions, and with status 2 when it cannot start. A live session’s index reflects events persisted at its read. Rerun when a just-finished turn is missing.
4. Pick candidate events and verify the ones you cite via `session_event_read` with `session_id` and `seq`. Read the primary event before interpreting a user message as a change in direction or a failure as consequential. For a final report, read its `endSeq` if the completion status matters. Use `session_event_trace` when an event was replaced or derived from other events. Summarize the verified behavior and cite the session ID plus `seq`. Keep prompts, credentials, command lines and raw tool output out of the retrospective.

| Evidence | What to look up |
| --- | --- |
| `child-dispatch`, `parent-message`, `team-task` | The parent catalog, the instruction as received, or a shared task state change |
| `initial-user-message`, `user-message` | Direct human messages. The first recorded direct message may follow earlier automated turns. |
| `tool-error`, `nonzero-exit`, `job-nonzero-exit`, `job-failure`, `turn-failure`, `model-retry` | Failures to check for consequences. A nonzero exit can be an expected probe result. |
| `final-report`, `outbound-agent-message`, `child-settled` | A completed turn’s last standalone response, a direct agent message, or the parent’s completion notice |

The helper uses the installed DSH JSONL persistence package’s `stat`, `open` with read access, `read`, and `close`. It supports current V4 storage and checks the project path, original workspace and parent ID before reading child events. It follows only supplied IDs linked by a persisted subagent catalog and skips inherited fork events. The DSH backend can enumerate directory metadata when locating an ID. The index itself carries only fixed evidence fields and event references.

When the helper is unavailable, use `session_event_search` with a specific query inside each authorized session and `session_event_read` for individual evidence. State which parts you verified. The search requires a literal term and caps matches, so broad search results alone give limited coverage.
