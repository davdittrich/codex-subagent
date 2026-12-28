# codex-subagent

Run OpenAI Codex models as subagents inside Claude Code, agy, Qwen Code and pi.

`codex-subagent` is a plugin that adds one MCP tool, `codex_run`. Your coding
agent hands a task to Codex, reads the answer, and continues the same Codex
session on the next turn. Four slash commands call the tool for you:
`/codex-subagent:codex`, `/codex-subagent:codex-search`,
`/codex-subagent:codex-review` and `/codex-subagent:codex-models`.

The server starts one `codex-acp` child process (package
`@agentclientprotocol/codex-acp`, which wraps `codex app-server`) and speaks the
Agent Client Protocol (ACP) to it over stdio.

What you get:

- Task routing by `task_type`: `search`, `review` or `code`.
- Warm multi-turn sessions that survive a child crash.
- A timeout that returns the partial reply instead of nothing.
- `digest` mode for short answers, and `json_schema` validation for structured
  output.
- Typed errors, each with a hint for the next step.

## Prerequisites

- Node.js 20 or newer.
- `codex-acp` on your `PATH`.
- A Codex login (`codex login`, with a ChatGPT subscription) or an API key in
  `CODEX_API_KEY`.

## Install

Install the plugin in the agent that calls `codex_run`: Claude Code, agy, Qwen
Code or pi. Do not add it to Codex. An agent must not call itself, so the server
hides `codex_run` from Codex. It also hides `codex_run` from an agent that works
on a task for Codex. For this, each agent on the way must pass
`CODEX_SUBAGENT_DEPTH` on.

The repository ships a built bundle (`dist/server.cjs`), so nothing needs a
local build.

### Claude Code

Add the repository as a marketplace, then install the plugin:

```bash
claude plugin marketplace add davdittrich/codex-subagent
claude plugin install codex-subagent@codex-subagent
```

To try it from a clone, or to remove it:

```bash
claude --plugin-dir /path/to/codex-subagent
claude plugin uninstall codex-subagent
```

### agy

```bash
agy plugin install https://github.com/davdittrich/codex-subagent
```

A headless run (`agy -p`) cannot ask you for permission. For such runs, add
`"mcp(codex-subagent/*)"` to `permissions.allow` in
`~/.gemini/antigravity-cli/settings.json`.

### Qwen Code

```bash
qwen extensions install https://github.com/davdittrich/codex-subagent:codex-subagent
```

Qwen Code ends an MCP call after 10 minutes by default.

### pi

```bash
pi install git:github.com/davdittrich/codex-subagent
```

### In every agent

- Pass `cwd`, the absolute path of your project, when you start a session.
  agy starts the server in the plugin directory. There, a call without `cwd`
  returns `invalid_request`.
- The skill `codex-subagent` tells the agent when and how to call `codex_run`.
  The slash commands work in Claude Code, Qwen Code and pi.
- Plugin options exist only in Claude Code. In the other agents, set the
  `CODEX_SUBAGENT_<NAME>` variables before you start the agent. See
  [Configuration](#configuration).

## Quick look

One `codex_run` call with `task_type: "search"` and `digest: true`, from a real
run on v0.1.0 (the `session_id`, token counts and URL are shortened):

```json
{
  "session_id": "01a242fa-…",
  "model": "gpt-6-luna",
  "thought_level": "medium",
  "auth_method": "chatgpt",
  "response": "Amsterdam is currently about 7°C and overcast, with a light easterly wind around 10–12 km/h. [LiveWeather.cam](…)",
  "tool_calls_count": 2,
  "duration_ms": 9531,
  "stop_reason": "end_turn"
}
```

Pass the same `session_id` on the next call to continue the conversation.

## How a call runs

1. **Lazy start.** The first `codex_run` starts one `codex-acp` child and sends
   `initialize`. Later calls and concurrent sessions share that child until
   the MCP connection closes.
2. **Warm follow-ups and crash recovery.** A `session_id` reuses the cached
   session. If the child died, the server starts a new one, runs
   `session/load`, drops the replayed history, and sets the mode, `model` and
   `thought_level` again.
3. **Cancellation.** When the caller aborts or `timeout_ms` runs out, the server
   sends `session/cancel` and waits `CANCEL_GRACE_MS` (default 5 s). If the
   child stalls while other turns still run, the server retires that child. The
   other turns finish, and the next call starts a fresh one.
4. **Reply shaping.** Before each prompt the server appends the `digest`,
   `skill` and `json_schema` instructions. With `json_schema`, the server
   checks the reply and returns `schema_mismatch` on a failure.

## Tiers

Pick a model by tier: `luna`, `terra`, `sol` or `astra`, lowest first. The
plugin holds no OpenAI model ids. The server resolves each tier against the live
model list that `codex-acp` returns, and that list depends on your account and
auth method.

A tier word matches a live id when it is a whole hyphen-separated part of the
id. Among matches, the highest version wins. An exact live id passes through
unchanged. Anything else returns `model_not_found` and lists the live ids. With
no `model`, a new session uses `luna`, and a follow-up keeps its session's
model. If no live `luna` exists, a new session without `model` returns
`model_not_found`.

On 2026-12-04 the two account types listed these models:

- ChatGPT login: `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-6-luna`,
  `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`.
- API key: `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`,
  `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`.

`gpt-5.5` has no tier word, so pass its exact id.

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
the `agent` or `agent-full-access` modes.

In `read-only` a write does not happen, and a refused command may leave no
`execute` call in `tool_calls`. A read outside the workspace works, and so does
web search. Whether Codex runs shell commands in this mode is not recorded
(`docs/live-smoke.md`, item 3). `deny_exec` is accepted and has no effect;
`read_only` is the only hard switch. The server rejects every permission
request. A turn with a rejected request names the tool in `warnings`, on success
and on error.

MCP servers run outside the Codex sandbox, and Codex can ask before an MCP tool
call. To trust a tool, set its `approval_mode = "approve"` under
`mcp_servers.<server>.tools.<tool>` in your
[Codex config](https://developers.openai.com/codex/config-reference). It then
runs in `read-only` sessions too, outside the sandbox. Some Codex versions still
ask ([openai/codex#20289](https://github.com/openai/codex/issues/20289)).

## `thought_level`

`thought_level` maps to Codex's `reasoning_effort`. The defaults are `medium`
for `search`, `high` for `review` and `medium` for `code`. A follow-up without
`thought_level` keeps its session's level. The server checks a value you pass
against the live list of the session's model, after it sets the model. A value
outside the list returns `invalid_request` and names the live values. The list
depends on the model: `gpt-5.6-sol` offers `low` to `ultra`, and `gpt-6-luna`
offers `low` to `max`.

The server rejects `ultra`. Codex uses it for automatic task delegation, and the
cost and behaviour of that work are untested.

## Timeouts

`codex_run` sets no timeout of its own. Pass `timeout_ms` to cap a turn. A real
review reads many files and can run for a minute or more, so a short cap cuts it
off. On a timeout the error is `timeout`. `partial_response` holds any text that
Codex had already sent.

## Sessions

Omit `session_id` and Codex starts a fresh session with no earlier context.
Pass the `session_id` from an earlier result and the call continues that
session: history carries over and grows each turn. The server keeps sessions in
memory until the MCP connection closes. To start clean, omit `session_id`. A
second call on a session that is still running returns `session_busy`.

## Output control

- `digest` (boolean): asks for findings with `file:line` references and no
  file echoes.
- `skill` (string): one or more skills that Codex has installed, as `skill` or
  `plugin:skill`, separated by spaces or commas. The server drops a leading `/`
  or `$` and repeated names. A name takes 1 to 100 characters of
  `[A-Za-z0-9_.:-]`; otherwise the call returns `invalid_request`. The server
  tells Codex to read each `SKILL.md` and follow the skills in that order. If
  Codex lacks one, the instruction is to do no work and to reply
  `SKILL_NOT_FOUND` with every missing name. Codex reads skills from
  `~/.codex/skills`.
- `json_schema` (object): the server checks the reply against the schema and
  returns the parsed value in `structured_output`. The reply must be bare JSON
  or one fenced `json` block; prose around it fails. A failing reply returns
  `schema_mismatch`, and the session stays usable for a follow-up. Codex cannot
  enforce a schema, so the check runs after the reply arrives.
- `verbose` (boolean): adds a `tool_calls` summary to the result.

## Slash commands

Claude Code shows plugin commands with the plugin prefix.

| Command | Action |
| --- | --- |
| `/codex-subagent:codex [/skill ...] [--digest] <task>` | Run `codex_run` with the default task type. No digest unless you pass `--digest`. |
| `/codex-subagent:codex-search [/skill ...] [--digest] <question>` | Run a `search` turn and keep every source URL. No digest unless you pass `--digest`. |
| `/codex-subagent:codex-review [/skill ...] [--no-digest] <target>` | Run a `review` turn. Digest on unless you pass `--no-digest`. |
| `/codex-subagent:codex-models` | List the live model ids. |

The three task commands also accept `--model <tier|id>` and
`--effort <level>`. The values go to `codex_run` as `model` and
`thought_level`, so the flag is `--effort` and the tool parameter is
`thought_level`. Without a flag, the routing defaults apply. The last flag of
each kind wins.

`/codex-subagent:codex-review` runs in `workspace-write` mode so the reviewer
can run tests, and its prompt starts with "Do not create, edit or delete
files." Without a skill, the command asks for a critique with verified bugs and
risks and `file:line` evidence. The `REVIEW_SKILL` setting supplies default
skills.

### Skills in a command

The task, search and review commands take any number of skills before the text,
for example `/codex-subagent:codex-review /kaizen /good-code src/acp.ts`. The
names here are examples: any skill that Codex has installed works. Codex follows
them in the order you typed. A skill typed before the command stays with the
agent you type in.

- Claude Code removes typed skills from a command's arguments. A hook of this
  plugin, a small Node script that runs on each prompt, reads them from the
  line you typed. If you turn hooks off, name the skills in words.
- Qwen Code and pi pass the whole line to the command.
- agy has no plugin commands. Name the skills in your request: "Let Codex
  review src/acp.ts with the skills kaizen and good-code."
- End a one-part directory target with a slash, such as `/tmp/`. Without it,
  the target reads as a skill.

### Examples

#### Delegate a bounded task

```text
/codex-subagent:codex --digest --model terra List every place that spawns a child process, with file:line and the command it runs.
```

`--digest` asks for findings only: file and line, no echoed code. `--model
terra` replaces the default `luna` for this one call. The task suits a delegate:
Codex reads the whole tree, and Claude's context sees only the short list.

#### Look something up

```text
/codex-subagent:codex-search --effort high Which Node.js versions ship a stable fetch, and what changed about proxy support in v22?
```

The command runs a `search` turn in `read-only` mode and returns every source
URL as Codex wrote it, adding none. The question spans two releases, so
`--effort high` raises the level from the `search` default of `medium`. Use this
command for live facts. In one test, `/codex-subagent:codex` (task type `code`)
found no result for a weather question. `codex-search` returned a figure and a
source.

#### Review with a skill, a model, and a focused question

```text
/codex-subagent:codex-review /code-review --model sol --effort high src/acp.ts and tests/e2e.test.ts: does a timeout leave the session usable for a follow-up?
```

`/code-review` is an example: name any skill that Codex has installed. `--model
sol --effort high` buys a deeper pass for one hard question. The text after the
files narrows the review to one behavior. Codex then checks the timeout path
instead of skimming whole files. Digest stays on by default.

#### Review without a skill, and keep the full reasoning

```text
/codex-subagent:codex-review --no-digest --model terra src/routing.ts: for each input validateRequest accepts, name one value that could crash it, and write a failing test for it.
```

With no skill token, the command sends its built-in critique prompt. If you set
`REVIEW_SKILL`, the server adds those skills too. `--no-digest` lets Codex
return the test code and its reasoning in full, which a digest would cut.

#### Find the model ids

```text
/codex-subagent:codex-models
```

The command prints the live ids. Use one as the `--model` value, or use a tier
word. A wrong id returns `model_not_found` with the same list.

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

The `codex-acp` child inherits your `~/.codex` skills and `AGENTS.md`. They add
tokens and steer each turn. In one test, a one-word reply cost 34,927 tokens on
`gpt-5.6-sol`, and a one-line file task cost 192,941 tokens on `gpt-6-luna`.
Each figure is one turn on one user's `~/.codex` with `codex-acp` 2.2.2.
Parallel calls draw on the same ChatGPT usage window as your own Codex work.
Inherited instructions can also make Codex skip an edit that the sandbox allows.
In the live smoke, two of four `code` turns wrote no file and cited a ticket
rule in the user's `AGENTS.md`.

The model can read any file you can read, and Codex can put key text into a
reply. The server redacts secrets from error messages, the stderr tail and the
log file. It removes the exact values of `CODEX_API_KEY` and `OPENAI_API_KEY`,
and `sk-` tokens of 6 or more key characters. It does not redact Codex's masked
form of a key, `Bearer` tokens, or model output (`response`, `partial_response`,
tool call titles).

## Configuration

Each setting is a plugin option, which Claude Code exports as
`CODEX_SUBAGENT_CFG_<NAME>`. An empty option, or the value `inherit`, falls
through to the variable `CODEX_SUBAGENT_<NAME>`. In every other agent, set that
variable. The server also sets `CODEX_SUBAGENT_DEPTH=1` for Codex (see
[Install](#install)).

| Setting | Default | Meaning |
| --- | --- | --- |
| `ACP_CMD` | `["codex-acp"]` | JSON array: the command that starts `codex-acp` |
| `CANCEL_GRACE_MS` | `5000` | wait for a cancelled turn before the child is retired |
| `REVIEW_SKILL` | none | Codex skills for `review` turns that pass none, separated by spaces |
| `LOG_FILE` | none | path of a JSONL lifecycle log; no log when unset |

## Tested versions

`codex-acp` 2.2.2 and `codex-cli` 0.174.0. The server enforces only ACP protocol
version 1.

## Development

```bash
npm ci
npm run ci                       # typecheck, then tests (build runs first)
rumdl check .                    # Markdown lint
claude plugin validate . --strict
```

`npm test` needs no credentials and no network. It runs against
`tests/fake-acp.mjs`, a fake ACP server built from the recordings in
`tests/fixtures/`, which `tests/record.mjs` made. A re-recording brings back the
plan names that the fixtures no longer hold; the privacy check in CI catches
that. Commit `dist/server.cjs` after each source change, because CI fails when
the committed bundle differs from a fresh build. The design is in
[docs/designs/codex-subagent.md](docs/designs/codex-subagent.md).

## License

MIT
