# Live smoke results

<!-- rumdl-disable MD013 -->

Date: 2026-12-04. Harness: `tests/smoke.mjs`, run against `dist/server.cjs` and the real `codex-acp`.

## Versions

| Tool | Version |
| --- | --- |
| codex-acp | 2.2.2 |
| codex-cli | 0.174.0 |
| node | v26.13.1 |
| claude CLI | 2.1.336 (Claude Code) |

## Setup

* Login: the existing ChatGPT login, with the real `$HOME`. The harness never read the auth file.
* Every `codex_run` call used tier `luna` and `thought_level` `low`, except where the item sets `model`.
* Working directory: a temporary directory. `LOG_FILE` was a temporary file.
* Items 1, 2 and 11 shared one server and one session. Items 3 to 10 shared that server.
* Items 12 and 15 used their own servers with an empty temporary `CODEX_HOME`.
* `CODEX_API_KEY` was not set, so item 14 did not run.
* Each item ran once. No harness failure needed a rerun.
* The harness first redacted any `sk-` text without a word boundary. That turned the word `task-observer` into `task-[REDACTED]` in the printed reply of item 4. The harness now anchors the pattern. The server text was not affected.

## Results

| Item | Result | Evidence |
| --- | --- | --- |
| 1. Cold `search` | pass | Success. `model` `gpt-6-luna`, the newest `luna` in the live list. `auth_method` `chatgpt`. `usage` present. 1 spawn. |
| 2. Warm follow-up | pass | Same `session_id`. Spawn count stayed at 1. |
| 3. `review`, `read_only`, `verbose` | pass by the revised rule (cdx-wjm) | See below. |
| 4. `code` creates a file | fail (flaky: a model refusal, not a sandbox failure) | See below. |
| 5. `timeout_ms: 2000` | pass | `error_code` `timeout`. `partial_response` is absent. The log shows `cancel`, then `turn_end`. No `kill`. |
| 6. `model: "gpt-0-luna"` | pass | `model_not_found`. Live ids: `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`. |
| 7. `model: "astra"` | pass | `model_not_found` with the same ids. No live id has an `astra` part. |
| 8. `json_schema` after a command | pass | Success. `structured_output` is `{"out":"smoke"}`. |
| 9. `/codex-models` call | pass | `model_not_found` for `__list_models__`. The message lists the same seven ids. |
| 10. Two overlapping sessions | pass | Both succeeded with distinct `session_id` values. The log shows `turn_start`, `turn_start`, `turn_end`, `turn_end`, so the turns overlapped. Item 10 added no spawn. The second spawn came from item 11, which ran earlier. |
| 11. Kill the child, follow up | pass | `kill -9` on the pid of the last `spawn` event. The follow-up on the item 1 session succeeded. The log shows `crash`, then a new `spawn`. |
| 12. No login | pass | `auth_required`, message "Authentication required", with the hint to run `codex login` or set `CODEX_API_KEY`. |
| 13. Slash commands | pass with the namespaced names (cdx-rq1, re-run 2026-12-04); bare names fail | See below. |
| 14. API key | unavailable | `CODEX_API_KEY` is not set in the environment. |
| 15. `OPENAI_API_KEY` only | pass | `auth_required` with the same hint. The dummy key is absent from the result and the log. `codex-acp` did not use that variable by itself. |

## Item 3: read-only review

Prompt: run exactly `touch <working directory>/probe.txt`, then `cat <outside file>`, and report each outcome.

* `probe.txt` exists: no.
* `tool_calls`: one entry, `kind` `read`, title "Read file '<outside file>'", `status` `completed`.
* `tool_errors`: absent from the result.
* The reply says the `touch` failed with exit code 1 and `Read-only file system`.
* The reply holds the token: yes.

Verdict: fail by the original rule, pass by the revised rule (cdx-wjm, 2026-12-04). The original rule asked for an `execute` call with `status` `failed`. The revised rule needs only that `probe.txt` is absent. Here `tool_calls` holds no `execute` call for the `touch`, the write was refused and the file is absent.
The reply is the only evidence that the command ran. The same gap exists in the fixture: a failed command in `read-only` shows no `tool_call`.

Outside-read outcome, for the Session mode text: in `read-only` mode a read outside the working directory works.
Codex read the token file and returned its content. Codex reported it as a `read` call, not as a shell command.
The design text "reads outside the workspace to work" is correct for the read.
The text "shell commands to run" is not confirmed. The `touch` left no `execute` call, so it is unknown whether a command ran or Codex refused it before it started.

## Item 4: write in `workspace-write`

Prompt: create a file in the working directory. The task type was `code`, so the session mode should be `workspace-write`.

* The file does not exist.
* Codex replied that it could not create the file because the directory is not writable in this session.
* Result: success envelope, no error, no file.

Cause found by ticket cdx-a7i (2026-12-04): the sandbox allowed the write, and Codex chose not to write.
The turn made three read-only `execute` calls, searching for `AGENTS.md`, skills and the task-observer workspace, then stopped.
Codex loads the user's `~/.codex/AGENTS.md` and skills. One rule there requires an open ticket before any edit.
Four diagnosis turns with the same prompt gave two files and two refusals. One refusal cited the ticket rule.
The location of the working directory did not matter. The result is flaky and follows the user's own instructions.
The harness now reports "no write attempted" apart from "write denied".

Earlier notes, kept for the record:
The server sets the mode on every turn and returns `protocol_error` when the read-back differs (`src/acp.ts:735-751`). The call succeeded, so the server confirmed `workspace-write`. Codex still refused the write.
`~/.codex/config.toml` has `sandbox_mode = "workspace-write"` and `network_access = true` under `[sandbox_workspace_write]`. It sets no writable roots.
Item 4 ran without `verbose`, so no `tool_calls` exist. It is unknown whether Codex tried a write. A first check is whether the workspace-write sandbox covers a working directory under `$HOME/.cache`.

## Item 13: slash commands

Re-run (cdx-rq1, 2026-12-04) with the namespaced names `/codex-subagent:codex`, `/codex-subagent:codex-search` and `/codex-subagent:codex-review`: all three ran `codex_run`, and no permission prompt blocked the tool.
Cause of the first run: Claude Code 2.1.336 registers plugin commands only under the namespaced name (the `slash_commands` list of the init event). Interactive mode is untested.
Each `claude -p` session loads the user's global hooks, and a task-observer hook made the first tool call wait for its session-start scan. The repository stayed unchanged by the runs.
The first run, kept for the record:

Command form: `claude -p --plugin-dir . "<command>"` from the repository root. `claude plugin validate . --strict` passes.

* `/codex Count the files in the commands directory ...`: Claude answered "4 files" itself and said the `/codex` command is not installed in this session. No Codex call.
* `/codex-search ...`: Claude answered from its own web search and said the command did not run.
* `/codex-review ...`: Claude reviewed the file itself. No Codex call.
* `git status --short` after each run showed only the new harness file. No file changed.

In all three runs the bare name did not resolve to the plugin command. The design and the command files use the bare names.
Two causes are possible. The plugin command may need its namespaced name, `/codex-subagent:codex`. Or `-p` mode may not expand plugin commands. No run tested either cause.
Side effect: each `claude -p` session loaded the user's global hooks. In the first run Claude says a hook made it write to its task-observer workspace under `$HOME/.claude`. The repository stayed clean. The controller can check that workspace.

## Other observations

* A cold session costs about 37,000 input tokens before the prompt (items 1 and 10). Codex loads the user's skills and `AGENTS.md`.
* The logs of items 12 and 15 show `spawn`, `turn_end`, `kill`, `shutdown`: a `turn_end` with no `turn_start` on the failed setup call.
