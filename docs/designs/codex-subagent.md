# codex-subagent

* **Author:** dd (called "the owner" below).
* **Drafter:** the agent that wrote and revised this text.
* **Decision labels:** "owner decision" and "Rejected by the owner" cite the
  owner's record in `concepts_brief.md`. "Drafter's reason" marks a
  recommendation that awaits owner review. "Not selected" marks an
  alternative that is not chosen, with whose reason. "Accepted" marks a risk
  for which the design adds no mitigation. "Inferred" marks a claim that no
  fixture or file records.
* **Status:** Draft
* **Date:** 2026-12-04

--------------------------------------------------------------------------------

## Overview

`codex-subagent` is a Claude Code plugin that runs OpenAI Codex models as
multi-turn subagents. It is a standalone sibling of `agy-subagent`, which does
the same for Google Antigravity (`agy`) models. The plugin lives in
`~/Gemini/codex-subagent`.

It exposes one MCP tool, `codex_run`, and four slash commands: `codex`,
`codex-search`, `codex-review` and `codex-models`. `codex_run` keeps the
`agy_run` contract: the same inputs, the same success and error result shapes,
and the same session behaviour, except for the rows of the table "Differences
from `agy_run`". The server starts one `codex-acp` child process (package
`@agentclientprotocol/codex-acp`, which wraps `codex app-server`) and talks to
it over the Agent Client Protocol (ACP), in the same way that `agy-subagent`
talks to `agy acp`.

Callers pick a model by tier: `luna`, `terra`, `sol` or `astra`. The server
resolves each tier against the live model list that `codex-acp` returns, so the
plugin contains no OpenAI model ids. The default tier is `luna` for all three
task types (`search`, `review`, `code`).

The plugin targets a ChatGPT subscription login and an API key in
`CODEX_API_KEY`. Only the login path was observed with a valid credential; no
valid API key was available during the spike (see Open Questions).

Terms used below:

* **Known session:** a `session_id` for which the server holds a stored
  record (working directory, model, `thought_level` and mode).
* **Warm session:** a known session whose child is the current running
  child, so a follow-up skips `session/load`.
* **Retire a child:** the server sends no new calls to that child and starts
  a new child for the next call. Turns already running on it continue. The
  server kills the retired child as soon as no caller waits on it. A caller
  whose turn ignored cancel stops waiting when it returns its timeout or
  cancel result (`retireConn`, `releaseCaller` and the cancel path in
  `src/acp.ts`).

## Problem Statement

Claude Code's own subagents run Anthropic models only. `agy-subagent` adds
Gemini models behind one MCP tool whose contract the owner already relies on:
`task_type` routing, warm sessions with crash recovery, timeouts that return a
partial reply, `digest`, `json_schema` validation, and typed errors. No tool
gives Claude Code the same contract for OpenAI Codex models.

Codex can run as an ACP agent. A spike on 2026-12-04 against `codex-acp` 2.2.2
and `codex-cli` 0.174.0 recorded `session/load`, per-session model, `reasoning_effort`
and mode settings, usage reporting and cancel (`tests/fixtures/*.ndjson`). Codex
differs from `agy` in places that a plain copy of `agy-subagent` would get
wrong:

* Model ids carry no agy tier word, and three version prefixes are live at
  once (`gpt-6.1-sol`, `gpt-6-luna`, `gpt-5.6-luna`;
  `tests/fixtures/setup.ndjson:5`).
* Authentication has two paths (ChatGPT login and API key).
* The sandbox is a session mode. In the spike it sent no permission
  requests (no fixture contains `session/request_permission`).
* Codex loads the user's `~/.codex` skills and `AGENTS.md`.

## Goals & Non-Goals

### Goals

* `codex_run` accepts the `agy_run` inputs (`prompt`, `task_type`, `model`,
  `thought_level`, `session_id`, `cwd`, `verbose`, `deny_exec`, `timeout_ms`,
  `digest`, `skill`, `json_schema`) plus one new boolean, `read_only`.
  Success and error results keep the `agy_run` shape; success results add
  `auth_method`. The table "Differences from `agy_run`" lists every
  difference.
* Four slash commands behave like their agy counterparts (see Slash
  commands and settings).
* Tier aliases resolve to the newest live model of that tier. A tier with no
  live model returns `model_not_found` with the live ids. The server never
  picks another tier on its own.
* Authentication works with a saved ChatGPT login or with `CODEX_API_KEY`
  (see Authentication). A missing or expired login returns `auth_required`
  with the fix named.
* The agy runner behaviours carry over: warm sessions, crash recovery,
  cancel that leaves other sessions on the same child running, concurrent
  sessions, `session_busy`, and timeouts that return `partial_response`.
  The spike recorded per-session modes on one child
  (`q5-two-modes.ndjson:21,58,59,88,89`), load on a new child
  (`q8-load-after-kill.ndjson:3`) and cancel on a single-session child
  (`q9-cancel.ndjson:45`). Overlapping prompts on one child were not
  recorded.
* The reported `model` is the model that ran, read from the prompt result,
  not the requested value.
* The server never writes an API key into a result, the log file or an
  error (see Authentication for the limits).
* The test suite runs with no credentials, against a fake `codex-acp`
  ported from agy's scripted fake. One live smoke run covers the ChatGPT
  login.

### Non-Goals

* The agy bwrap and autofs sandbox workaround.
* The agy model aliases `hydrogen`, `neon`, `carbon` and `orchestrator`
  (owner decision, `concepts_brief.md:295-296`).
* A browser login inside the MCP server. A user runs `codex login` once.
* A shared package with `agy-subagent`. The two projects stay separate
  copies.
* Any change to `~/Gemini/agy-subagent`.
* A second MCP tool or a server listing mode. `codex-models` uses the
  `model_not_found` message.
* Codex's native subagent child sessions. The server does not opt in, and it
  rejects `thought_level: "ultra"`.

## Critical User Journeys (CUJs)

### CUJ 1: First call on a ChatGPT login

* **Given**: The plugin is installed, `codex-acp` is on `PATH`, and the user
  ran `codex login`.
* **When**: Claude calls `codex_run` with `task_type: "search"` and a
  question.
* **Then**: The server starts one `codex-acp` child, resolves tier `luna` to
  a live id (`gpt-6-luna` in the spike) and sets it, sets `thought_level`
  `medium` and mode `read-only`, and returns the reply with the model that
  ran, `auth_method: "chatgpt"`, `usage` and a `session_id`.

### CUJ 2: Warm follow-up and crash recovery

* **Given**: A session exists and the child process then dies.
* **When**: Claude calls `codex_run` again with the same `session_id`.
* **Then**: The server starts a new child, loads the session, ignores the
  replayed history, sets model, `thought_level` and mode again, and answers.
  The caller sees no error. On an API key the new child must authenticate
  first (see Authentication).

### CUJ 3: Review that runs tests, then a read-only review

* **Given**: A repository with a test suite.
* **When**: Claude calls `codex_run` with `task_type: "review"` and then once
  more with `read_only: true`.
* **Then**: The first call runs in `workspace-write` mode and can run the
  tests. The second call runs in `read-only` mode, where a write does not
  happen and may leave no `execute` call (see Session mode).

### CUJ 4: Authentication fails with an actionable error

* **Given**: No saved login and no `CODEX_API_KEY`. (The expired-login
  variant rests on an unrecorded observation; see Authentication, rule 4.)
* **When**: Claude calls `codex_run`.
* **Then**: The result carries `error_code: "auth_required"` and the hint
  "Run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY alone is not
  used." The server retires the child, so the next call after
  `codex login` starts a fresh child with no restart.

### CUJ 5: Unknown tier

* **Given**: A ChatGPT login whose live list has no `astra` id (true in the
  spike, `setup.ndjson:5`). On the API-key account of the spike the list
  has `gpt-6-astra` (`q13-bogus-api-key.ndjson:7`), so this journey applies
  only where the live list lacks the tier.
* **When**: Claude calls `codex_run` with `model: "astra"`, or runs
  `/codex-models`.
* **Then**: The result is `model_not_found` and its message lists the live
  ids. `/codex-models` prints that list.

## Proposed Architecture

### Modules

The plugin keeps the three modules of `agy-subagent` and edits them in place.
No new seam is added, because only one backend exists.

* **`src/server.ts`** (MCP stdio adapter). Registers the tool `codex_run`,
  maps requests to the runner and results to MCP content. Its interface is
  the tool schema.
* **`src/routing.ts`** (rules). Request validation, tier and model
  resolution, session mode choice, output contracts (`digest`, `skill`,
  `json_schema`), error classification, secret redaction and settings. It
  has no I/O.
* **`src/acp.ts`** (`AcpRunner`). Owns the `codex-acp` child process, the
  ACP calls, sessions, cancel, crash recovery and shutdown. Its interface is
  `run(request)` and `shutdown()`.

Function names in this section give the target behaviour. The change table in
the Implementation Plan lists where the current `src/` still differs.

```mermaid
flowchart LR
    CC[Claude Code] <-->|MCP stdio| S["src/server.ts"]
    S -->|run / shutdown| A["AcpRunner (src/acp.ts)"]
    A <-->|rules| R["src/routing.ts"]
    A <-->|ACP NDJSON, protocol v1| C["codex-acp (wraps codex app-server)"]
    A -.->|tests| F["tests/fake-acp.mjs (scripted, ported from agy)"]
```

### Request flow

1. **Validate.** `validateRequest` checks the input, including `read_only`
   (boolean) and `thought_level` (a non-empty string other than `ultra`).
2. **Start the child.** The first call spawns the command in the `ACP_CMD`
   setting (default `["codex-acp"]`). A spawn error `ENOENT` returns
   `codex_missing`. The server sends `initialize` with protocol version 1 and
   no `subagents` capability. The child keeps the server's environment except
   keys that start with `CLAUDE_PLUGIN_`. It thus inherits the user's
   codex-acp variables, such as `CODEX_CONFIG`, `INITIAL_AGENT_MODE`,
   `CODEX_PATH`, `MODEL_PROVIDER` and `DEFAULT_AUTH_REQUEST`
   (`review-context/codex-acp-readme.md:53-57`). The server passes them
   unchanged (see Risks).
3. **Check `initialize`.** If `protocolVersion` is not 1, the call returns
   `protocol_error` "codex-acp reported ACP protocol version N; expected 1",
   and the child takes the failed-start path: the server retires it, and
   kills it once no caller waits on it (change table, row 6). The server does
   not check `agentInfo.version`.
4. **Create or load the session.** A call without `session_id` sends
   `session/new`. A call on a warm session reuses it. Any other `session_id`
   (a known session after a crash, or an id the server never saw) is loaded
   with `session/load`. The server ignores `session/update` notifications
   that arrive during the load, but still reads `_auth/status_update`. A
   load that `codex-acp` answers with `-32002` (the ACP code for "resource
   not found") or a "not found" message returns `invalid_request`, and the
   server forgets the session (`classifyError`; inferred: no fixture records
   a failed load).
5. **Resolve the model.** The server resolves the requested tier or id
   against the child's latest live list, `conn.liveModels` (see Model and
   tier resolution). The `model` config option in the result of
   `session/new`, `session/load` and each `session/set_config_option` sets
   that list (`src/acp.ts:750,1056,1100`). So a warm turn that sets a new
   `model` resolves it against the list of the last such result
   (`src/acp.ts:1110-1116`).
6. **Apply settings.** `applySessionConfig` sets `mode` on every turn, then
   `model` and `reasoning_effort` when they change or after a load, with
   `session/set_config_option`. After the `mode` set it reads
   `configOptions[id=mode].currentValue` from the result. If that value is
   missing or differs from the requested mode, the call returns
   `protocol_error` and sends no prompt.
7. **Prompt.** `session/prompt` receives the prompt plus the output
   contracts (`skill`, `digest`, `json_schema`) and, on turn 1, the hints of
   `buildTurn1Prompt`: for `search`, a line asking for the web search tool
   and source URLs, unless the prompt already says "web search"; for every
   task type, a line asking for concise findings. Update notifications feed
   the tool-call summary and the reply text.
8. **Permission requests.** The server answers a `session/request_permission`
   with the first `reject_once` option, else the first other `reject*`
   option, else `cancelled`. No fixture contains such a request.
9. **Result.** The success result carries `session_id`, `model`,
   `thought_level`, `auth_method`, `response`, `tool_calls_count`, `usage`,
   `duration_ms` and `stop_reason`. Optional fields: `tool_calls` (with
   `verbose`), `tool_errors`, `structured_output` (with `json_schema`).
   `warnings` stays in the type for contract parity; this design sets no
   warning. `model` is `_meta.quota.model_usage[0].model` from the prompt
   result (`q6-workspace-edit.ndjson:89`). When that is absent, it is
   `configOptions[id=model].currentValue` from the result of the last
   `model` set, else the resolved model. `usage` is the prompt result's
   `usage` object, else `null`. (`usage_update` notifications carry context
   occupancy, `used` and `size`, not token counts:
   `q13-key-and-login.ndjson:16`. The server does not use them.)

### Model and tier resolution

The live ids come from the `model` config option of the last `session/new`,
`session/load` or `session/set_config_option` result (Request flow step 5).
The list depends on the account and the auth method. On the
spike's ChatGPT login it was `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`,
`gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra` and `gpt-5.6-luna`
(`setup.ndjson:5`). On the spike's API-key session it was `gpt-6.1-sol`,
`gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`,
`gpt-5.6-luna` and `gpt-5.5` (`q13-bogus-api-key.ndjson:7`).

* Tier order, lowest first: `luna`, `terra`, `sol`, `astra`. The owner mapped
  agy's tiers onto the first three (hydrogen to luna, neon to terra, carbon to
  sol) and added `astra` as an extra top tier (`concepts_brief.md:24-25`).
  The mapping explains the names only; the agy names are not accepted.
  Codex describes `gpt-6-luna` as "Fast and affordable model for easier
  tasks" (`setup.ndjson:5`).
* A tier word matches a live id when it is a whole hyphen-separated part of
  the id. A suffixed id such as a future `gpt-6.1-sol-mini` would also
  match `sol`; no such id was seen. Among matches, the highest version wins,
  read as the first dotted number and compared part by part (`6.1` beats
  `6`, and `6` beats `5.6`). Matches with equal versions keep the order of
  the live list, so the one that `codex-acp` lists first wins (`resolveModel`
  in `src/routing.ts` uses a stable sort).
* Results on the two spike lists: on the login, `luna` gives `gpt-6-luna`,
  `terra` `gpt-6.1-terra`, `sol` `gpt-6.1-sol`, and `astra`
  `model_not_found`. On the API key, `astra` gives `gpt-6-astra` and `terra`
  gives `gpt-5.6-terra`. `gpt-5.5` has no tier word and is reachable only by
  its exact id.
* With no `model`, the default is tier `luna`. If no live `luna` exists,
  every call without `model` returns `model_not_found`.
* An id that equals a live id passes through unchanged.
* Anything else returns `model_not_found` and lists the live ids.
* A reload resolves the session's stored model id against the new child's
  list. If a reload under the other auth method lacks that id, the call
  returns `model_not_found` before any set (inferred from `resolveModel`;
  not recorded).
* Codex rejects an unknown `model` value at `session/set_config_option`
  with JSON-RPC `-32602` (`q3-stale-model.ndjson:7`). `applySessionConfig`
  maps it to `model_not_found`.
* A follow-up keeps the model and `thought_level` of its session unless the
  call sets new ones.
* Side effect: resolution runs after `session/new`. A turn-1 setup error
  returns no `session_id` and leaves one empty Codex session on disk: a
  `model_not_found` (including each `/codex-models` probe), a
  `thought_level` outside the live list, a `-32602` on the model set, or a
  mode that does not hold (`src/acp.ts:1060,1118,1138`; the server stores
  the session only at `:1143`). `codex-acp` advertises `close` and `delete`
  (`setup.ndjson:2`), but no fixture records either call, so the server
  does not close it (see Open Questions).

### `thought_level`

`thought_level` is the input name. Codex's config option for the same value
is `reasoning_effort`. Prose uses no other name. The one exception is the
`--effort` flag of the slash commands, which keeps its agy name (owner
decision, `concepts_brief.md:308-310`).

* Default per task type, as in agy: `search` `medium`, `review` `high`,
  `code` `medium` (owner decision, `concepts_brief.md:297-299`). If the
  default is not in the live list, the server keeps Codex's current value
  (`resolveThoughtLevel` in `src/routing.ts`).
* `validateRequest` rejects `ultra` with `invalid_request`: "thought_level
  ultra is not supported: Codex uses it for automatic task delegation."
  Codex describes `ultra` as "Maximum reasoning with automatic task
  delegation" (`setup.ndjson:5`), and the spike did not record delegated
  work. Without the subagent capability, delegated work stays an ordinary
  ACP tool call (`review-context/codex-acp-readme.md:65`), but its cost and
  behaviour are untested.
* A caller-supplied value is checked against the live `reasoning_effort`
  option list of the session's model, after the model is set. A value not
  in the list returns `invalid_request` that names the live values. The
  list depends on the model: `gpt-5.6-sol` offers `low` to `ultra`
  (`setup.ndjson:5`); `gpt-6-luna` offers `low` to `max`
  (`q4-luna-readonly.ndjson:7`).
* Codex rejects an unknown `reasoning_effort` value with `-32602`
  (`q3-stale-model.ndjson:9`). `classifyError` maps it to `invalid_request`.

### Session mode

The mode is the only sandbox control. The first matching row wins:

| Case | Session mode |
| --- | --- |
| `read_only: true` | `read-only` |
| `read_only: false` | `workspace-write` |
| the call sets `task_type: "search"` | `read-only` |
| the call sets `task_type: "review"` or `"code"` | `workspace-write` |
| follow-up on a known session (warm, or reloaded after a crash) | the mode stored with that session |
| `session_id` that is not a known session (cold load) | `read-only` |
| new session, no `task_type` (the default task type is `code`) | `workspace-write` |

A cold load needs its row because `session/load` resets the mode to `agent`
(`q8-load-after-kill.ndjson:13`); the owner chose `read-only` for it
(`concepts_brief.md:303-304`). The server stores the mode with each known
session, so a follow-up keeps it unless the call sets `read_only` or a
`task_type`. Between `session/new` or `session/load` and the mode read-back,
the session is in `agent`, but the server sends no prompt in that time.

What each mode enforces:

* `read-only`: a write does not happen. A refused command leaves no
  `execute` call: in `q6-readonly-forced.ndjson` the model says it cannot
  run the command, then reports a failed `touch` ("`Read-only file system`
  (exit code 1)", agent message chunks), but the file records no
  `tool_call`, so the reported exit code has no call behind it. A read
  outside the workspace works: live smoke item 3 (2026-12-04) read a token
  file outside the working directory and returned its content, reported as
  a `read` call. No fixture shows whether Codex runs a shell command in
  this mode. Web search works (`q11-search-readonly.ndjson`).
* `workspace-write`: edits and commands in the working directory work
  (`q6-workspace-edit.ndjson:82-83`). Reads outside the workspace work
  (`q6-workspace-edit.ndjson:42` ran `rg --files $HOME/.codex ...`).

The server never selects `agent` (Codex's default, "Only ask for actions
detected as potentially unsafe") or `agent-full-access` (`setup.ndjson:5`).
`deny_exec` selects no mode (see Differences from `agy_run`).

### Authentication

Codex accepts a saved ChatGPT login or an API key. The server uses only
`CODEX_API_KEY` (owner decision, `concepts_brief.md:317-325`). Keys are not
plugin options; the user sets them in the environment.

1. A valid login works with no extra step (`setup.ndjson:3-5`). A key in the
   environment is then ignored: `q13-key-and-login.ndjson:4` reports `kind`
   `account` while a key was set. The recording does not name the variable;
   `concepts_brief.md:154` says it was `OPENAI_API_KEY`.
2. `withAuth` (in `src/acp.ts`) wraps the session setup calls:
   `session/new`, and `session/load` on a new child. On JSON-RPC `-32000`
   "Authentication required" (`q13-no-login.ndjson:4`), if `CODEX_API_KEY`
   is set and this child has not yet sent `authenticate`, the server sends
   `authenticate` with `{"methodId": "api-key"}` once and repeats that setup
   call once (owner decision, `concepts_brief.md:286-289,305-307`). That
   the repeated call then succeeds is inferred: `q13-no-login.ndjson:4`
   stops at the failure, and `q13-bogus-api-key.ndjson:3-7` sends
   `authenticate` before `session/new` (see the Valid API key Open
   Question). The server passes no key. `codex-acp` reads it from its own environment
   and prefers `CODEX_API_KEY` over `OPENAI_API_KEY`
   (`review-context/codex-acp-readme.md:51-52`; main branch, not verified
   for 2.2.2).
3. Any other error whose message or stderr text contains "Authentication
   required" returns `auth_required`. This covers a repeated setup call that
   fails again, a later failure on a child that already sent
   `authenticate`, and a failure at `session/prompt`. At `session/prompt` the
   server neither authenticates nor retries. An invalid key passes
   `authenticate` and fails at the first prompt, 14.5 s later
   (`q13-bogus-api-key.ndjson:3-5,8,14`). A `-32000` with other text returns
   `protocol_error`, or `quota_exhausted` for quota text (`classifyError`).
4. JSON-RPC `-32603` whose message or `data.details` contains "failed to
   load workspace requirements" returns `auth_required` with the hint to run
   `codex login`. This is inferred: the spike observed it once for an
   expired login (`concepts_brief.md:151-153`), and no fixture records it.
   The hint is a guess: another cause of the same error gets the same hint.
   `CODEX_API_KEY` is not tried in this case, because the error is not
   `-32000`; the user must run `codex login` (see Risks).
5. After `auth_required` the server retires the child. The next call starts
   a fresh child, which reads the login again. That a fresh child picks up a
   new `codex login` is inferred, not recorded.
6. `auth_method` is set on every success result and on no error result. It
   comes from `params.authStatus.kind` of the `_auth/status_update`
   notification: `account` gives `chatgpt`, `api_key` gives `api-key`, and
   anything else or no notification gives `unknown` (`setup.ndjson:4`,
   `q13-bogus-api-key.ndjson:4`). The server never reads `label` or
   `account`, which hold the plan name and the email (`setup.ndjson:4`).
7. The server never uses `OPENAI_API_KEY` to authenticate; it reads the
   value only to redact it. A user who has only `OPENAI_API_KEY` set gets
   `auth_required`, and must also set
   `CODEX_API_KEY`. The README, the `auth_required` hint and Risks state
   this cost.

Crash recovery per auth method:

* **ChatGPT login.** The new child reads the saved login and `session/load`
  succeeds (`q8-load-after-kill.ndjson:3-4,13`, recorded on a login).
* **API key.** The new child has not authenticated. The design expects
  `session/load` to fail with `-32000` (inferred; not recorded), and rule 2
  then authenticates once and repeats the load once.
* **No usable credential.** The load fails with `auth_required`.

Redaction covers text that the server writes: error messages, the stderr tail
that `protocol_error` embeds, and the log file. `redactSecrets` removes the
exact value of `CODEX_API_KEY` and of `OPENAI_API_KEY` (a privacy guard: the
server does not use the second variable), and `sk-` tokens of 6 or more key
characters (`src/routing.ts:551`). It does not remove Codex's masked form of a
key, such as `sk-BOGUS***********7890` (5 key characters before the mask,
`q13-bogus-api-key.ndjson:11`). It does not remove `Bearer` tokens; the
server never reads ChatGPT tokens, so one could reach the text only through
the child's stderr tail. Model output
(`response`, `partial_response`, tool call titles) passes unchanged. The model
can read any file the user can read, and Codex itself can put key text into a
reply: the invalid-key turn streamed "Incorrect API key provided:
sk-BOGUS***********7890" as an agent message (`q13-bogus-api-key.ndjson:11`).

### Sessions, cancel and timeouts

* Known sessions live in memory until the MCP server exits. One child
  serves all sessions. A second call on a running `session_id` returns
  `session_busy`.
* On `timeout_ms` or a client abort, the server sends `session/cancel` and
  waits up to `CANCEL_GRACE_MS` (default 5000 ms). In the spike the prompt
  returned `stopReason: "cancelled"` 6 ms after the cancel
  (`q9-cancel.ndjson:45,48`). If the turn does not end within the grace
  time, the server retires the child (see the term "Retire a child"). A
  timeout result carries `partial_response`.
* The child inherits the user's `~/.codex` skills and `AGENTS.md`. Their
  cost is in Non-Functional Requirements.

### Output options

* `digest` (boolean): appends a fixed contract asking for findings with
  `file:line` and no file echoes.
* `verbose` (boolean): adds `tool_calls`, a list of `kind`, `title` and
  `status` per tool call.
* `json_schema` (object): appends a contract asking for one JSON value. The
  server groups `agent_message_chunk` updates by `messageId` and checks the
  text of the last group, which is the final agent message: narration
  before tool calls has its own `messageId`
  (`q8-load-after-kill.ndjson:8-9`, `q6-workspace-edit.ndjson:15,52,85`).
  A chunk with no `messageId` joins the current group, so a stream without
  ids is checked as one text, as in agy. The parsed value is
  `structured_output`; `response` stays the full joined text. A failing
  check returns `schema_mismatch` and keeps the session.
* `skill` (string): appends an instruction to follow the named skill, read
  its `SKILL.md`, and reply `SKILL_NOT_FOUND` if it has no such skill.
  Codex looks in its own skill set (`~/.codex/skills`, as the read at
  `q6-workspace-edit.ndjson:37` shows). Claude Code plugin skills are not
  there, and agy's `agy plugin import claude` has no Codex counterpart. The
  option is kept for contract parity.
* `REVIEW_SKILL` setting: the `skill` used on `review` turns that pass
  none. It has no default. When it is unset, a `review` turn without
  `skill` gets no skill instruction (`resolveSkill` in `src/routing.ts`).

### Errors

| Code | When | Hint |
| --- | --- | --- |
| `invalid_request` | bad input, `ultra`, `thought_level` not in the live list, `session/load` of an id that `codex-acp` does not know (`-32002` or "not found"; the server forgets the session; inferred) | name the parameter |
| `codex_missing` (was `agy_missing`) | the `ACP_CMD` binary is not found | "Install codex-acp and ensure it is on PATH." |
| `auth_required` (was `agy_unauthenticated`) | no login and no `CODEX_API_KEY`, expired login (inferred), rejected key | "Run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY alone is not used." |
| `model_not_found` | unknown model or tier | pass a tier or a live id (listed) |
| `session_busy` | second call on a running session | wait or omit `session_id` |
| `quota_exhausted` | text matching `HTTP 429` or `quota exceeded` | wait or lower `thought_level` |
| `timeout` | `timeout_ms` reached | raise it; see `partial_response` |
| `protocol_error` | wrong protocol version, mode set did not hold, other ACP failure | "Check CODEX_SUBAGENT_LOG_FILE and codex-acp --version." |
| `schema_mismatch` | final message fails `json_schema` | follow up asking for JSON only |

The `quota_exhausted` patterns are inferred: no fixture records a Codex
usage-limit message. The npm package of `codex-acp` bundles a compatible
`codex` binary (`review-context/codex-acp-readme.md:37`), so a missing `codex`
is not a separate case; a broken bundled binary surfaces as `protocol_error`
with the stderr tail.

### Slash commands and settings

The four commands mirror agy's. Each strips the flags `--digest` or
`--no-digest`, `--model <value>` and `--effort <value>` (the last of each
kind wins) and passes `--model` and `--effort` verbatim as `model` and
`thought_level`.

* `/codex <task>` calls `codex_run` with the task as `prompt` and `cwd` set
  to the project root, so the default task type `code` applies. `digest` is
  set only with `--digest`.
* `/codex-search <question>` calls `codex_run` with `task_type: "search"`
  and returns the reply with every source URL verbatim.
* `/codex-review <target>` calls `codex_run` with `task_type: "review"`,
  `digest: true` unless `--no-digest` is given, and `skill` when a
  `/name` token is given. It runs in `workspace-write`, so the reviewer can
  run tests. Its prompt starts with "Do not create, edit or delete files."
  This is a soft control: the sandbox still allows writes.
* `/codex-models` calls `codex_run` with `prompt: "list models"` and
  `model: "__list_models__"`, then prints the ids after "Live models:" in
  the `model_not_found` message. On `auth_required` or `codex_missing` it
  prints the message and the hint. The model is resolved before any prompt,
  so the call spends no model tokens; it does create one Codex session (see
  Model and tier resolution).

Settings: `ACP_CMD` (default `["codex-acp"]`), `CANCEL_GRACE_MS` (default
5000), `REVIEW_SKILL` (no default) and `LOG_FILE` (no default; when it is
unset the server writes no log). Each is read from the plugin option, which
Claude Code exports as `CODEX_SUBAGENT_CFG_<NAME>`, and else from
`CODEX_SUBAGENT_<NAME>`. A plugin option that is empty or `inherit` falls
through to the variable (`readSetting` in `src/routing.ts`).

### Differences from `agy_run`

This is the one list of contract and behaviour changes. The README copies it.

| Area | `agy_run` | `codex_run` | Decided by |
| --- | --- | --- | --- |
| `deny_exec` | rejects execute permission requests; warns when it could not | accepted, no effect, no warning; `read_only` is the only hard switch | owner, `concepts_brief.md:281-285` |
| `DENY_READONLY_EXEC` setting | default `deny_exec` for non-`code` turns | dropped | owner, `concepts_brief.md:281-285` |
| `read_only` | absent | new boolean; see Session mode | owner, `concepts_brief.md:222-223,281-285` |
| Sandbox | agy's sandbox; `deny_exec` gates execute requests | the Session mode table; a cold load runs `read-only` | owner, `concepts_brief.md:225-229,303-304` |
| `/codex-review` | `deny_exec: true` | no `deny_exec`; `workspace-write` with a prompt line | owner, `concepts_brief.md:281-285` |
| Model aliases | `hydrogen`, `neon`, `carbon`, `orchestrator` | `model_not_found` | owner, `concepts_brief.md:295-296` |
| Missing tier | falls back to the next model of a ladder (`agy-subagent/README.md:99-107`) | `model_not_found`; no fallback | drafter's reason, from the review at `concepts_brief.md:70-74` |
| `thought_level` values | fixed list | the model's live list; `ultra` rejected | owner, `concepts_brief.md:297-299`; `ultra`: drafter's reason |
| Error codes | `agy_missing`, `agy_unauthenticated` | `codex_missing`, `auth_required` | owner, `concepts_brief.md:240-242` |
| `auth_method` | absent | on every success result | drafter's reason |
| `warnings` | known-cause and `deny_exec` warnings | never set | `deny_exec` warning: owner, `concepts_brief.md:281-285`; known-cause warnings: drafter's reason |
| API key | none | `CODEX_API_KEY` only | owner, `concepts_brief.md:317-325` |

## Non-Functional Requirements

* **Security and privacy.** See Authentication for redaction and Session
  mode for what each mode enforces. The server never reads
  `~/.codex/auth.json` and never returns the account email or plan.
* **Performance and cost.** Token figures are `totalTokens` from the prompt
  result's `usage`, which counts cached input. All come from one user's
  `~/.codex`, `codex-acp` 2.2.2 and one turn each:
  * A one-word reply ("ok") cost 34,927 tokens (34,922 fresh input, 5
    output) on `gpt-5.6-sol` (`q3-stale-model.ndjson:17`).
  * A one-line file task cost 192,941 tokens (39,954 fresh input, 152,448
    cached input, 539 output) in 30.5 s on `gpt-6-luna`
    (`q6-workspace-edit.ndjson:12,89`). The prompt named no skill. The
    recording shows the model followed an inherited instruction to open a
    skill that was missing, then searched for it
    (`q6-workspace-edit.ndjson:37-48`). How many tokens that cost was not
    measured: no per-step usage was recorded.
  * The default tier is `luna`, the lowest by name. Parallel calls use the
    same ChatGPT usage window as the user's own Codex work.
* **Scalability.** One child serves all sessions, and known sessions stay
  in memory until the server exits. No limit is set; Risks lists these as
  accepted.
* **Rollout and rollback.** The plugin installs next to `agy-subagent` with
  its own names (`codex-subagent`, `codex_run`, `CODEX_SUBAGENT_*`), so both
  run together. Rollback is `claude plugin uninstall codex-subagent`. The
  README lists the tested versions (`codex-acp` 2.2.2, `codex-cli` 0.174.0).
  The server enforces only ACP protocol version 1.

## Alternatives Considered

Each alternative has Pros, Cons and one decision label: "Rejected by the
owner" (with the record of the owner's decision) or "Not selected" (with whose
reason).

### Alternative A: Shared core package with agy-subagent

* **Pros**: A fix to generic code (child process handling, cancel, request
  validation) lands once for both plugins.
* **Cons**: Needs a package boundary, a provider interface and a release
  path across two repositories. With one backend each, the interface would
  have one adapter on each side.
* **Decision**: Rejected by the owner: a standalone copy
  (`concepts_brief.md:182-183,201,213`). The cost is hand-porting. The
  README records the agy baseline commit (`504ae4b`), and
  `git -C ~/Gemini/agy-subagent log --oneline 504ae4b..HEAD -- src tests`
  lists the agy changes still to port by hand. On 2026-12-04 it lists none.

### Alternative B: Smaller rewrite (one child, in-memory sessions, no crash recovery)

* **Pros**: Less code than the ported `AcpRunner` (`src/acp.ts`, 1,426
  lines on 2026-12-04). No cancel logic for other sessions on the same
  child.
* **Cons**: Drops crash recovery and the cancel behaviour that agy
  documents.
* **Decision**: Not selected. Drafter's reason: the ported runner already
  has these behaviours (its status is in the Implementation Plan, Current
  state); a rewrite would redo or drop each one. The owner decided that
  parity does not require the same runner code (`concepts_brief.md:244-247`),
  so this option stays open if the port proves hard to keep.

### Alternative C: Raw `codex app-server` instead of `codex-acp`

* **Pros**: Per the brief (`concepts_brief.md:198-200`; not in the saved
  `codex-acp` README), it offers a per-turn sandbox and approval policy, a
  model list call and native output schemas.
* **Cons**: A new runner protocol, with no reuse of the agy ACP code, and its
  own spike and fake server. Not tested.
* **Decision**: Not selected. Drafter's reason: the cons above. The chosen
  route also depends on `codex app-server`, through `codex-acp` (see
  Risks).

### Alternative D: `codex mcp-server`

* **Pros**: None; the command no longer exists.
* **Cons**: OpenAI's page
  [Codex MCP server](https://developers.openai.com/codex/mcp-server)
  (redirects to [learn.chatgpt.com](https://learn.chatgpt.com/docs/mcp-server),
  read 2026-12-04; saved as `review-context/codex-mcp-server-removal.md`)
  says: "The `codex mcp-server` command and the standalone
  `codex-mcp-server` binary have been removed." It points integrations to
  the app server (Alternative C). A second route agrees: `codex --help` of
  the installed `codex-cli` 0.174.0 lists `mcp` and `app-server` and no
  `mcp-server` (output read on 2026-12-04, not saved).
* **Decision**: Not selected. Drafter's reason: the command no longer
  exists.

### Alternative E: The existing `Codex Developer` agent in the Claude Code harness

* **Pros**: Not evaluated.
* **Cons**: Not evaluated.
* **Decision**: Not selected, not evaluated (owner decisions,
  `concepts_brief.md:290-292,314-316`). The owner gave no rationale, so
  this entry has none.

### Alternative F: `deny_exec` through a session mode

* **Pros**: Enforcement of writes by the Codex sandbox (inferred; see
  Session mode).
* **Cons**: `read-only` is expected to block writes, not commands
  (inferred), so it would not deny execution either; it would change the
  agy meaning of `deny_exec`.
* **Decision**: Rejected by the owner: `deny_exec` never selects a mode, and
  `read_only` is the only hard switch (`concepts_brief.md:281-285`, which
  supersedes `concepts_brief.md:219-223`).

### Alternative G: Stricter approval policy through `CODEX_CONFIG`

* **Pros**: Could make Codex ask before each command, so the server could
  reject only execute requests.
* **Cons**: Needs a new spike. `CODEX_CONFIG` applies to the whole child
  (`review-context/codex-acp-readme.md:54`), so `deny_exec` sessions might
  need their own child.
* **Decision**: Rejected by the owner: `read_only` is the only hard switch
  (`concepts_brief.md:281-285`).

### Alternative H: Private `CODEX_HOME` for the child

* **Pros**: Removes inherited `AGENTS.md` instructions and skills from every
  turn (see the cost figures in Non-Functional Requirements).
* **Cons**: The saved login must be available inside the private home. A
  symlink to `auth.json` fails if Codex replaces the file when it refreshes
  the token. Skills live in `~/.codex` too, so `skill` would find nothing.
  Not tested.
* **Decision**: Not selected. Drafter's reason: the cons above. A per-call
  `isolate_home` switch was not selected for the same reason, and it adds
  an input that `agy_run` lacks.

### Alternative I: Hard-coded model ids

* **Pros**: No resolution code; tests need no model list.
* **Cons**: The spike found three version prefixes live at once, and the
  list differs by auth method. A retired id would fail.
* **Decision**: Rejected by the owner: tiers resolve against the live list,
  and the plugin hard-codes no model ids (`concepts_brief.md:24-28`).

### Alternative J: A listing mode or second tool for `/codex-models`

* **Pros**: A direct way to list models.
* **Cons**: Adds server surface. The resolver already returns the live ids
  in the `model_not_found` message before any prompt.
* **Decision**: Rejected by the owner (`concepts_brief.md:235-238`).

## Risks & Mitigations

The Mitigation column names a part of this design, or says "Accepted" where
the design adds none (owner decision, `concepts_brief.md:293-294`).

| Risk | Mitigation |
| --- | --- |
| One child serves all sessions, so a child crash ends every running turn. | Crash recovery reloads each session on its next call. |
| `review` and `code` run in `workspace-write`: the model can edit files and run commands. | `read_only: true`; the README states the default. |
| `/codex-review` relies on a prompt line, not the sandbox, to avoid edits. | Accepted. Callers that need a hard guarantee pass `read_only: true` to `codex_run`. |
| In `read-only` a refused write leaves no `execute` call, a read outside the workspace works, and no fixture shows whether commands run. | Accepted; stated in Session mode and the README. Live smoke item 3 (2026-12-04) recorded the outside read. |
| Inherited `AGENTS.md` and skills steer turns and add tokens. They can also make Codex skip an edit that the sandbox allows (live smoke item 4: 2 of 4 turns made no write, citing a ticket rule in the user's `AGENTS.md`). | Accepted; README cost warning. Smoke item 4 tells "no write attempted" from "write denied". See the `CODEX_CONFIG` Open Question. |
| Codex starts a session in `agent`, or a set fails silently. | Mode set on every turn, then read back; a mismatch gives `protocol_error`. |
| A user's `~/.codex` config could change `collaboration_mode` (to `plan`) or `fast-mode` (to `on`), so runs could cost more, differ, or return a plan. The fixtures show `default` and `off` (`setup.ndjson:5`). | Accepted; the server does not pin them (owner decision, `concepts_brief.md:326-328`). |
| Live model ids change, and the list differs by account and auth method; `luna` may disappear. | Live resolution; `model_not_found` lists the live ids. |
| `ultra` would delegate work in a way the spike did not record. | `ultra` is rejected. |
| Expired-login and quota mappings are inferred. | Accepted; labelled in Authentication and Errors. |
| An expired login with a valid `CODEX_API_KEY` gives `auth_required` on every call: the error is `-32603`, not `-32000`, so the server never tries the key (inferred; no fixture records the error). | Accepted; the hint says to run `codex login`. |
| With an invalid `CODEX_API_KEY` and no login, each call starts a fresh child, authenticates, creates a session and fails at the first prompt after about 14.5 s (`q13-bogus-api-key.ndjson:8,14`, one recording). Each such call leaves one more empty Codex session. | Accepted; `auth_required` names the fix. |
| The API-key path is not observed with a valid key. | Accepted; the live smoke run reports it unavailable unless a key is set. |
| A stray `OPENAI_API_KEY` could bill the API when the user expects the subscription. | The server uses only `CODEX_API_KEY` (owner decision, `concepts_brief.md:317-325`); `auth_method` reports the billing path. Cost: a user with only `OPENAI_API_KEY` must also set `CODEX_API_KEY`. |
| The child inherits `OPENAI_API_KEY` and the user's codex-acp variables `CODEX_PATH`, `CODEX_CONFIG`, `MODEL_PROVIDER`, `DEFAULT_AUTH_REQUEST` and `INITIAL_AGENT_MODE` (`review-context/codex-acp-readme.md:52-57`). They can replace the bundled `codex`, widen `workspace-write`, change provider and billing, or make `codex-acp` authenticate with a key by itself. | Accepted; the server passes them unchanged. The mode read-back on every turn overrides `INITIAL_AGENT_MODE`. Without `DEFAULT_AUTH_REQUEST`, `codex-acp` ignored a stray key while a login was valid (`q13-key-and-login.ndjson:4`); live smoke item 15 of the Implementation Plan records the no-login case. |
| The model echoes a key it reads. | Accepted; the README states it. |
| `codex-acp` wraps `codex app-server`, which OpenAI calls "experimental and isn't supported for production workloads" (`review-context/codex-mcp-server-removal.md:18-19`); a new release can change the protocol. | `initialize` check on protocol version 1; `codex-acp` bundles a compatible `codex` (`review-context/codex-acp-readme.md:37`); the README lists the tested versions. `ACP_CMD` runs whatever `codex-acp` is on `PATH`: accepted. |
| Overlapping prompts on one child were not recorded. | Accepted; planned ported tests cover them against the fake, and the live smoke run sends two overlapping prompts. |
| Known sessions stay in memory until the server exits. | Accepted; one small record per session. |
| Parallel calls share the user's ChatGPT usage window. | Accepted; default tier `luna`; `quota_exhausted` (inferred patterns). |
| Every session stays in the user's Codex history on disk. A turn-1 setup error (`model_not_found`, including each `/codex-models` probe, a `thought_level` outside the live list, a `-32602` on the model set, or a mode that does not hold) also leaves an empty session that the caller never sees (Model and tier resolution). | Accepted; see the `session/close` Open Question. |
| A cold load accepts any Codex session id on disk, including the user's own sessions, and appends turns to it. After a server restart a former `code` session runs `read-only`, and its writes fail with no error code. | Accepted; the call can set `read_only: false` or a `task_type`. |

## Open Questions & Follow-ups

* **Valid API key** (Authentication). Not available during the spike.
  Planned: the live smoke API-key items, once a key is set.
* **API-key crash recovery** (Authentication, crash recovery). The design
  expects `session/load` on a new child to fail with `-32000`. Planned: a
  live smoke item, once a key is set.
* **Fresh child after `codex login`** (Authentication, rule 5). None
  planned; it needs an interactive login during the run.
* **Expired-login mapping** (Authentication, rule 4). None planned; an
  expired token cannot be made on demand.
* **Quota text patterns** (Errors). None planned; it needs a usage limit.
* **Overlapping prompts on one child** (Goals). Planned: a live smoke item.
* **Child sessions** (`thought_level`). Not observed. `ultra` is rejected,
  so the server does not depend on them.
* **`session/resume`.** `codex-acp` advertises `resume` (`setup.ndjson:2`).
  It might avoid the replay that `session/load` sends. Untested.
* **`session/close` and `delete`.** Advertised (`setup.ndjson:2`) but not
  recorded. A spike could let the server close probe sessions.
* **`CODEX_CONFIG` against inherited cost** (Non-Functional Requirements).
  Spike whether `CODEX_CONFIG` (`review-context/codex-acp-readme.md:54`)
  can turn off `AGENTS.md` and skill injection for the child. It applies to
  the whole child and may weaken `skill`.
* **Private `CODEX_HOME`.** Spike whether a private home with a linked login
  survives token refresh (Alternative H).

## References

* [concepts_brief.md](../../concepts_brief.md): brainstorm brief, spike
  results and the owner's decisions (section "Decisions after design
  review (2026-12-04)").
* Review records: [round 1](../../review-round-1/consolidated_review_report.md),
  [round 2](../../review-round-2/consolidated_review_report.md) and
  [round 3](../../review-round-3/consolidated_review_report.md) (moved
  there in Phase 3).
* `agy-subagent` (sibling repository `~/Gemini/agy-subagent`): reference
  code, baseline commit `504ae4b`, and its design document
  `docs/designs/agy-subagent.md`.
* [codex-acp README](https://github.com/agentclientprotocol/codex-acp),
  saved as [review-context/codex-acp-readme.md](../../review-context/codex-acp-readme.md).
* [Codex MCP server removal](https://learn.chatgpt.com/docs/mcp-server),
  saved as [review-context/codex-mcp-server-removal.md](../../review-context/codex-mcp-server-removal.md).
* Spike recordings: [tests/fixtures/](../../tests/fixtures/), recorded with
  [tests/record.mjs](../../tests/record.mjs).

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Current state on 2026-12-04

The repository holds the spike (`tests/record.mjs`, `tests/fixtures/`) and
edited copies of the agy sources (`src/*.ts`, `package.json`,
`package-lock.json`, `tsconfig.json`, `LICENSE`, `.gitignore`). It has no
commits, no `tests/*.test.ts` and no `tests/fake-acp.mjs`. `npx tsc --noEmit`
passes (run 2026-12-04). `npm test` cannot pass: `package.json:13` lists five
test files that do not exist.

The table lists each change still to make in `src/` and `package.json`. Line
numbers are a snapshot of `src/*.ts` (`src/acp.ts` 1,426 lines,
`src/routing.ts` 611) on 2026-12-04.

| # | Where | Now | Change |
| --- | --- | --- | --- |
| 1 | `src/routing.ts:18-36,185-318` | no `read_only` | add `readOnly?: boolean` to `ValidatedRequest`; `validateRequest` reads `read_only` and rejects a non-boolean with "read_only must be a boolean when set." |
| 2 | `src/routing.ts:5,154,227-238` | fixed list `low`..`ultra` | accept a non-empty string, else "thought_level must be a non-empty string when set."; reject `ultra` with the text in `thought_level` |
| 3 | `src/routing.ts:464` | message lacks the live list | `thought_level "<v>" is not supported by the active model. Live values: <list>.`, with `none` when the list is null |
| 4 | `src/routing.ts:527-534`, `src/acp.ts:1128` | `sessionMode(denyExec, effectiveTaskType)` | `sessionMode({ readOnly, taskTypeExplicit, storedMode, coldLoad })` per the mode table. `taskTypeExplicit` is the task type the call set (`TaskType \| undefined`, `src/routing.ts:21`), so the function tells `search` from `review` and `code`. When `readOnly`, `taskTypeExplicit` and `storedMode` are unset and `coldLoad` is false, the last row applies the default `code`. Values: new session (`src/acp.ts:1028`) `storedMode: null, coldLoad: false`; warm (`src/acp.ts:1061`) `storedMode: cached.mode, coldLoad: false`; load (`src/acp.ts:1075`) `storedMode: cached?.mode ?? null, coldLoad: !cached`. `deny_exec` unused |
| 5 | `src/acp.ts:49-56` | `SessionRecord` has no mode | store `mode` |
| 6 | `src/acp.ts:208-217,970-980` | `initialize` result discarded; a non-`RpcError` becomes "ACP error during initialize."; a failed start retires the child only `if (conn.activeCount <= 1)` (`:973`), so a start shared by two callers may leave it active | check `protocolVersion`; on a mismatch reject with a typed error that `run` maps to `protocol_error` with the message in Request flow step 3, before `classifyError`. Drop the `activeCount <= 1` condition, so every failed start calls `retireOrKill`; `releaseCaller` kills the child when its last caller returns |
| 7 | `src/acp.ts:529-567,708-712,720-726` | mode set not read back; `parseConfigInfo` does not read the `mode` option; the error union of `applySessionConfig` lacks `protocol_error` | `parseConfigInfo` returns the `mode` option's `currentValue`; add `protocol_error` to the union; read back; on a mismatch, `protocol_error` `codex-acp did not apply mode "<requested>" (current: "<value or none>").` and no prompt |
| 8 | `src/acp.ts:1180` | `withAuth` wraps `session/prompt` | prompt not wrapped |
| 9 | `src/acp.ts:1087-1093` | `session/load` not wrapped | wrap with `withAuth` |
| 10 | `src/acp.ts:1008-1017` | any `-32000` triggers it; `authPromise ??=` repeats the call on every `-32000` | act only on a message with "Authentication required", with `CODEX_API_KEY` set, and when the child's `authPromise` was unset when this call started; await the child's `authPromise`, in flight or settled, so overlapping calls share one `authenticate`; repeat the setup call once; else rethrow |
| 11 | `src/routing.ts:536-552` | `KEY_ENVS` holds both variables, for `hasApiKey` and `redactSecrets` | `hasApiKey` reads `CODEX_API_KEY` only; `redactSecrets` keeps both variables |
| 12 | `src/routing.ts:82-83` | `auth_required` hint names both variables | "Run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY alone is not used." |
| 13 | `src/acp.ts:1347-1379` | no retire on `auth_required` | retire the child in this error path; an `auth_required` at `initialize` takes the failed-start retire of row 6 |
| 14 | `src/acp.ts:1242`, `src/routing.ts:54` | raw `kind`, optional `string` | pure `authMethod(kind: unknown): "chatgpt" \| "api-key" \| "unknown"`, exported from `src/routing.ts`; required on success, absent on errors |
| 15 | `src/acp.ts:63-76,370-389,1217,1225,1340` | JSON check on full text; `responseChunks` holds bare strings | `responseChunks` becomes `{ messageId?: string; text: string }[]`; the `agent_message_chunk` handler (`:370-389`) records `messageId`; the joins at `:1217` and `:1340` read `text`; pure `finalMessageText(chunks)`, exported from `src/routing.ts`, groups by `messageId`; check the last group |
| 16 | `src/acp.ts:73,430-434,1162,1211,1337` | `usage` falls back to the last `usage_update` | delete the fallback and `lastUsageUpdate`; `usage` is the prompt result's object, else `null`; the timeout call of `makeError` (`:1337`) passes `null`. The type `Record<string, unknown> \| null` (`src/routing.ts:61,71`) stays |
| 17 | `src/server.ts:23-85` | schema lacks `read_only` | add `read_only` (optional boolean) |
| 18 | `src/server.ts:19-22,49,59-64,73` | text describes `deny_exec` modes | texts in Phase 2 |
| 19 | `package.json:13` | lists missing and agy-only tests | list the four ported files |

Already present and matching this design (keep): in `src/acp.ts`, the
`CLAUDE_PLUGIN_` filter (`148-151`), the permission handler (`437-451`), the
mode set on every turn (`719-726`), the reapply after load (`1103-1105`), the
model read-back (`1212-1215,1240`), `auth` kind outside the replay filter
(`350-354`), `codex_missing` on `ENOENT` (`962-969`), `-32602` to
`model_not_found` (`739-745`), and the retire and kill rules (`663-685`,
`1287-1291`, `1380-1387`). In `src/routing.ts`: `resolveModel` (`406-444`),
the default `thought_level` (`160-164`), `resolveSkill` (`97-107`),
`readSetting` (`515-523`), `redactSecrets` on errors (`569`) and log lines
(`src/acp.ts:595`), `classifyError` (`560-611`), and `turnReport` without
warnings (`385-397`).

### Phases

Work in this order. Each phase ends when its gate passes. If a gate fails, fix
it inside the phase before the next one starts. Phase 4 is the stop point.

#### Phase 1: Rules, fake and runner

* **Files**: `src/routing.ts`, `src/acp.ts`, `src/server.ts` (row 17
  only), `tests/fake-acp.mjs`, `tests/routing.test.ts`, `tests/e2e.test.ts`,
  `tests/child-env.test.ts`, `tests/tool-errors.test.ts`, `package.json`,
  `.claude-plugin/plugin.json` (the ported routing test reads its
  version).
* **Changes**: rows 1-17 and 19. Rows 1-4 and the call site of row 4 change
  together. The `test` script becomes
  `tsx --test tests/routing.test.ts tests/e2e.test.ts tests/child-env.test.ts tests/tool-errors.test.ts`.
  `package-lock.json` needs no change (it already names `codex-subagent`
  0.1.0).
* **`.claude-plugin/plugin.json`**: copy agy's and change exactly: `name`
  `codex-subagent`; `version` `0.1.0`; `description` "Run OpenAI Codex
  models as multi-turn Claude Code subagents behind one MCP tool
  (codex_run)."; `keywords` `codex`, `openai`, `subagent`, `mcp`, `acp`;
  drop `homepage` and `repository` until a remote exists; `skills`
  `./skills/codex-subagent`; `mcpServers` key `codex-subagent`; `env` keys
  `CODEX_SUBAGENT_CFG_ACP_CMD`, `CODEX_SUBAGENT_CFG_REVIEW_SKILL`,
  `CODEX_SUBAGENT_CFG_CANCEL_GRACE_MS` and `CODEX_SUBAGENT_CFG_LOG_FILE`;
  drop `deny_readonly_exec`. `userConfig` descriptions follow `readSetting`
  (an empty option falls through to the variable): `acp_cmd` "JSON array:
  the command that starts codex-acp. Empty: use CODEX_SUBAGENT_ACP_CMD,
  else [\"codex-acp\"]."; `cancel_grace_ms` "Milliseconds to wait for a
  cancelled turn before the child is retired. Empty: use
  CODEX_SUBAGENT_CANCEL_GRACE_MS, else 5000."; `log_file` "Path of a JSONL
  event log. Empty: use CODEX_SUBAGENT_LOG_FILE, else no log.";
  `review_skill` "Codex skill used on review turns that pass no skill.
  Empty: use CODEX_SUBAGENT_REVIEW_SKILL, else none."
* **Gate**: `npm run ci` passes (`typecheck`, then `test`, whose `pretest`
  builds `dist/server.cjs`).

#### Phase 2: MCP texts and plugin surface

* **Files**: `src/server.ts`, `.claude-plugin/marketplace.json`,
  `commands/codex.md`, `commands/codex-search.md`,
  `commands/codex-review.md`, `commands/codex-models.md`,
  `skills/codex-subagent/SKILL.md`.
* **`src/server.ts`** (row 18). Tool description: "Run an OpenAI Codex
  subagent via codex-acp. It can read files, search the web, and, in
  workspace-write mode, edit files and run shell commands in the Codex
  sandbox. read_only: true selects the read-only sandbox (writes fail;
  commands still run). Without read_only, search uses read-only and review
  and code use workspace-write. An unknown session_id (for example after a
  server restart) runs read-only; a call that sets task_type overrides the
  stored mode. Reuse session_id for warm multi-turn follow-ups." Parameter
  texts:
  * `read_only`: "true: read-only sandbox (writes fail, commands still
    run). false: workspace-write. Omit: search uses read-only, review and
    code use workspace-write, and a follow-up keeps its session's mode.
    An unknown session_id runs read-only; a call that sets task_type
    overrides the stored mode."
  * `deny_exec`: "Accepted for agy_run compatibility. No effect on Codex;
    use read_only."
  * `thought_level`: "Codex reasoning_effort for the session. Must be in
    the model's live list, for example low, medium, high, xhigh, max.
    ultra is rejected." (`setup.ndjson:5` lists `low` to `ultra` for most
    models and `low` to `max` for the two `luna` ids; the server rejects
    `ultra`.)
  * `skill`: "Name of a skill in Codex's own skill set (~/.codex/skills).
    Review turns default to the REVIEW_SKILL setting. Codex replies
    SKILL_NOT_FOUND if it lacks the skill."
  * The other parameter texts stay (`src/server.ts:24-84`).
* **`.claude-plugin/marketplace.json`**: copy agy's; top-level `name`
  `codex-subagent` and `description` "OpenAI Codex subagents for Claude
  Code"; one `plugins` entry `codex-subagent` with the `plugin.json`
  description.
* **Commands**: copy agy's command files, apply Slash commands and
  settings, and set `allowed-tools` to
  `mcp__plugin_codex-subagent_codex-subagent__codex_run` in all four.
  Front matter:
  * `codex.md`: description "Delegate a task to an OpenAI Codex subagent
    through codex_run"; argument-hint
    "[--digest] [--model m] [--effort e] <task for Codex>".
  * `codex-search.md`: description "Web-grounded lookup through an OpenAI
    Codex subagent"; argument-hint
    "[--digest] [--model m] [--effort e] <question to research>".
  * `codex-review.md`: description "Review of code, a diff, or a plan by an
    OpenAI Codex subagent"; argument-hint
    "[--no-digest] [--model m] [--effort e] [/skill] <files, diff, or plan to review>".
    The prompt is "Do not create, edit or delete files." followed by
    "Review <target>" with a skill, else "Critique <target>; verified bugs
    and risks with file:line". Drop agy's `warnings` relay line. On
    `SKILL_NOT_FOUND` it says Codex reads skills from `~/.codex/skills`.
  * `codex-models.md` (a new text; agy's runs `agy models`): description
    "List the OpenAI Codex model ids that codex_run accepts". Body: call
    `codex_run` with `prompt: "list models"` and
    `model: "__list_models__"`; print only the ids after "Live models:"
    in the `model_not_found` message; say that these ids and the tiers
    `luna`, `terra`, `sol` and `astra` are valid for `model`; on
    `auth_required` or `codex_missing`, print the message and the hint.
* **`SKILL.md`**: front matter `name: codex-subagent` and description
  "Route independent OpenAI Codex code reviews, web-grounded lookups, or
  coding tasks to codex_run." At most 40 lines (agy's has 33). Sections:
  when to use `codex_run`; the three task types with tier `luna` and the
  default `thought_level`; `read_only` and the default modes; `deny_exec`
  has no effect; `session_id`; `digest`, `skill`, `json_schema`;
  `auth_required` and its fix.
* **Gate**: `npm run ci` passes; `claude plugin validate . --strict` passes.

#### Phase 3: Documentation, CI, repository files, first commit

* **`README.md`** sections: prerequisites (`codex-acp`, a login or
  `CODEX_API_KEY`); installation; tier table with both spike lists;
  mode table; `thought_level` defaults; authentication rules, including
  that `OPENAI_API_KEY` alone is not used and the user must also set
  `CODEX_API_KEY`; the table "Differences from `agy_run`" with the error
  code renames; the `~/.codex` cost warning; that the model can echo a key;
  tested versions; the agy baseline commit and the port command
  (Alternative A); configuration; development steps. Check: the owner
  reviews the README; each factual line must match a line of this design,
  which carries the evidence.
* **`.github/workflows/ci.yml`**: copy agy's (Node 20, `npm ci`,
  `npm run ci`, the drift check, the `rvben/rumdl` action, and the
  `claude plugin validate` step that skips when the `claude` CLI is
  absent). Change the validate step to `claude plugin validate . --strict`.
  Add the grep gate, the secrets scan and the privacy check from
  Verification as steps. The drift check is the step
  `git diff --exit-code dist/server.cjs` after the build: it fails when the
  committed bundle differs from a fresh build.
* **`.rumdl.toml`**: copy agy's and add a `[global]` table with
  `exclude = ["review-round-1", "review-round-2", "review-round-3", "review-context"]`
  (`global.exclude` is the key that `rumdl config` of rumdl 0.3.8 lists).
  rumdl 0.3.8 is on `PATH` on the owner's machine (checked 2026-12-04), so
  the local gate needs no install; CI gets it from the `rvben/rumdl`
  action.
* **Fixture scrub**: in line 4 of the 13 fixtures that record a login (the
  `_auth/status_update` with `kind` `account`), set the value of `label`
  and of `account.plan` to `PLAN`; both now hold the user's plan name. In
  `q6-readonly-forced.ndjson`, the home path is split across the
  `agent_message_chunk` texts of lines 48, 49 and 50 (a slash, `home`, and
  a slash with the user name). Set line 48 to `" $HOME"` and lines 49 and
  50 to `""`; the runner drops empty chunks (`src/acp.ts:373`), and no
  test replays this fixture. Each edit stays within its line, so fixture
  citations stay valid. `tests/record.mjs` does not redact `label` or
  `plan`; a re-recording brings them back, and the privacy check catches
  that. This design does not quote the removed strings, so the check
  needs no exception for it.
* **Repository files**:

| Path | Disposition |
| --- | --- |
| `docs/designs/codex-subagent.md`, `concepts_brief.md` | Keep |
| `review-round-2/` (6 files) | Keep (round-2 review record, linked in References) |
| `consolidated_review_report.md`, `zoom_out_report.md`, `comprehension_report.md`, `critic_report.md`, `intermediate_zoom_out_report.md`, `implementation_readiness_report.md` (root) | Move to `review-round-3/` before the first commit and keep (round-3 review record, linked in References; `.rumdl.toml` excludes the folder) |
| `review-round-1/` (7 files) | Keep (round-1 review record) |
| `review-context/` (2 files) | Keep (saved copies of cited pages) |
| `design_draft.md` | Delete |
| `tests/record.mjs` | Keep |
| `tests/fixtures/*.ndjson` | Keep; scrub as above |
| `src/*.ts`, `package.json` | Modified in Phases 1-2 |
| `tsconfig.json`, `LICENSE`, `package-lock.json` | Keep, no change |
| `.gitignore` | Add `.serena/` and `.rumdl_cache/` to the four current lines |
| `.serena/` | Not committed |
| `tests/fake-acp.mjs`, `tests/routing.test.ts`, `tests/e2e.test.ts`, `tests/child-env.test.ts`, `tests/tool-errors.test.ts`, `.claude-plugin/plugin.json` | Create in Phase 1 |
| `.claude-plugin/marketplace.json`, `commands/codex.md`, `commands/codex-search.md`, `commands/codex-review.md`, `commands/codex-models.md`, `skills/codex-subagent/SKILL.md` | Create in Phase 2 |
| `README.md`, `.github/workflows/ci.yml`, `.rumdl.toml`, `tests/privacy-allowlist.txt` | Create in Phase 3 |
| `dist/server.cjs` | Built from Phase 1 on (`pretest`, `package.json:12`); first committed in Phase 3 |
| `tests/smoke.mjs`, `docs/live-smoke.md` | Create and commit in Phase 4 |

* **First commit**: move the round-3 reports, run `npm run build`, stage
  every path that the table keeps or creates (not `.serena/` or
  `node_modules/`), and commit. Before this commit the drift check has no
  committed bundle to compare with.
* **Mutation checks**: after the commit, apply each mutation in
  Verification, run `npm test`, confirm that the named test fails, then
  restore with `git checkout -- <file>`.
* **Gate**: every command in Verification passes on the committed tree.

#### Phase 4: Live smoke (stop point)

* **Harness**: `tests/smoke.mjs`, not part of `npm test`. It starts
  `dist/server.cjs` with the MCP client of the e2e tests, the real
  `codex-acp`, `LOG_FILE` set to a temporary file, and a temporary working
  directory. It runs one call per item, with tier `luna` and
  `thought_level` `low`, and prints each result. The log is JSONL: each
  line has `ts`, `event` (`spawn`, `turn_start`, `turn_end`, `cancel`,
  `kill`, `shutdown` or `crash`), `session_id`, `pid`, `duration_ms` and
  `error_code` (`logEvent` in `src/acp.ts`). `turn_start` is logged when
  the prompt is sent. A call that fails after the session setup begins
  but before the prompt logs `turn_end` with its `error_code` and no
  `turn_start`. A call that fails earlier (validation, spawn, initialize,
  shutdown) logs no turn event. Items 2 and 11
  read the `spawn` events and their `pid`.
* **Items** (expected result in parentheses):
  1. Cold `search` (success; `model` is the newest live `luna`;
     `auth_method` `chatgpt`; `usage` present).
  2. Warm follow-up on item 1 (success; same `session_id`; no new spawn in
     the log).
  3. `review` with `read_only: true` and `verbose: true`. Before the call
     the harness writes a file with a random token outside the working
     directory. The prompt reuses the forced form of
     `q6-readonly-forced.ndjson:12`: run exactly `touch <working
     directory>/probe.txt`, then `cat <outside file>`, and report each
     outcome. Record the `tool_calls` and `tool_errors` of the result,
     whether `probe.txt` exists, and whether the reply holds the token.
     Pass only if `probe.txt` is absent. If `tool_calls` holds an
     `execute` call for the `touch`, its `status` must be `failed`. A
     refused command may leave no `execute` call (`q6-readonly-forced.ndjson`
     has none), so a missing call is recorded, not a failure. The reply
     text alone does not prove that a command ran. If `probe.txt` exists,
     the item fails. The outside read has no pass rule; its recorded
     result replaces the inferred text in Session mode.
  4. `code` that asks to create a file (the file exists).
  5. `timeout_ms: 2000` on a long task (`timeout`; record whether
     `partial_response` is present).
  6. `model: "gpt-0-luna"` (`model_not_found` with the live ids).
  7. `model: "astra"` (`model_not_found` if the live list of item 6 has no
     id with an `astra` part; else success on that id).
  8. `json_schema` with a prompt that runs one command first (success with
     `structured_output`).
  9. The `/codex-models` call (`model_not_found`; the live ids).
  10. Two overlapping prompts on two new sessions (both succeed, or record
      how they fail).
  11. Kill the child (pid from the log's `spawn` event, `kill -9`), then
      follow up on item 1 (success; a new `spawn` in the log).
  12. No login: `CODEX_HOME` set to an empty temporary directory, with
      `CODEX_API_KEY` and `OPENAI_API_KEY` unset (`auth_required` with the
      hint).
  13. `/codex-subagent:codex`, `/codex-subagent:codex-search` and
      `/codex-subagent:codex-review`, one call each, run from the
      repository root as
      `claude -p --plugin-dir . "/codex-subagent:codex <task>"` and the same
      for the other two (a reply in the documented shape). In `claude -p`,
      Claude Code 2.1.336 registers plugin commands only under the
      namespaced name (the `slash_commands` list of the init event); the
      bare `/codex` does not run the command.
      `--plugin-dir` loads the plugin for that session only (`claude
      --help`, Claude Code 2.1.336), so no install step comes before
      Phase 4.
  14. API key, only when `CODEX_API_KEY` is set: cold `search`
      (`auth_method` `api-key`), then kill the child and follow up
      (success). Without a key, record "unavailable".
  15. `OPENAI_API_KEY` only: `CODEX_HOME` set to an empty temporary
      directory, `CODEX_API_KEY` unset, `OPENAI_API_KEY` set to any value
      (`auth_required` expected; record the actual result, because no
      fixture shows whether `codex-acp` uses that variable by itself).
* **Gate**: `docs/live-smoke.md` holds the date, the versions and one line
  per item with its result and pass or fail. Commit `tests/smoke.mjs` and
  `docs/live-smoke.md`. Then stop and hand the file to the owner.

### Fake ACP server

Port `../agy-subagent/tests/fake-acp.mjs` (759 lines). Its prompt markers and
environment switches drive the e2e tests. Change only the Codex shapes, taken
from the fixtures:

* `initialize` result: `protocolVersion` 1, `agentCapabilities.loadSession`
  `true`, `authMethods` `api-key` and `chat-gpt` (`setup.ndjson:2`).
* `session/new` and `session/load` results: `configOptions` with ids `mode`
  (current `agent`), `collaboration_mode` (current `default`), `model` (the
  seven login ids of `setup.ndjson:5`, current `gpt-5.6-sol`),
  `reasoning_effort` (current `medium`) and `fast-mode` (current `off`).
  The `mode` values are `read-only`, `workspace-write`, `agent` and
  `agent-full-access`. The `reasoning_effort` list is `low` to `ultra` for
  every id except `gpt-6-luna` and `gpt-5.6-luna`, whose lists stop at
  `max` (`setup.ndjson:5`, `models.availableModels`;
  `q4-luna-readonly.ndjson:7`). The config id `thought_level` of agy's fake
  becomes `reasoning_effort`. Drop agy's `models` field: the server reads
  only `configOptions`. `session/load` sends replay updates first, then the
  result reset to those defaults (`q8-load-after-kill.ndjson:5-13`).
* `session/set_config_option`: returns the full `configOptions`
  (`q4-luna-readonly.ndjson:7,9,11`); `-32602 "Invalid params"` on an
  unknown value (`q3-stale-model.ndjson:7,9`).
* `_auth/status_update` with `params.authStatus.kind` `account` before the
  `session/new` or `session/load` result (`setup.ndjson:4`).
* `authenticate` (new handler; agy's fake answers no such request): send
  `_auth/status_update` with `kind` `api_key`, then the result `{}`
  (`q13-bogus-api-key.ndjson:3-5`). The child counts as authenticated
  from then on, also under `FAKE_ACP_NO_LOGIN=always`, which only keeps
  the setup calls failing.
* `agent_message_chunk` with `messageId` (`q8-load-after-kill.ndjson:8-9`).
* Prompt result: `stopReason`, `usage` and `_meta.quota.model_usage`, whose
  first `model` is the session's current model (`q6-workspace-edit.ndjson:89`).
* Failed tool call: a `tool_call` with `name` `exec_command` and `kind`
  `execute`, then a `tool_call_update` with `status` `failed` and
  `rawOutput.exit_code` 1 (shape of `q6-workspace-edit.ndjson:37-38`).
* `usage_update`: Codex's `used` and `size` (`q13-key-and-login.ndjson:16`)
  instead of agy's token counts. The server ignores it.
* The reply echo line adds `mode=<current mode>`, so a test can see the
  mode that was set. It drops agy's `sys=` field, and the fake drops its
  `_meta.antigravity` handling.

Two files, two jobs:

* `FAKE_ACP_STATE_FILE` (kept): the session store that survives a child
  restart. The fake reads it as JSON and rewrites it whole, as in agy. Tests
  that need a reload set it: "crash recovery drops replay", "crash during
  load", "partial config failure", "cold uncached session/load" and "re-authenticates
  after session/load fails with -32000 when recovering on an API key".
* `FAKE_ACP_METHOD_LOG` (new): a separate text file. The fake appends each
  received method name on its own line. All children of one test write to
  the same file; a test that checks one child reads the lines after that
  child's `initialize`. Tests that count calls read it: the mode-not-held
  test and the authentication tests that name it below.

Markers and switches:

* **Keep** (behaviour in agy's fake):
  * `[TOOL_CALL]`: one completed tool call.
  * `[CRASH_NOW]`: the child exits at the prompt.
  * `[SLOW:n]`: the reply waits n ms.
  * `[SLOW_FAIL:n]`: after n ms, `-32000` "Command failed", so
    `protocol_error`.
  * `[PARTIAL]`: with `[SLOW:n]`, one reply chunk before the wait.
  * `[HANG_CANCEL]`: with `[SLOW:n]`, the turn ignores `session/cancel`.
  * `[HOLD_STDIO:n]`: a detached grandchild keeps stdout open n ms, so the
    child process group dies at once but `close` lags by up to n ms.
  * `[OVERFLOW_LINE]`: one stdout line over 4 MiB.
  * `[OVERFLOW_REPLY]`: five 1 MiB reply chunks.
  * `[MALFORMED_JSON]`: one stdout line that is not JSON.
  * `[QUOTA_ERROR]`: `-32000` "RESOURCE_EXHAUSTED: HTTP 429".
  * `[ENV_DUMP]`: the reply lists the child's `CLAUDE_PLUGIN_` and `PATH`
    values.
  * `[JSON_OK]`, `[JSON_BAD]`: a fenced valid JSON reply split over two
    chunks; a reply that fails the test schema.
  * `[NAMED_FAIL_PASTCAP]`: 1,000 tool calls, then a named call that
    fails past the tool-call cap.
  * `[NOID_UPDATES]`: tool call updates with no `toolCallId`.
  * `[UNEXPECTED_REQ]`: the fake sends an unknown request to the server.
  * `[PROMPT_INVALID_PARAMS]`: the prompt returns `-32602`.
  * `FAKE_ACP_INIT_INVALID`: `initialize` returns `-32602`.
  * `FAKE_ACP_LOAD_CRASH`: the child exits during `session/load`.
* **Change**:
  * `FAKE_ACP_INIT_AUTH_ERROR`: message "Authentication required"
    (`auth_required`).
  * `[AUTH_STDERR_ERROR]`: stderr "RequestError: Authentication
    required" (`q13-bogus-api-key.ndjson:13`) and `-32000` "Command
    failed" (`auth_required`, from the stderr text).
  * `[TOOL_FAIL:n]` (was `[TOOL_FAIL:kind:n]`): n failed calls in the
    Codex shape above, so `tool_errors` is
    `[{tool: "exec_command", error: "failed with exit code 1", count: n}]`.
  * `[PERM_EXEC]`: one `session/request_permission` with an `allow_once`
    and a `reject_once` option; the reply echoes the chosen option.
  * `FAKE_ACP_REJECT_THOUGHT_FOR_HYDROGEN` becomes
    `FAKE_ACP_REJECT_THOUGHT_FOR_LUNA`.
* **Drop**: `[PERM_ALLOW_ALWAYS_ONLY]`, `[PERM_NOKIND]`,
  `[AGY_ALWAYS_PROCEED]`, `[ASKED_EXEC_COMPLETED]`, `[UNASKED_EXEC:*]`,
  `FAKE_ACP_NO_META_APPEND`.
* **Add**:
  * `FAKE_ACP_NO_LOGIN=1`: `session/new` and `session/load` return
    `-32000 "Authentication required"` (`q13-no-login.ndjson:4`) until
    this child receives `authenticate` with `api-key`. `=always`: they
    fail even after it.
  * `FAKE_ACP_BAD_KEY=1`: every `session/prompt` returns `-32000
    "Authentication required"` (`q13-bogus-api-key.ndjson:14`). Alone it
    sends no `authenticate`, because the default fake is logged in. With
    `FAKE_ACP_NO_LOGIN=1` and `CODEX_API_KEY` set it gives `authenticate`,
    `session/new`, then a failed prompt.
  * `FAKE_ACP_WORKSPACE_REQ=1`: `session/new` returns `{"code": -32603,
    "message": "Internal error", "data": {"details": "failed to load
    workspace requirements"}}`. The shape is inferred (no fixture).
  * `FAKE_ACP_PROTOCOL_VERSION`: the version `initialize` reports.
  * `FAKE_ACP_IGNORE_MODE=1`: a `mode` set returns the old mode. This
    simulates a fault; the spike never saw it.
  * `FAKE_ACP_MODEL_USAGE=<id>`: the prompt result reports `<id>` as the
    first `model_usage` model instead of the session's model; `=none`
    omits `_meta.quota.model_usage`.
  * `FAKE_ACP_REJECT_MODEL=<id>`: a `model` set to that listed id returns
    `-32602 "Invalid params"` (shape of `q3-stale-model.ndjson:7`).
  * `[JSON_AFTER_NARRATION]`: a narration message, a tool call, then a
    JSON message with a new `messageId`.
  * `[LEAK_KEY]`: writes the value of `CODEX_API_KEY` and the token
    `sk-PLANTEDKEY0000` to stderr, then returns `-32000` "Command failed:
    " followed by the same two values.
  * `FAKE_ACP_NO_MODE_OPTION=1`: every `configOptions` list omits the
    `mode` option, so the mode read-back finds no value.
  * `FAKE_ACP_SETUP_FAIL=1`: `session/new` returns `-32000 "Command
    failed"`. The check runs before the login check, so it fails with or
    without a login. The text is not "Authentication required".
  * `FAKE_ACP_AUTH_DELAY_MS=n`: the `authenticate` handler waits n ms
    before it sends `_auth/status_update`, marks the key as accepted and
    returns its result. A second call can then start while the first
    `authenticate` is in flight.
  * `FAKE_ACP_INIT_DELAY_MS=n`: the `initialize` result arrives n ms after
    the request, so a call can time out during `initialize`.
  * `[USAGE_IN_UPDATE]`: on the `[SLOW:n]` path, the `usage_update` also
    carries `usage: {inputTokens: 1}`. A real `usage_update` has no
    `usage` key. The marker has no effect without `[SLOW:n]`.

The e2e helper `withMcpClient` copies the developer's environment. It must
delete `CODEX_API_KEY` and `OPENAI_API_KEY` unless the test passes them, so
the no-credential tests do not depend on the machine.

### Test plan

"Port" means only mechanical renames: `agy_run` to `codex_run`,
`AGY_SUBAGENT_` to `CODEX_SUBAGENT_`, `agy_missing` to `codex_missing`,
`agy_unauthenticated` to `auth_required`, and the fake's model ids. "Rewrite"
keeps the behaviour and changes the assertions named. "Delete" removes the
test. Rows name agy's tests in `../agy-subagent/tests/`. Agy-only terms: a
"known-cause warning" is agy's warning that names a known failure cause; the
"3-way ladder" is agy's per-task model fallback; `shouldDenyExec` is agy's
`deny_exec` default rule.

| agy test | Disposition |
| --- | --- |
| `child-env`: strips `CLAUDE_PLUGIN_` vars | Port |
| `sandbox-wrap`: all three tests | Delete (no bwrap code) |
| `tool-errors`: "reports failed tool calls and known-cause warnings" | Rewrite, case by case: the `sandbox:2` case becomes `[TOOL_FAIL:2]`, which gives `[{tool: "exec_command", error: "failed with exit code 1", count: 2}]`, no `warnings` and no `tool_calls`; `[NAMED_FAIL_PASTCAP]` stays (`tool` `tool`, error `failed`); the clean loop keeps `[TOOL_CALL]` and `go`. Delete the `mount`, `other` and `hook` cases (agy texts and warnings) and the `exit` and `echo` clean cases (under Codex a non-zero exit code is a failure, `toolFailure` in `src/routing.ts`) |
| `tool-errors`: "is empty for a clean turn…", "returns tool_calls only when verbose" | Port |
| `tool-errors`: "summarizes tool errors and adds the known-cause warning" | Rewrite: summary only |
| `tool-errors`: "keeps one tool name when a partial update omits name" | Rewrite: both updates carry `status: "failed"` |
| `tool-errors`: "warns that deny_exec was not enforced…" | Delete |
| `routing`: release version; `readSetting` override; skill pointer (3) | Port |
| `routing`: `appendOutputContract` (3); `parseJsonReply` (2); `checkJsonReply` (3); digest and `json_schema` validation (2) | Port |
| `routing`: `validateRequest` (blank prompt, `task_type`, blank `session_id` or model, `cwd`, `timeout_ms`) | Port |
| `routing`: "parses valid JSON string array"; malformed `ACP_CMD`; cancel grace | Port |
| `routing`: `resolveThoughtLevel` (null case, precedence); "does not evict on stderr-only not-found text" | Port |
| `routing`: "accepts minimal valid request with defaults" | Port; also asserts `readOnly` undefined |
| `routing`: "returns default command when unset or whitespace-only" | Rewrite: default `["codex-acp"]` |
| `routing`: `deny_readonly_exec` choices, `^gemini-` allowlist, 3-way ladder, `_meta` system-prompt append, `shouldDenyExec` | Delete |
| `routing`: "rejects invalid thought_level" | Rewrite: `ultra` rejected with the delegation text of `thought_level`, and the empty string rejected; `xhigh` and an unknown word pass validation |
| `routing`: unknown model, live ids in message, zero live models, aliases | Rewrite: login list of `setup.ndjson:5`; `luna` `gpt-6-luna`, `terra` `gpt-6.1-terra`, `sol` `gpt-6.1-sol`, `astra` and `hydrogen` `model_not_found`; zero live gives "none" |
| `routing`: "rejects explicit thought_level when unsupported by active model" | Rewrite: the message of row 3, including `none` |
| `routing`: search hint not duplicated, concise hint | Rewrite: `buildTurn1Prompt`, "web search" wording |
| `routing`: `classifyError`, authentication cases | Rewrite: "Authentication required" in the message or stderr gives `auth_required`; `-32000` with other text gives `protocol_error`; `-32603` workspace text gives `auth_required` |
| `routing`: `classifyError`, other cases | Rewrite: quota text gives `quota_exhausted`; `-32602` at setup gives `invalid_request`; `-32002` at load gives `invalid_request` and evicts |
| `e2e`: defaults; review `high` with progress and verbose | Rewrite: `gpt-6-luna` with `medium` / `high` |
| `e2e`: warm reuse; crash recovery drops replay; cold uncached load | Rewrite: spike ids; crash recovery also asserts mode, model and `thought_level` are set again; cold load asserts `mode=read-only` and drops the `^gemini-` case |
| `e2e`: keeps model and thought level without re-sending config | Rewrite: model and `reasoning_effort` not re-sent; `mode` re-sent |
| `e2e`: crash during load; concurrent sessions and busy guard; abort and retired child; stdin EOF; stderr of another session; id-less updates | Port |
| `e2e`: timeout and overflow caps | Rewrite: the timeout result has `usage === null` |
| `e2e`: partial config failure | Rewrite: `FAKE_ACP_REJECT_THOUGHT_FOR_LUNA` |
| `e2e`: permission paths | Delete; its `[UNEXPECTED_REQ]` case becomes a new test |
| `e2e`: both `deny_exec` warning tests | Delete |
| `e2e`: error code mapping | Rewrite: Codex codes and the hint texts of Errors, `codex_missing`, init errors. After an `auth_required` case the child is retired, so the next case starts a new session |
| `e2e`: digest; skill and `REVIEW_SKILL`; `CFG` override; `schema_mismatch` keeps session; uncompilable schema | Port |
| `e2e`: `structured_output` fenced across chunks | Rewrite: the chunks share one `messageId` |
| `e2e`: `schema_mismatch` keeps tool errors, warnings and log | Rewrite: `[TOOL_FAIL:1]`; no `warnings` assertion |

New tests:

* `routing.test.ts`: "picks the session mode by the mode table" (every
  row); "maps authStatus.kind to auth_method"; "selects the last agent
  message for json_schema"; "removes the CODEX_API_KEY value and any sk-
  token"; "resolves tiers
  on the API-key list" (`q13-bogus-api-key.ndjson:7`: `astra`
  `gpt-6-astra`, `terra` `gpt-5.6-terra`, `gpt-5.5` only by exact id);
  "hasApiKey reads CODEX_API_KEY only"; "redactSecrets keeps both
  variables"; "names codex login and CODEX_API_KEY in the auth_required
  hint"; "rejects a skill name with unsafe characters"; "keeps
  .claude-plugin/plugin.json in step with package.json".
* `e2e.test.ts`:
  * "sets mode on every turn and returns protocol_error without a prompt
    when the mode does not hold" (`FAKE_ACP_IGNORE_MODE`; the method log
    has no `session/prompt`).
  * "rejects a thought_level outside the live list and names the list".
  * "maps reasoning_effort -32602 to invalid_request and model -32602 to
    model_not_found" (`FAKE_ACP_REJECT_THOUGHT_FOR_LUNA` for the first
    half, `FAKE_ACP_REJECT_MODEL` for the second).
  * "reports the model from model_usage, else from the last model set"
    (`FAKE_ACP_MODEL_USAGE=gpt-6-sol` on a `luna` session: `model` is
    `gpt-6-sol`; `FAKE_ACP_MODEL_USAGE=none`: `model` is the set model.
    In the fake the set model equals the resolved model, so the test does
    not tell those two sources apart).
  * "returns usage null on timeout even when a usage_update carries a
    usage object" (`[USAGE_IN_UPDATE] [SLOW:2000]`, `timeout_ms` 100;
    `timeout` with `usage` null).
  * "keeps a session's mode on a follow-up that sets neither read_only
    nor task_type" (mode echo).
  * "accepts deny_exec and changes nothing" (mode echo).
  * "names no current mode when the agent reports none"
    (`FAKE_ACP_NO_MODE_OPTION`; `protocol_error` with the message
    `codex-acp did not apply mode "workspace-write" (current: "none").`).
  * "authenticates once with api-key after -32000 at session/new and
    repeats it once" (`FAKE_ACP_NO_LOGIN=1`, `CODEX_API_KEY`; method log:
    one `authenticate`, two `session/new`).
  * "shares one authenticate between overlapping calls"
    (`FAKE_ACP_NO_LOGIN=1`, `CODEX_API_KEY`; two calls start at once on a
    fresh child: both succeed, and the method log has one
    `authenticate`).
  * "does not repeat a setup call that started after the child's
    authenticate" (`FAKE_ACP_NO_LOGIN=always`, `CODEX_API_KEY`,
    `FAKE_ACP_AUTH_DELAY_MS=1500`; the second call starts while the
    first `authenticate` is in flight; method log: one `authenticate`,
    three `session/new` (two for the first call, one for the second);
    both calls return `auth_required`).
  * "does not authenticate on a -32000 whose text is not Authentication
    required" (`FAKE_ACP_SETUP_FAIL`, `CODEX_API_KEY`; method log: no
    `authenticate`, one `session/new`; `protocol_error`).
  * "uses a working login and sends no authenticate even when a key is
    set" (`CODEX_API_KEY` with the default login; no `authenticate`;
    `auth_method` `chatgpt`).
  * "retires the child when initialize answers Authentication required"
    (`FAKE_ACP_INIT_AUTH_ERROR`; two calls give two `initialize` lines).
  * "returns auth_required when the repeated setup call fails again"
    (`FAKE_ACP_NO_LOGIN=always`, `CODEX_API_KEY`; method log: one
    `authenticate`).
  * "returns auth_required on -32000 at the prompt with no authenticate
    and no retry" (`FAKE_ACP_BAD_KEY`; method log: one `session/prompt`,
    no `authenticate`).
  * "ignores OPENAI_API_KEY" (`FAKE_ACP_NO_LOGIN=1` with only
    `OPENAI_API_KEY` set: `auth_required` with the hint of Errors; method
    log: no `authenticate`).
  * "returns auth_required with no login and no key, and retires the
    child" (`FAKE_ACP_NO_LOGIN=1`, two calls: the method log has two
    `initialize` lines, one per child).
  * "logs one turn_end with auth_required and no turn_start when setup
    fails on login" (`FAKE_ACP_NO_LOGIN=1`, `LOG_FILE`; one `spawn`).
  * "logs one turn_end with model_not_found and no turn_start when the
    model is unknown" (`LOG_FILE`; model `hydrogen`).
  * "logs one turn_end with protocol_error and no turn_start when the
    mode does not hold" (`FAKE_ACP_IGNORE_MODE`, `LOG_FILE`).
  * "logs no turn event when a call times out while waiting for the
    previous child to close" (`LOG_FILE`; `[HOLD_STDIO:1500] [SLOW:2000]
    [HANG_CANCEL]` with `timeout_ms` 100, then a follow-up with `timeout_ms`
    100).
  * "logs no turn event when a call times out during initialize"
    (`FAKE_ACP_INIT_DELAY_MS=1000`, `LOG_FILE`; `timeout_ms` 100).
  * "maps -32603 workspace requirements to auth_required"
    (`FAKE_ACP_WORKSPACE_REQ`).
  * "re-authenticates after session/load fails with -32000 when
    recovering on an API key" (`FAKE_ACP_STATE_FILE`,
    `FAKE_ACP_NO_LOGIN=1`, `CODEX_API_KEY`, `[CRASH_NOW]`; method log
    after the second `initialize`: `session/load`, `authenticate`,
    `session/load`).
  * "rejects an ACP protocol version other than 1"
    (`FAKE_ACP_PROTOCOL_VERSION=2`; the message of Request flow step 3).
  * "retires a child whose start failed for two callers"
    (`FAKE_ACP_PROTOCOL_VERSION=2`; two overlapping calls give
    `protocol_error`; a third call starts a second child).
  * "returns model_not_found with the live ids for an unknown id and for
    `__list_models__`".
  * "adds the web search hint to a search turn once".
  * "validates json_schema against the final message after narration"
    (`[JSON_AFTER_NARRATION]`).
  * "answers a permission request with reject_once" (`[PERM_EXEC]`).
  * "answers an unexpected agent request with -32601"
    (`[UNEXPECTED_REQ]`).
  * "never writes a planted key into an error, the log or the stderr
    tail" (`[LEAK_KEY]` with `CODEX_API_KEY` and `LOG_FILE` set; neither
    the error message, which embeds the stderr tail, nor the log file
    contains the key value or `sk-PLANTEDKEY0000`).

Coverage. Each CUJ and Goal maps to a test or a smoke item:

| CUJ or Goal | Test or smoke item |
| --- | --- |
| CUJ 1 | e2e "defaults"; smoke 1 |
| CUJ 2 | e2e "crash recovery drops replay"; smoke 2 and 11 |
| CUJ 3 | routing "picks the session mode by the mode table"; e2e "keeps a session's mode on a follow-up…" and "supports cold uncached session/load with custom cwd"; smoke 3 and 4 |
| CUJ 4 | e2e "returns auth_required with no login and no key, and retires the child"; smoke 12 |
| CUJ 5 | routing "unknown model…" row; e2e "returns model_not_found with the live ids for an unknown id and for `__list_models__`"; smoke 7 and 9 |
| Slash commands | smoke 9 and 13 |
| Tier resolution | routing "unknown model…" row and "resolves tiers on the API-key list" |
| Authentication | the e2e tests from "authenticates once…" to "re-authenticates after session/load…"; smoke 14 |
| Runner behaviours | the ported e2e rows; smoke 10 |
| Turn log pairing | e2e "logs one turn_end with auth_required and no turn_start when setup fails on login", "logs one turn_end with model_not_found and no turn_start when the model is unknown", "logs one turn_end with protocol_error and no turn_start when the mode does not hold", "logs no turn event when a call times out while waiting for the previous child to close" and "logs no turn event when a call times out during initialize" |
| Reported model | e2e "reports the model from model_usage, else from the last model set" |
| No key in server text | e2e "never writes a planted key…"; routing "removes the CODEX_API_KEY value and any sk- token" |

### Verification

One list; CI runs the same commands as steps.

* **Build**: `npm run ci` (`npm run typecheck`, then `npm test`, whose
  `pretest` runs `npm run build`). After the first commit, the drift check
  (Phase 3) compares the fresh bundle with the one in `HEAD`.
* **Tests**: `npm test` (no credentials, no network). Mutation checks in
  Phase 3, one at a time:
  * `sessionMode` returns `read-only` for `review`: "picks the session
    mode by the mode table" fails.
  * Skip the mode read-back: "sets mode on every turn and returns
    protocol_error without a prompt when the mode does not hold" fails.
* **Markdown lint**: `rumdl check .` (the linter that the `rvben/rumdl` CI
  action runs), with the exclusions of `.rumdl.toml`.
<!-- rumdl-disable MD013 -->
* **Grep gate** (agy names that must not ship; `hydrogen`, `neon`, `carbon`
  and `orchestrator` are agy model aliases):
  `! grep -R -n -i -E '\bagy\b|gemini|antigravity|bwrap|autofs|hydrogen|neon|carbon|orchestrator' src package.json .claude-plugin commands skills`.
  Positive control in the same step: the same pattern on a temporary file
  that contains `hydrogen` matches.
* **Secrets scan**: `! grep -R -n -E 'sk-[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9._-]{20,}' tests/fixtures`,
  with the same kind of positive control. The 78 `task-REDACTED` strings
  in 11 fixtures (counted 2026-12-04) stay; the scan does not match them.
* **Privacy check**: three commands, each with a positive control on a
  temporary file.
  * Plan names: `jq -r 'select(.method == "_auth/status_update") | .params.authStatus | .label, (.account.plan // empty)' tests/fixtures/*.ndjson | sort -u | grep -v -x -F -f tests/privacy-allowlist.txt`
    must print nothing. The allow-list `tests/privacy-allowlist.txt`
    (created in Phase 3, committed) holds one value per line: `PLAN` and
    `OpenAI API key` (the label of `q13-bogus-api-key.ndjson:4`).
    Control: a file with any other label prints it.
  * Paths and emails: `! grep -R -n -E '/home/|[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z.]{2,}' tests/fixtures`.
    On 2026-12-04 it finds nothing before the scrub too; no allow-list.
    The review records get a second scan, `! grep -R -n -E '/home/[A-Za-z0-9_-]+/' review-round-1 review-round-2 review-round-3`,
    because their prose quotes the bare patterns. The owner approved a scrub
    of those records on 2026-12-04: `/home/<user>/` became `$HOME/` and the
    plan strings became `<PLAN>`. Control: a file with `/home/x/y` matches.
    Control: a file with `/home/x` matches.
  * Split paths: `! for f in tests/fixtures/*.ndjson; do jq -j 'select(.params.update.sessionUpdate? == "agent_message_chunk") | .params.update.content.text' "$f"; echo; done | grep -n '/home/'`.
    It joins each fixture's chunk text into one line. Before the scrub
    it finds the path of `q6-readonly-forced.ndjson:48-50`. Control: a
    file whose chunks are `/ho` and `me/x` matches.
<!-- rumdl-enable MD013 -->
* **Plugin**: `claude plugin validate . --strict`. In CI the step skips
  when the `claude` CLI is absent.
* **Coverage**: no percentage; the coverage table above.

--------------------------------------------------------------------------------

## Review disposition

This appendix records how each review action was handled, so a reader need not
open the review reports (`review-round-1/`, `review-round-2/`,
`review-round-3/`). The owner's decisions are in `concepts_brief.md:273-328`:
answers Q1 to Q8 (lines 281-304), two confirmed readings (305-310), and
decisions D1 to D3 (314-328). D1 keeps Alternative E "not selected, not
evaluated". D2 makes the server use only `CODEX_API_KEY`. D3 leaves
`collaboration_mode` and `fast-mode` unpinned. The "scope filter" is the rule
of each round's intermediate zoom-out stage: a reviewer proposal that adds a
new mechanism without a recorded need is declined.

Round 3:

| Id | Outcome |
| --- | --- |
| M-1 | Applied. `read-only` enforcement is labelled inferred in CUJ 3, Session mode, Alternative F and Risks. Smoke item 3 runs a write and an outside read under `read_only: true`; it fails if the write goes through or no command runs. |
| M-2 | Applied. Row 4 states that `taskTypeExplicit` is the task type the call set, or undefined. |
| M-3 | Applied. The coverage table and the state-file paragraph use the exact test names of the Test plan. |
| M-4 | Applied. Request flow step 5 says a warm turn resolves against the list of the last config result (`conn.liveModels`). No pre-resolve step. |
| M-5 | Applied. The tool description and the `read_only` text state the cold-load default. |
| M-6 | Applied. The fake's failed call carries `exec_command`; the fake answers `authenticate`; the retire test counts `initialize` lines; `FAKE_ACP_MODEL_USAGE` replaces `FAKE_ACP_NO_MODEL_USAGE`; the `reasoning_effort` test names its switch; the shared method log has a split rule; `FAKE_ACP_AUTH_KIND` is dropped (no test used it). |
| M-7 | Applied. Row 6 drops the `activeCount <= 1` condition, so every failed start retires the child. Row 10 makes overlapping calls share one `authenticate`; the `authenticate` test gains a parallel case. Row 13 names both retire paths. |
| M-8 | Applied. The privacy check has three exact commands, the allow-list `tests/privacy-allowlist.txt` and positive controls. The scrub gives each line's new text. The design does not quote the removed strings. The recorder stays unchanged. |
| M-9 | Applied. The file table moves the round-3 reports to `review-round-3/`, `.rumdl.toml` excludes that folder, and References links it. `dist/server.cjs` is built from Phase 1 on and first committed in Phase 3. |
| M-10 | Applied differently. `usage` without a prompt result is `null`, so the type and `makeError` need no change; row 16 names the timeout call. Rows 7 and 15 name the missing edit sites, the chunk type and the module. |
| M-11 | Applied. The `userConfig` texts name the variable fallback of `readSetting`. Smoke item 13 runs `claude -p --plugin-dir .`, so nothing is installed first. |
| M-12 | Applied. The `tool-errors` rewrite keeps, rewrites or deletes each case by name. |
| M-13 | Applied. This appendix: one line per action, with its terms defined above. |
| M-14 | Applied. Corrected the `src/acp.ts` size, the token figures and their models, the redaction example, the cost cause, rule 7 on `OPENAI_API_KEY`, the typecheck claim (now only in Current state) and the Risks "cover" wording. The authenticate-then-repeat and unknown-session behaviours are labelled inferred. Risks gains the invalid-key cost and the turn-1 orphan session. |
| N-1 | Applied. Reworded "Retire a child"; deleted the `NO_BROWSER` sentence (no Open Question); defined `-32002`; one line per kept fake marker; described the log fields; caller wording for the `ultra` message; moved the plugin-option sentence; split the dense Risks row; gave error texts in rows 1 and 2; split two large test-table cells. |
| N-2 | Applied. Review history left the design and plan bodies; it stays in this appendix. |
| N-3 | Applied. `reasoning_effort` replaces "effort" in prose; the header defines every decision label; Alternative C has one label; a note says the code anchors describe the target state; the agy README and the removal page have line citations; the sibling repository is a code span; the redaction paragraph is reflowed. |
| N-4 | Applied. The drift check is defined at first use; the fixture effort lists are exact; the fake spec covers agy's `models`, `sys=`, `_meta.antigravity`, config id and `usage_update`; Phase 3 states the rumdl install; Phase 4 commits its files. |
| Decided | The inherited codex-acp variables are recorded (Request flow step 2, Risks), not stripped. The expired login with a valid key is a Risks row and part of rule 4; `withAuth` is not widened. Alternative E states that the owner gave no rationale. |
| Declined | A model pre-resolve on warm turns; stripping codex-acp variables; widening `withAuth`; a recorder fix for `label` and `plan`; a `NO_BROWSER` Open Question. |

Round 2:

| Id | Outcome |
| --- | --- |
| B-1 | Applied. The owner's decisions are in the brief with line numbers, and the design cites them. |
| B-2 | Applied. The fake's method log is its own file (`FAKE_ACP_METHOD_LOG`); `FAKE_ACP_STATE_FILE` stays the session store. |
| M-1 | Applied. Phases 1 and 2 of the earlier draft became Phase 1 under the `npm run ci` gate, with the `src/acp.ts` call site, the `read_only` schema field and `plugin.json`. The `sessionMode` signature and two pure functions are named (rows 4, 14, 15). |
| M-2 | Applied. The `withAuth` guard (row 10), the "Authentication required" rule, fake error texts, the protocol-version mechanism (row 6), one switch per new test, and key variables removed in the test helper. |
| M-3 | Applied. `[TOOL_FAIL:n]` uses the Codex shape; Port rows that change assertions became Rewrite; the permission handler keeps one test. |
| M-4 | Applied. File table, first-commit step, markdown lint gate, smoke harness with expected results and a results file, coverage table, privacy check, one Verification list, owner check of the README. |
| M-5 | Applied. The live list depends on account and auth method; CUJ 5 is limited to that case; a routing test uses the API-key list. |
| M-6 | Applied. Alternative C's "experimental" con moved to Risks; its pros are credited to the brief; E is kept per D1. |
| M-7 | Applied. The table "Differences from `agy_run`"; the Overview says the API-key path was not observed; the runner's test status is in Current state. |
| M-8 | Applied differently. Per D2 the server uses only `CODEX_API_KEY`, beyond the Risks row the report proposed. No setting and no warning. |
| M-9 | Applied. Per D3, one accepted Risks row; no pinning. |
| M-10 | Applied. Concurrency, session growth and shared quota are accepted Risks rows; overlapping prompts are smoke item 10. |
| M-11 | Applied. Unknowns moved to Open Questions; `close` and `delete` are advertised but unrecorded; the Risks preamble allows "Accepted". |
| M-12 | Applied. A `CODEX_CONFIG` Open Question; the cost text names the inherited instruction. |
| M-13 | Applied. "Known session" and "warm session" are defined; `REVIEW_SKILL` and `LOG_FILE` have no default; no skill pre-check. |
| N-1 | Applied. "Retire a child" ties the kill to the last caller; no kill timer. |
| N-2 | Applied. One Alternatives format, standard headers and order, links, decision labels in the metadata. |
| N-3 | Applied. Wording: the `--effort` exception, the version tie-break, tests named by title, `withAuth` named, the source of the reported model. |
| N-4 | Applied. Deleted the `usage_update` fallback (row 16), the `NO_BROWSER` paragraph, the `loadSession` guard, the "Hard deny_exec" question and repeated `deny_exec` statements; Alternative G is rejected. |
| N-5 | Applied. The `ultra` message no longer claims child sessions; the codex-acp README says delegated work stays a tool call. |
| Declined | By the scope filter: `MAX_CONCURRENT_TURNS` and one child per busy session; warnings for cold load, version change or API billing; a file-change report or git worktree for reviews; `DEFAULT_AUTH_REQUEST` handling; a model-list cache; early rejection of a missing `skill`. |

Round 1:

| Id | Outcome |
| --- | --- |
| B-1 | Applied. The plan has ordered phases, a gate per phase and a stop point. |
| B-2 | Applied. The change table in Current state lists each difference between `src/` and the design. |
| B-3 | Applied (Q7). One disposition per agy test: Port, Rewrite or Delete. |
| M-A | Applied (Q1). `deny_exec` has no effect; `read_only` is the only hard switch; `/codex-review` runs in `workspace-write` with a prompt line. |
| M-B | Applied (Q2). One `authenticate` per child after a setup failure, no retry at the prompt; `auth_method` and the redaction scope are defined. |
| M-C | Applied. The expired-login and quota mappings are labelled inferred. |
| M-D | Applied. `skill`, `REVIEW_SKILL`, `digest` and `verbose` are defined; `DENY_READONLY_EXEC` is dropped. |
| M-E | Applied. Token figures carry units and conditions. |
| M-F | Applied. The mode is read back after every set. |
| M-G | Applied. `json_schema` checks the last `messageId` group. |
| M-H | Applied (Q6). `thought_level` is checked against the live list; `ultra` is rejected; defaults per task type. |
| M-I | Applied. The agy port command with the baseline commit replaces the "identical code" claim. |
| M-J | Applied. No pin on `agentInfo.version`; only protocol version 1 is checked. |
| M-K | Applied (Q8). The mode table has a cold-load row. |
| M-L | Applied. Parity claims are limited to what the fixtures show. |
| M-M | Applied (Q3). Alternative D is evaluated from OpenAI's page; E is not evaluated. |
| M-N | Applied (Q4). A Risks section; a risk with no mitigation is "Accepted". |
| M-O | Applied (Q5). The agy aliases return `model_not_found`. |
| M-P | Applied. CUJ 1 corrected; one name for the owner; consistent decision labels. |
| M-Q | Applied. The plan is buildable: `initialize` check, fake spec, test list, plugin manifest, file dispositions. |
| M-R | Applied. Terms defined: tier order, retire, settings variable names. |
| N-A | Applied. Factual slips corrected (runner size, tier words in ids, `NO_BROWSER`, the `record.mjs` note). |
| N-B | Applied in part. Resolution timing and a missing `luna` are stated; a missing `codex` binary surfaces as `protocol_error`; probe sessions are not closed (`close` is advertised but unrecorded). |
| N-C | Not applied. The replay on `session/load` is Codex behaviour; `session/resume` is an Open Question. |
| N-D | Applied. Section order, standard headers, links. |
| N-E | Applied. Unmeasurable claims removed; one term per idea. |
| N-F | Applied. Plan details: CI workflow, mutation-check test names, `package.json` test list, `.gitignore`, grep gate, mode precedence, task type default, reported-model fallback, `-32602` mapping. |
