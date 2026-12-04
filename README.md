# codex-subagent

`codex-subagent` is a Claude Code plugin that runs OpenAI Codex models as
multi-turn subagents. It exposes one MCP tool, `codex_run`, and four slash
commands: `/codex-subagent:codex`, `/codex-subagent:codex-search`,
`/codex-subagent:codex-review` and `/codex-subagent:codex-models`.

Claude Code's own subagents run Anthropic models only. This plugin gives
Claude Code the contract of its sibling `agy-subagent` for Codex: `task_type`
routing, warm sessions with crash recovery, timeouts that return a partial
reply, `digest`, `json_schema` validation, and typed errors. The server starts
one `codex-acp` child process (package `@agentclientprotocol/codex-acp`, which
wraps `codex app-server`) and talks to it over the Agent Client Protocol.

The design, with the evidence for each claim below, is in
[docs/designs/codex-subagent.md](docs/designs/codex-subagent.md).

## Prerequisites

- Node.js 20 or newer.
- `codex-acp` on `PATH`.
- A Codex login (`codex login`, a ChatGPT subscription) or an API key in
  `CODEX_API_KEY`.

## Installation

The repository ships a committed CommonJS bundle (`dist/server.cjs`), so the
plugin needs no local build. Load it from a clone:

```bash
claude --plugin-dir /path/to/codex-subagent
```

Run a command in its namespaced form, for example
`/codex-subagent:codex <task>`.

After a marketplace install, rollback is
`claude plugin uninstall codex-subagent`. The repository has no published
marketplace slug yet (owner to set). The plugin uses its own
names (`codex-subagent`, `codex_run`, `CODEX_SUBAGENT_*`), so it runs next to
`agy-subagent`.

## Tiers

Callers pick a model by tier: `luna`, `terra`, `sol` or `astra`, lowest first.
The plugin contains no OpenAI model ids. The server resolves each tier against
the live model list that `codex-acp` returns. The list depends on the account
and the auth method.

A tier word matches a live id when it is a whole hyphen-separated part of the
id. Among matches, the highest version wins. An id that equals a live id passes
through unchanged. Anything else returns `model_not_found` and lists the live
ids. With no `model`, the default is `luna` for all three task types. If no
live `luna` exists, every call without `model` returns `model_not_found`.

| Tier | ChatGPT login list | API-key list |
| --- | --- | --- |
| `luna` | `gpt-6-luna` | `gpt-6-luna` |
| `terra` | `gpt-6.1-terra` | `gpt-5.6-terra` |
| `sol` | `gpt-6.1-sol` | `gpt-6.1-sol` |
| `astra` | `model_not_found` | `gpt-6-astra` |

The two lists come from one spike on 2026-12-04:

- ChatGPT login: `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-6-luna`,
  `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`.
- API key: `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`,
  `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`.

The `luna` and `sol` cells of the API-key column follow from the rule; the
spike did not resolve them. `gpt-5.5` has no tier word. Pass its exact id.
The agy names `hydrogen`, `neon`, `carbon` and `orchestrator` return
`model_not_found`.

## Session mode

The session mode is the only sandbox control. The first matching row wins.

| Case | Session mode |
| --- | --- |
| `read_only: true` | `read-only` |
| `read_only: false` | `workspace-write` |
| the call sets `task_type: "search"` | `read-only` |
| the call sets `task_type: "review"` or `"code"` | `workspace-write` |
| follow-up on a known session (warm, or reloaded after a crash) | the mode stored with that session |
| `session_id` that is not a known session (cold load) | `read-only` |
| new session, no `task_type` (the default task type is `code`) | `workspace-write` |

The server sets the mode on every turn and reads it back. If it does not hold,
the call returns `protocol_error` and sends no prompt. The server never selects
`agent` or `agent-full-access`.

In `read-only` a write does not happen, and a refused command may leave no
`execute` call in `tool_calls`. A read outside the workspace works, and so does
web search. No record shows whether Codex runs shell commands in this mode
(`docs/live-smoke.md`, item 3).

## `thought_level`

`thought_level` maps to Codex's `reasoning_effort`. The defaults are `search`
`medium`, `review` `high` and `code` `medium`. A value you pass is checked
against the live list of the session's model, after the model is set. A value
outside the list returns `invalid_request` and names the live values. The list
depends on the model: `gpt-5.6-sol` offers `low` to `ultra`, and `gpt-6-luna`
offers `low` to `max`.

The server rejects `ultra`: Codex uses it for automatic task delegation, and
the cost and behaviour of that work are untested.

## Authentication

Codex accepts a saved ChatGPT login or an API key. The server uses only
`CODEX_API_KEY`. Keys are not plugin options; set them in the environment.

- A valid login works with no extra step. A key in the environment is then
  ignored.
- If a session setup call fails with "Authentication required" and
  `CODEX_API_KEY` is set, the server sends `authenticate` once and repeats the
  setup call once.
- Any other "Authentication required" error returns `auth_required`. At
  `session/prompt` the server neither authenticates nor retries. An invalid key
  passes `authenticate` and fails at the first prompt.
- `OPENAI_API_KEY` alone is not used. If you have only that variable, set
  `CODEX_API_KEY` as well.
- After `auth_required` the server retires the child. The next call starts a
  new one, which reads the login again.
- Every success result carries `auth_method`: `chatgpt`, `api-key` or
  `unknown`. The server never reads `~/.codex/auth.json`, and never returns the
  account email or plan.

## Differences from `agy_run`

This is the list of contract and behaviour changes.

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

## Errors

| Code | When |
| --- | --- |
| `invalid_request` | bad input, `ultra`, `thought_level` not in the live list, a `session_id` that `codex-acp` does not know |
| `codex_missing` | the `ACP_CMD` binary is not found |
| `auth_required` | no login and no `CODEX_API_KEY`, expired login, rejected key |
| `model_not_found` | unknown model or tier |
| `session_busy` | second call on a running session |
| `quota_exhausted` | text matching `HTTP 429` or `quota exceeded` |
| `timeout` | `timeout_ms` reached; see `partial_response` |
| `protocol_error` | wrong protocol version, mode set did not hold, other ACP failure |
| `schema_mismatch` | final message fails `json_schema` |

## Costs and privacy

The `codex-acp` child inherits your `~/.codex` skills and `AGENTS.md`. They
add tokens and steer each turn. In the spike, a one-word reply cost 34,927
tokens on `gpt-5.6-sol`, and a one-line file task cost 192,941 tokens on
`gpt-6-luna`. Each figure is one turn on one user's `~/.codex` with `codex-acp`
2.2.2. Parallel calls use the same ChatGPT usage window as your own Codex work.
Those instructions can also make Codex skip an edit that the sandbox allows. In
the live smoke, two of four `code` turns wrote no file and cited a ticket rule
in the user's `AGENTS.md`.

The model can read any file you can read, and Codex can put key text into a
reply. The server redacts the exact value of `CODEX_API_KEY` and of
`OPENAI_API_KEY`, and `sk-` tokens of 6 or more key characters, from error
messages, the stderr tail and the log file. It does not redact Codex's masked
form of a key, `Bearer` tokens, or model output (`response`,
`partial_response`, tool call titles).

## Configuration

Each setting is a plugin option, which Claude Code exports as
`CODEX_SUBAGENT_CFG_<NAME>`. An empty option falls through to the variable
`CODEX_SUBAGENT_<NAME>`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `ACP_CMD` | `["codex-acp"]` | JSON array: the command that starts `codex-acp` |
| `CANCEL_GRACE_MS` | `5000` | wait for a cancelled turn before the child is retired |
| `REVIEW_SKILL` | none | Codex skill for `review` turns that pass none |
| `LOG_FILE` | none | path of a JSONL lifecycle log; no log when unset |

## Tested versions

`codex-acp` 2.2.2 and `codex-cli` 0.174.0. The server enforces only ACP
protocol version 1.

## Port from `agy-subagent`

The plugin is a standalone copy of `agy-subagent`, not a shared package. The
agy baseline is commit `504ae4b`. To list agy changes that still need a manual
port, run:

```bash
git -C ~/Gemini/agy-subagent log --oneline 504ae4b..HEAD -- src tests
```

## Development

```bash
npm ci
npm run ci                       # typecheck, then tests (build runs first)
rumdl check .                    # Markdown lint
claude plugin validate . --strict
```

`npm test` needs no credentials and no network. It runs against
`tests/fake-acp.mjs`, a fake ACP server built from the recordings in
`tests/fixtures/`. `tests/record.mjs` recorded them. A re-recording brings
back the plan names that the fixtures no longer hold; the privacy check in CI
catches that. Commit `dist/server.cjs` after each source change: CI fails when
the committed bundle differs from a fresh build.
