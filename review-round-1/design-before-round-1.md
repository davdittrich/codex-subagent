# codex-subagent

*   **Author:** dd
*   **Status:** Draft
*   **Date:** 2026-12-04

--------------------------------------------------------------------------------

## Overview

`codex-subagent` is a Claude Code plugin that runs OpenAI Codex models as warm,
multi-turn subagents. It is a standalone sibling of `agy-subagent`, which does
the same for Google Antigravity (`agy`) models. The plugin lives in
`~/Gemini/codex-subagent`.

It exposes one MCP tool, `codex_run`, and four slash commands: `codex`,
`codex-search`, `codex-review` and `codex-models`. `codex_run` keeps the
`agy_run` contract: the same inputs, the same success and error results, the
same session behaviour. The server starts one `codex-acp` child process
(package `@agentclientprotocol/codex-acp`, which wraps `codex app-server`) and
talks to it over the Agent Client Protocol (ACP), in the same way that
`agy-subagent` talks to `agy acp`.

Callers pick a model by tier: `luna`, `terra`, `sol` or `astra`. The server
resolves each tier against the live model list that `codex-acp` returns, so the
plugin contains no OpenAI model ids. The default tier is `luna` for all three
task types.

The plugin works with a ChatGPT subscription login and with an API key.

## The Problem

Claude Code's own subagents run Anthropic models only. `agy-subagent` adds
Gemini models behind one MCP tool whose contract the owner already relies on:
`task_type` routing, warm sessions with crash recovery, timeouts that return a
partial reply, `digest`, `json_schema` validation, and typed errors. No tool
gives Claude Code the same contract for OpenAI Codex models.

Codex can run as an ACP agent. A spike on 2026-12-04 against `codex-acp` 2.2.2
confirmed that it supports the pieces the contract needs: `session/load`,
per-session model, effort and mode settings, usage reporting, and cancel.
Codex differs from `agy` in several places that a plain copy of
`agy-subagent` would get wrong:

*   Model ids carry no tier word, and two name generations are live at once
    (`gpt-6-luna` and `gpt-5.6-luna`).
*   Authentication has two paths (ChatGPT login and API key), and an expired
    login fails with an unhelpful internal error.
*   The sandbox is a session mode. It enforces silently and sends no
    permission requests, so agy's `deny_exec` has no direct match.
*   Codex loads the user's `~/.codex` skills and `AGENTS.md`, which adds cost
    to every turn.

The proposed solution is a sibling plugin that keeps the `agy_run` contract
and replaces the agy-specific parts with Codex-specific ones, verified against
recorded `codex-acp` behaviour.

## Goals

*   `codex_run` accepts every `agy_run` input (`prompt`, `task_type`, `model`,
    `thought_level`, `session_id`, `cwd`, `verbose`, `deny_exec`, `timeout_ms`,
    `digest`, `skill`, `json_schema`) plus one new boolean, `read_only`. Success
    and error results keep the `agy_run` shape. The README lists every
    difference.
*   Four slash commands behave like their agy counterparts: `codex`,
    `codex-search`, `codex-review` and `codex-models`.
*   Tier aliases `luna`, `terra`, `sol` and `astra` resolve to the newest live
    model of that tier. A tier with no live model returns `model_not_found`
    with the live ids. The server never moves up a tier silently.
*   Authentication works with a saved ChatGPT login or an API key, in the
    order: login, `CODEX_API_KEY`, `OPENAI_API_KEY`. A missing or expired login
    returns `auth_required` with the fix named.
*   Observable agy behaviour carries over: warm sessions, transparent recovery
    after a child crash, sibling-safe cancel, concurrent sessions,
    `session_busy`, and timeouts that return `partial_response`.
*   The reported `model` is the model that ran, read back from the prompt
    result, never only the requested one.
*   An API key never appears in a result, the log file or the stderr tail.
*   The test suite runs with no credentials, against a fake `codex-acp` that
    replays recorded transcripts. One live smoke run covers the ChatGPT login.

## Non-Goals

*   The agy bwrap and autofs sandbox workaround.
*   An `orchestrator` alias. Codex has no equivalent.
*   A browser login inside the MCP server. A user runs `codex login` once.
*   A shared package with `agy-subagent`. The two projects stay separate
    copies.
*   Any change to `~/Gemini/agy-subagent`.
*   A second MCP tool or a server listing mode. `codex-models` uses the
    `model_not_found` message.
*   Support for Codex's native subagent child sessions. The server does not opt
    in to them, so they appear as ordinary tool calls.
*   Hard enforcement of `deny_exec`. It stays best effort, as in agy. The
    `read_only` parameter is the hard switch.

## Open Questions

*   **Valid API key path.** No API key was available during the spike. The
    `authenticate` call with `api-key` returned success for a bogus key, and
    the failure appeared only at the first prompt. The live behaviour with a
    valid key is not observed.
*   **`json_schema` reliability.** Codex writes narration between tool calls.
    agy joins all text chunks into one reply, so a schema check may fail often
    on Codex. Not tested. A later change could check only the text after the
    last tool call.
*   **Alternatives not evaluated.** `codex mcp-server` and the `Codex Developer`
    agent were not tested. The owner chose the ACP route.
*   **Child sessions.** The behaviour when a task makes Codex start subagents
    was not observed, because the server does not opt in.

## Critical User Journeys (CUJs)

### CUJ 1: First call on a ChatGPT login

*   **Given**: The plugin is installed, `codex` and `codex-acp` are on `PATH`,
    and the user ran `codex login`.
*   **When**: Claude calls `codex_run` with `task_type: "search"` and a
    question.
*   **Then**: The server starts one `codex-acp` child, sets model `luna`, the
    default effort and mode `read-only`, and returns the reply with the model
    that ran, `auth_method`, `usage` and a `session_id`.

### CUJ 2: Warm follow-up and crash recovery

*   **Given**: A session exists and the child process then dies.
*   **When**: Claude calls `codex_run` again with the same `session_id`.
*   **Then**: The server starts a new child, loads the session, drops the
    replayed history, sets model, effort and mode again, and answers. The
    caller sees no error.

### CUJ 3: Review that runs tests, then a read-only review

*   **Given**: A repository with a test suite.
*   **When**: Claude calls `codex_run` with `task_type: "review"` and then once
    more with `read_only: true`.
*   **Then**: The first call runs in `workspace-write` mode and can run the
    tests. The second call runs in `read-only` mode, and a write attempt fails
    with "Read-only file system".

### CUJ 4: Authentication fails with an actionable error

*   **Given**: The saved login is missing or expired, and no API key is set.
*   **When**: Claude calls `codex_run`.
*   **Then**: The result carries `error_code: "auth_required"` and a hint to
    run `codex login` or to set `CODEX_API_KEY`. The next call works after the
    user logs in, with no restart.

### CUJ 5: Unknown tier

*   **Given**: No live model matches `astra`.
*   **When**: Claude calls `codex_run` with `model: "astra"`, or runs
    `/codex-models`.
*   **Then**: The result is `model_not_found` and its message lists the live
    ids. `/codex-models` prints that list.

## Technical Plan (Architecture)

### Modules

The plugin keeps the three modules of `agy-subagent` and edits them in place.
No new layer is added, because only one backend exists.

*   **`src/server.ts`** (MCP stdio adapter). Registers the tool `codex_run` and
    maps requests to the runner and results to MCP content. Its interface is
    the tool schema.
*   **`src/routing.ts`** (rules). Request validation, tier and model
    resolution, session mode choice, output contracts (`digest`, `json_schema`),
    error classification, secret redaction and settings. It has no I/O.
*   **`src/acp.ts`** (`AcpRunner`). Owns the `codex-acp` child process, the
    ACP calls, sessions, cancel, crash recovery and shutdown. Its interface is
    `run(request)` and `shutdown()`.

```mermaid
flowchart LR
    CC[Claude Code] <-->|MCP stdio| S["src/server.ts"]
    S -->|run / shutdown| A["AcpRunner (src/acp.ts)"]
    A <-->|rules| R["src/routing.ts"]
    A <-->|ACP NDJSON, protocol v1| C["codex-acp (wraps codex app-server)"]
    A -.->|tests| F["tests/fake-acp.mjs (replays tests/fixtures)"]
```

### Request flow

1.  **Validate.** `validateRequest` checks the input. `codex_run` accepts the
    `agy_run` inputs plus `read_only` (boolean). `thought_level` accepts `low`,
    `medium`, `high`, `xhigh`, `max`, `ultra`, and the live option list is the
    final check.
2.  **Start the child.** The first call spawns the command in
    `CODEX_SUBAGENT_ACP_CMD` (default `["codex-acp"]`) and sends `initialize`
    with protocol version 1 and no `subagents` capability. The child keeps the
    server's environment except keys that start with `CLAUDE_PLUGIN_`. The
    server does not set `NO_BROWSER`, because that hides the ChatGPT method.
    A missing binary returns `codex_missing`.
3.  **Create or load the session.** A new call sends `session/new`. A call with
    a known `session_id` reuses it. After a child crash, the server sends
    `session/load` and drops the replayed notifications.
4.  **Apply settings.** The server sets `model`, `reasoning_effort` and `mode`
    with `session/set_config_option`. `session/load` resets all three to Codex
    defaults, so they are set again after every load. The server also sets
    `mode` on every turn, so a changed `read_only` or `deny_exec` takes effect.
5.  **Prompt.** `session/prompt` receives the prompt plus the output contracts
    (`digest`, `json_schema`, `skill`) and, for `search`, a one-line hint to use
    the web search tool. Update notifications feed the tool-call summary and
    the reply text.
6.  **Permission requests.** The server answers every `session/request_permission`
    with `reject_once`, or `cancelled` when no reject option exists. In the
    two modes the server uses, the spike saw no request at all.
7.  **Result.** The success result carries `session_id`, `model`,
    `thought_level`, `response`, `tool_calls_count`, `usage`, `duration_ms`,
    `stop_reason` and `auth_method`. Optional fields: `tool_calls`,
    `tool_errors`, `warnings`, `structured_output`. `model` comes from
    `_meta.quota.model_usage[0].model` in the prompt result, or from the value
    that the last set call returned. `usage` is the prompt result's `usage`
    object.

### Model and tier resolution

The server reads the live model ids from the `model` config option returned by
`session/new` (the spike showed `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`,
`gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`).

*   A tier word (`luna`, `terra`, `sol`, `astra`) matches a live id when it is a
    whole hyphen-separated part of the id. Among matches, the highest version
    number wins, comparing numeric parts (`6.1` beats `6`, and `6` beats `5.6`).
*   With no `model`, the default is tier `luna`.
*   An id that equals a live id passes through unchanged.
*   Anything else, including a tier with no live match, returns
    `model_not_found` and lists the live ids. The server never moves to a
    higher tier on its own.
*   Codex rejects an unknown model or effort at `session/set_config_option`
    with JSON-RPC `-32602`. The server maps it to `model_not_found` (model) or
    `invalid_request` (effort).
*   A follow-up call with a `session_id` keeps the model and effort of its
    session unless the call sets new ones.

### Session mode and `deny_exec`

| Case | Session mode |
| --- | --- |
| `read_only: true` | `read-only` |
| `task_type: "search"` | `read-only` |
| `task_type: "review"` or `"code"` | `workspace-write` |

The server never selects `agent` (Codex's default, "Auto review") or
`agent-full-access`.

`deny_exec` keeps the agy meaning: deny shell execution, not edits. Codex's
sandbox modes send no permission requests, so the server cannot deny a command
before it runs. The server rejects every permission request and, when
`deny_exec` is in force and the turn ran any execute tool call, adds a warning
that starts with "deny_exec was not enforced". `read_only` is the hard switch.
The existing `deny_readonly_exec` option and variable keep their agy meaning
for the warning decision. In `read-only` mode, writes fail with "Read-only file
system".

### Authentication

Codex accepts a saved ChatGPT login or an API key.

1.  The server starts the child and calls `session/new`.
2.  A valid login works with no extra step. A stray `OPENAI_API_KEY` in the
    environment is ignored in that case.
3.  On JSON-RPC `-32000` "Authentication required" (no login), if
    `CODEX_API_KEY` or `OPENAI_API_KEY` is set (in that order), the server
    calls `authenticate` with method `api-key` once per child and retries once.
4.  Codex accepts a bogus key at `authenticate`. A bad key fails at the first
    `session/prompt` with `-32000`. The same retry rule applies there, and a
    second failure returns `auth_required`.
5.  JSON-RPC `-32603` with `data.details` "failed to load workspace
    requirements" is how an expired login looks. The server maps it to
    `auth_required` with the hint to run `codex login`.
6.  After `auth_required` the server retires the child, so a new login works
    without restarting Claude Code.
7.  `auth_method` in the result comes from the `kind` field of the
    `_auth/status_update` notification. The server never returns the account
    email or plan.

Key values are never logged. The server redacts the exact key values and `sk-`
tokens from the stderr tail that `protocol_error` embeds and from the log file.
Keys are not plugin options. The user sets them in the environment.

### Sessions, cancel and timeouts

*   Sessions live in memory until the MCP server exits. One child serves all
    sessions. A second call on a running `session_id` returns `session_busy`.
*   On `timeout_ms` or a client abort, the server sends `session/cancel` and
    waits up to `cancel_grace_ms` (default 5 s). The spike measured the prompt
    returning `stopReason: "cancelled"` with no extra delay. If the child stalls
    while sibling turns run, the server retires that child so siblings finish,
    and new calls start a fresh child. The result carries `partial_response`.
*   `~/.codex` skills and `AGENTS.md` are inherited. Every turn pays for them.
    The README states this cost.

### Errors

| Code | When | Hint |
| --- | --- | --- |
| `invalid_request` | bad input, unknown effort | name the parameter |
| `codex_missing` (was `agy_missing`) | `codex-acp` not found | install `@agentclientprotocol/codex-acp` |
| `auth_required` (was `agy_unauthenticated`) | no login and no key, expired login, rejected key | `codex login` or set `CODEX_API_KEY` |
| `model_not_found` | unknown model or tier | pass a tier or a live id (listed) |
| `session_busy` | second call on a running session | wait or omit `session_id` |
| `quota_exhausted` | rate or usage limit text | wait or lower `thought_level` |
| `timeout` | `timeout_ms` reached | raise it; see `partial_response` |
| `protocol_error` | other ACP failure | check the log file and versions |
| `schema_mismatch` | reply fails `json_schema` | follow up asking for JSON only |

### Slash commands and settings

The four commands mirror agy's. `codex-models` calls `codex_run` with a model
that cannot exist and prints the live ids from the `model_not_found` message.
The resolver runs before any prompt, so the call costs no tokens. Settings use
the prefix `CODEX_SUBAGENT_` with the same five options as agy (`ACP_CMD`,
`DENY_READONLY_EXEC`, `CANCEL_GRACE_MS`, `REVIEW_SKILL`, `LOG_FILE`).

## Alternatives Considered

### Alternative A: Shared core package with agy-subagent

*   **Pros**: A fix to generic code (child process handling, cancel, request
    validation) lands once for both plugins.
*   **Cons**: Needs a package boundary, a provider interface and a release
    path across two repositories. With one backend each, the interface would
    have exactly one adapter on each side.
*   **Reason for Rejection**: Rejected by author: the owner chose a standalone
    sibling. The cost is hand-porting: the README records the agy baseline
    commit (`504ae4b`), and generic code ranges stay identical to agy so that a
    `diff` shows pending ports.

### Alternative B: Smaller rewrite (one child, in-memory sessions, no crash recovery)

*   **Pros**: Less code than the 1,400-line `AcpRunner`. No sibling-safe cancel,
    which is the most intricate part of the copy.
*   **Cons**: Drops observable behaviours that agy-subagent documents:
    transparent crash recovery and sibling-safe cancel. The copy keeps the agy
    end-to-end tests, which describe those behaviours and can be ported as the
    parity check.
*   **Status**: Not selected. The reason is the drafter's, not a decision of
    the author: parity means the same observable behaviour, and the copy
    already has it. A rewrite would reimplement or drop each behaviour. The
    author stated that parity does not require the same runner code, so this
    option stays open if the port proves hard to keep.

### Alternative C: Raw `codex app-server` instead of `codex-acp`

*   **Pros**: Offers a per-turn sandbox and approval policy, a model list call
    and native output schemas, per the `codex-acp` documentation.
*   **Cons**: A new runner protocol. No reuse of the agy ACP code. The new
    wire format would need its own spike and fake server.
*   **Status**: Not selected. The brief's choice is to drive Codex through
    ACP, which lets the port reuse the agy ACP code. Not tested.

### Alternative D: `codex mcp-server`

*   **Pros**: Codex's own MCP server. From memory it offers a `codex` tool and a
    `codex-reply` tool and would need only a plugin manifest.
*   **Cons**: Not tested. It most likely lacks tier aliases, `digest`,
    `json_schema` validation, typed errors, `deny_exec` and the
    `partial_response` timeout behaviour, which would break parity with
    `agy_run`.
*   **Reason for Rejection**: Not evaluated. The owner chose the ACP route to
    keep the `agy_run` contract.

### Alternative E: The existing `Codex Developer` agent in the Claude Code harness

*   **Pros**: Needs no new code.
*   **Cons**: Not tested. It is an agent, not a tool with the `agy_run` result
    shape, and it gives no tier routing, session control or typed errors.
*   **Reason for Rejection**: Not evaluated. The owner chose the ACP route to
    keep the `agy_run` contract.

### Alternative F: `deny_exec` through a session mode only

*   **Pros**: Real enforcement by the Codex sandbox. No extra code.
*   **Cons**: `read-only` mode also blocks edits, which changes the agy meaning
    of `deny_exec`.
*   **Reason for Rejection**: Rejected by author: `deny_exec` must keep denying
    execution only. A separate `read_only` parameter gives the hard switch.

### Alternative G: Stricter approval policy through `CODEX_CONFIG`

*   **Pros**: Could make Codex ask before each command, so the server could
    reject only execute requests.
*   **Cons**: Needs a new spike. The setting applies to the whole child
    process, so `deny_exec` sessions might need their own child. One
    third-party write-up says Codex CLI 0.149 removed
    `approval_policy = "untrusted"` and that a leftover value stops Codex from
    starting. That claim is not verified.
*   **Reason for Rejection**: Rejected by author: the owner chose best-effort
    `deny_exec` plus `read_only`.

### Alternative H: Private `CODEX_HOME` for the child

*   **Pros**: Removes the cost of `~/.codex` skills and `AGENTS.md` from every
    turn. The spike measured about 193,000 tokens for one trivial task.
*   **Cons**: The saved login must be available inside the private home. A
    symlink to `auth.json` fails if Codex replaces the file when it refreshes
    the token, and the original login then goes stale. Not tested.
*   **Reason for Rejection**: Rejected by author: the owner chose to inherit
    `~/.codex`. A per-call `isolate_home` switch was also rejected, because it
    adds a parameter that `agy_run` lacks and fails in the same way.

### Alternative I: Hard-coded model ids

*   **Pros**: Simple to read and to test.
*   **Cons**: The spike found two name generations live at once (`gpt-6-luna`
    and `gpt-5.6-luna`), and sources list different names for the same tier.
    A retired id would fail or fall back silently.
*   **Reason for Rejection**: Rejected by author: tier aliases resolve against
    the live list, and the owner required no model ids in the plugin.

### Alternative J: A listing mode or second tool for `/codex-models`

*   **Pros**: A direct way to list models.
*   **Cons**: Adds server surface (a mode or a second MCP tool). The resolver
    already returns the live ids in the `model_not_found` message, before any
    prompt, at no token cost.
*   **Reason for Rejection**: Rejected by author: the owner accepted the
    invalid-model probe as the smallest mechanism that works.

## Non-Functional Requirements

*   **Security and privacy.**
    *   API keys come from the environment only. They are not plugin options.
        The server redacts the exact key values and `sk-` tokens from the
        stderr tail in `protocol_error` and from the log file. The server never
        reads `~/.codex/auth.json` and never returns the account email or plan.
    *   `review` and `code` turns run in `workspace-write` mode, so a task can
        change files under the working directory and can run commands. The
        README states this. `read_only: true` and `search` turns run in
        `read-only` mode.
    *   The child inherits the user's `~/.codex` skills and `AGENTS.md`. A task
        can follow instructions written for interactive Codex sessions.
*   **Performance and cost.**
    *   A bare Codex turn used about 35,000 input tokens in the spike. A turn
        that loads user skills used about 193,000 tokens and took 30 seconds.
    *   The default tier is `luna`, the cheapest. Parallel fan-out uses the
        same ChatGPT usage window as the user's own Codex work.
*   **Rollout and rollback.** The plugin installs next to `agy-subagent` with
    its own names (`codex-subagent`, `codex_run`, `CODEX_SUBAGENT_*`), so both
    run together. Rollback is `claude plugin uninstall codex-subagent`. The
    README pins `codex-acp` 2.2.2, `codex-cli` 0.174.0 and ACP protocol
    version 1, and the server returns `protocol_error` naming a mismatch when
    `initialize` reports another version.

### Additional Resources

*   `concepts_brief.md` (brainstorm brief, Goldfish review and spike results).
*   `$HOME/Gemini/agy-subagent` (reference code, baseline commit `504ae4b`)
    and its design document `docs/designs/agy-subagent.md`.
*   `codex-acp` README and `docs/session-options.md`
    (`github.com/agentclientprotocol/codex-acp`).
*   Spike recordings in `tests/fixtures/*.ndjson`, and the findings comments on
    beads ticket `cdx-9qq.1`.

### Future Improvements

*   **`json_schema` on narrated replies.** Check only the text after the last
    tool call if the spike-level tests show frequent `schema_mismatch`.
*   **Valid API key path.** Test it live once a key is available.
*   **Hard `deny_exec`.** Spike whether Codex can ask before each command, then
    reject only execute requests.
*   **Isolated `CODEX_HOME`.** Spike whether a private home with a linked login
    survives token refresh.
*   **Alternatives D and E.** Test `codex mcp-server` and the `Codex Developer`
    agent against the contract.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

State on 2026-12-04: the repository `~/Gemini/codex-subagent` holds the spike
(`tests/record.mjs`, `tests/fixtures/`) and edited copies of the agy sources
(`src/*.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, `LICENSE`,
`.gitignore`). The copies typecheck but were never run. They differ from this
design in three places that the first source file below names. Everything else
in the list is a file to create or rework.

### Target Files to Create/Modify

#### 1. `src/routing.ts` (Modify)

*   **Type / Scope**: TypeScript module, rules with no I/O.
*   **Proposed Changes**:
    *   Types and codes: `CodexRunSuccess`, `CodexRunError`, `auth_method` in
        the success result, `read_only` in `ValidatedRequest`, error codes
        `codex_missing` and `auth_required`, thought levels up to `ultra`.
    *   `resolveModel`: tier resolution by whole hyphen-separated id part,
        highest numeric version wins, no upward fallback, default tier `luna`,
        full live ids pass through, `model_not_found` lists live ids.
    *   Mode choice function `sessionMode(taskType, readOnly)` per the mode
        table. **Rework:** the copy maps `deny_exec` to a mode and treats an
        omitted `deny_exec` on `review` as `read-only`. The design says
        `deny_exec` never selects a mode, `review` uses `workspace-write`, and
        only `search` and `read_only: true` use `read-only`.
    *   `shouldDenyExec` and the `deny_readonly_exec` setting keep their agy
        meaning. **Rework:** the copy removed the "deny_exec was not enforced"
        warning and the effect of `DENY_READONLY_EXEC`. Restore both, with the
        warning raised when `deny_exec` is in force and an execute tool call ran.
    *   `classifyError`: auth cases (`-32000` "Authentication required", `-32603`
        with `data.details` "failed to load workspace requirements"),
        `-32602` on a model or effort set, quota text, and secret redaction.
    *   Settings with the `CODEX_SUBAGENT_` prefix; default command
        `["codex-acp"]`. No hard-coded model ids and no bwrap or autofs code.

#### 2. `src/acp.ts` (Modify)

*   **Type / Scope**: TypeScript module, `AcpRunner`.
*   **Proposed Changes**:
    *   `initialize` with protocol version 1, no `subagents` capability, no
        `NO_BROWSER`; record `agentCapabilities` and check `loadSession`.
    *   Apply `model`, `reasoning_effort` and `mode` through
        `session/set_config_option` on new sessions, on every turn for `mode`,
        and after every `session/load`.
    *   `withAuth` wrapper for `session/new` and `session/prompt`: one
        `authenticate` call with `api-key` per child when a key is set, then one
        retry; `auth_required` and child retirement on a second failure.
    *   Answer every `session/request_permission` with `reject_once`.
    *   Read the model from `_meta.quota.model_usage[0].model`; read
        `auth_method` from `_auth/status_update.kind`.
    *   Keep crash recovery, sibling-safe cancel, concurrent sessions, the
        `session_busy` guard and shutdown unchanged from agy.

#### 3. `src/server.ts` (Modify)

*   **Type / Scope**: TypeScript module, MCP adapter.
*   **Proposed Changes**: Server name `codex-subagent`; tool `codex_run`; input
    schema with `read_only` added; tool and parameter descriptions rewritten
    for Codex and the tier aliases.

#### 4. `package.json` and `package-lock.json` (Modify)

*   **Type / Scope**: Node package configuration.
*   **Proposed Changes**: Name `codex-subagent`, version `0.1.0`. Keep the
    dependencies, the `build` script (esbuild to `dist/server.cjs`) and the
    `ci` script. Update the `test` file list to the ported test files.

#### 5. `tsconfig.json`, `LICENSE`, `.gitignore` (Keep)

*   **Type / Scope**: Repository scaffolding copied from agy.
*   **Proposed Changes**: None, except `LICENSE` keeps the owner's name.
    `.gitignore` keeps `node_modules/`, `.beads/` and `CLAUDE.md`.

#### 6. `dist/server.cjs` (Create)

*   **Type / Scope**: Committed CommonJS bundle.
*   **Proposed Changes**: Produced by `npm run build`, so installs need no
    build step. CI fails when the bundle differs from a fresh build.

#### 7. `tests/fake-acp.mjs` (Create)

*   **Type / Scope**: Test double for `codex-acp`.
*   **Proposed Changes**: A fake ACP server that replays the shapes in
    `tests/fixtures/*.ndjson`: `initialize` with both auth methods and
    `loadSession`; `session/new` with the `mode`, `model` and
    `reasoning_effort` options; `-32602` on an unknown value;
    `session/load` with replay and reset to defaults; prompt results with
    `usage` and `_meta.quota.model_usage`; `cancel`; `-32000` and `-32603`
    auth errors. Test switches inject faults: hang, crash, ignored set.

#### 8. `tests/routing.test.ts`, `tests/e2e.test.ts`, `tests/child-env.test.ts`, `tests/tool-errors.test.ts` (Create)

*   **Type / Scope**: Tests that cross the MCP stdio boundary against the fake.
*   **Proposed Changes**: Port the agy test names one to one. Add tests for:
    tier resolution with both model generations and an absent `astra`; stale
    model giving `model_not_found`; mode set after `session/load`; every
    permission request rejected; `deny_exec` warning behaviour; `read_only`;
    the three auth cases (no login, expired login, bogus key at prompt) and the
    retire-after-`auth_required` rule; a canary key that must not appear in the
    result, the log or the stderr tail. The agy `sandbox-wrap` test is not
    ported.

#### 9. `tests/record.mjs` and `tests/fixtures/*.ndjson` (Keep)

*   **Type / Scope**: Spike harness and recordings.
*   **Proposed Changes**: Keep as the source for the fake. The early fixtures
    show `task-REDACTED` where the text was `task-observer`; the regex is fixed
    for new recordings.

#### 10. `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` (Create)

*   **Type / Scope**: Claude Code plugin manifest.
*   **Proposed Changes**: Plugin `codex-subagent`; MCP server entry running
    `dist/server.cjs`; `userConfig` for `acp_cmd`, `deny_readonly_exec`,
    `review_skill`, `cancel_grace_ms` and `log_file`, mapped to
    `CODEX_SUBAGENT_CFG_*`. No key option.

#### 11. `commands/codex.md`, `commands/codex-search.md`, `commands/codex-review.md`, `commands/codex-models.md` (Create)

*   **Type / Scope**: Slash command prompts.
*   **Proposed Changes**: Same flags as agy (`--digest`, `--no-digest`,
    `--model`, `--effort`). `codex-review` runs `review` with `deny_exec`.
    `codex-models` calls `codex_run` with an invalid model and prints the live
    ids. `allowed-tools` names `mcp__plugin_codex-subagent_codex-subagent__codex_run`.

#### 12. `skills/codex-subagent/SKILL.md` (Create)

*   **Type / Scope**: Routing skill, one screen.
*   **Proposed Changes**: When to use `codex_run`, the task types, tiers,
    `read_only`, `deny_exec`, and the auth hint.

#### 13. `README.md` (Create)

*   **Type / Scope**: User documentation.
*   **Proposed Changes**: Prerequisites (`codex`, `codex-acp`, a login or a
    key), installation, the tier table, the mode table, auth order, the
    `agy_*` to `codex_*` error code table, the contract delta list against
    `agy_run`, the `~/.codex` cost warning, pinned versions, the agy baseline
    commit, configuration, and development steps. Every claim matches the
    source or a fixture.

#### 14. `docs/designs/codex-subagent.md` (Create)

*   **Type / Scope**: Final design document.
*   **Proposed Changes**: This draft after review. `concepts_brief.md` and
    `design_draft.md` are working files and are not shipped.

#### 15. `.github/workflows/ci.yml` (Create)

*   **Type / Scope**: CI workflow.
*   **Proposed Changes**: Node 20 and later; `npm ci`, `npm run ci`, a dist
    drift check, and the grep gate in the verification plan.

### Verification Plan

*   **Compilation/Build**: `npm run typecheck`; `npm run build`, then
    `git diff --exit-code dist/server.cjs` after the bundle is committed.
*   **Unit and end-to-end tests**: `npm test` (no credentials, no network).
    Mutation check: change one rule (return `allow_once` for a permission
    request, or use the wrong mode for `review`) and confirm the named test
    fails, then restore.
*   **Static gates**: `grep -R -n -i -E 'gemini|antigravity|agy|bwrap|autofs|hydrogen|neon|carbon|orchestrator' src package.json`
    returns nothing. A positive control (a planted string) proves the grep
    fires. `claude plugin validate . --strict` passes.
*   **Secrets**: the canary test passes. A scan of `tests/fixtures` for key and
    token patterns finds only the `sk-REDACTED` marker.
*   **Live smoke** (real `codex-acp`, ChatGPT login, tier `luna`, low effort,
    temp directory): cold `search`; warm follow-up; `review` with `read_only`
    that tries a write (file absent); `code` write in a temp directory;
    `timeout_ms` with `partial_response`; stale model; `astra`;
    `json_schema`; `/codex-models`; kill the child then follow up
    (`session/load` path); no login with an empty `CODEX_HOME`
    (`auth_required`). The API-key path is reported unavailable unless a key
    is set.
*   **Test coverage requirement**: no percentage. Each listed behaviour has a
    named test.

--------------------------------------------------------------------------------

<!-- Provenance: Indicates initial structural drafting via EGM. -->

*Drafted with EGM*
