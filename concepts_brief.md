# codex-subagent

* **Author:** dd
* **Date:** 2026-12-04

## Overview

`codex-subagent` is a Claude Code plugin that runs OpenAI Codex models as warm,
multi-turn subagents. It is a standalone sibling of `agy-subagent`, which does
the same for Google Antigravity (`agy`) models. It lives in
`~/Gemini/codex-subagent`.

The plugin exposes one MCP tool, `codex_run`, and four slash commands:
`codex`, `codex-search`, `codex-review` and `codex-models`. `codex_run` keeps
the `agy_run` contract: `task_type` (search, review, code), `model`,
`thought_level`, `session_id`, `digest`, `skill`, `json_schema` with
`structured_output`, `deny_exec`, `timeout_ms` with `partial_response`, and
the same result and error envelopes.

The server drives `codex-acp` (package `@agentclientprotocol/codex-acp`, which
wraps `codex app-server`) over the Agent Client Protocol, in the same way that
`agy-subagent` drives `agy acp --sandbox`.

Models are chosen by tier. The owner mapped Gemini tiers to OpenAI tiers as
hydrogen = luna, neon = terra, carbon = sol, with astra as an extra top tier.
The default for all three task types is luna. Tier aliases resolve against the
live model list that `codex-acp` returns at runtime. The plugin hard-codes no
model ids, because Codex model names change every few weeks.

The plugin works with both billing modes: a ChatGPT subscription login and an
API key (`CODEX_API_KEY`, then `OPENAI_API_KEY`).

## Analysis

All seven review lenses ran. None of them could check `codex-acp` live, because
it is not installed on this machine. Every statement about `codex-acp` below
comes from its README and docs, not from a recorded session. The reviewers read
the agy-subagent source (acp.ts, routing.ts, server.ts, the fake ACP server and
the tests).

**How much code carries over.** About 70 to 85 percent of `acp.ts` and about
55 percent of `routing.ts` is generic ACP plumbing: the child process
transport, request ids, cancel and orphan handling, shutdown, request
validation, digest and JSON-schema checks. About 140 lines are agy-only and
get deleted: the bwrap and autofs mount code, the system-prompt-append check,
and `tests/sandbox-wrap.test.ts`. Another 200 to 300 lines need a rewrite:
model resolution, the failure-text parser, the error hints, and the default
command.

**Contradictions under the four fixed decisions.** The inventive-catalyst lens
found no false compromise in the owner's decisions themselves. The conflicts sit
underneath them:

1. *Permission mode is never pinned.* `codex-acp` sets its sandbox mode once per
   process (`INITIAL_AGENT_MODE`), but `deny_exec` is a per-call flag on one
   shared child process. If the user's `config.toml` already grants full
   access, a `review` turn would run with it. The reviewers recommend a private
   table `(task_type, deny_exec) -> mode`, set and verified on every turn, and
   never `agent-full-access`.
2. *`deny_exec` changes meaning.* In agy it rejects only shell execution and
   leaves edits alone. A Codex read-only mode also blocks edits. Codex also
   reads files through shell commands, so rejecting `execute` may break every
   review. The agy warning "deny_exec was not enforced" would fire almost every
   time and must be removed or redefined.
3. *Live resolution versus silent fallback.* agy trusts a successful
   `set_config_option` and reports the requested model. `codex-acp` skips
   unknown or stale values without an error, so the reported model could be
   wrong while the call succeeds. The fix is to read the value back after every
   set, report what was observed, and return `model_not_found` on a mismatch.
4. *No name pattern for tiers.* Tier words are not in model ids, and two name
   generations exist (`gpt-5.6-*` and `gpt-6.x-*`). A rule is needed: a data
   file of patterns, the newest version wins, never move up a tier silently,
   and name the fallback when luna is absent. The `orchestrator` alias has no
   Codex equivalent and must say which error it returns now.
5. *Authentication is a new state machine.* agy never calls `authenticate`. In
   Codex the server must read the advertised auth methods, apply a precedence
   between a saved login and API-key variables, and map auth failures to a new
   `auth_required` error. The fake ACP server in agy uses the code `-32000` for
   generic failures, so a plain copy would turn a missing login into
   `protocol_error`. A stray `OPENAI_API_KEY` in the environment could bill the
   API when the user expects subscription billing. The child must run with
   `NO_BROWSER=1`, and the error must be cleared by a retired child so a
   re-login works without a restart.
6. *Secrets can leak through the error path.* `protocol_error` embeds the tail
   of the child's stderr, and the log file can carry it. Keys need redaction at
   write time and a test that plants a key and scans the result, the log and
   the stderr tail.
7. *Native Codex subagent sessions break turn matching.* agy drops updates from
   unknown session ids. Codex reports its own subagents as child sessions, so
   their updates, tool calls and usage would be lost unless the runner links
   child sessions to the parent turn, or disables subagents.

**Parts of the contract that do not transfer as written:**

* `search` has no confirmed backing. The agy hint names a tool, `search_web`,
  that exists only in agy, and Codex web search may need configuration.
* `/codex-models` has no source. agy has `agy models`; Codex has no equivalent
  command that the reviewers could confirm.
* `thought_level` maps to `reasoning_effort`, whose valid set depends on the
  model (low, medium, high, xhigh, max, ultra). The fixed list in
  `routing.ts` would reject `max` and `ultra`.
* `skill` and `review_skill` mean "read this skill file" in agy. Codex has its
  own `/skills`.
* `json_schema` will fail more often. Codex narrates between tool calls, and
  agy joins all text chunks into one reply.
* `usage` may be null or may carry context sizes, not token counts.
* ACP protocol versions 1 and 2 differ in method names. agy ignores the
  negotiated version.
* The error codes `agy_missing` and `agy_unauthenticated` need Codex names
  (`codex_missing`, `auth_required`). Callers that switch on `agy_*` codes need
  a mapping table.

**Ideal Final Result.** The `agy_run` contract holds on Codex with no
agy-specific code left, every claim about `codex-acp` rests on a recorded
transcript, and nobody can silently get a different model, a wider sandbox or a
different bill than the one they asked for.

## Spike Results (2026-12-04, codex-acp 2.2.2, ACP protocol version 1)

The spike ran the installed `codex-acp` over stdio. Redacted recordings are in
`tests/fixtures/`, and the harness is `tests/record.mjs`. Full findings are in
the comments on beads ticket `cdx-9qq.1`.

These findings answer review objections with evidence:

* **Model errors are loud.** Setting an unknown model or effort with
  `session/set_config_option` returns JSON-RPC `-32602 Invalid params`. It does
  not skip silently. The prompt result names the model that ran in
  `_meta.quota.model_usage[].model`, so the reported model can be read back.
* **Live model ids today:** `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`,
  `gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`. There is no
  `astra` and no `gpt-6.1-luna`. The newest-version rule gives luna =
  `gpt-6-luna`, terra = `gpt-6.1-terra`, sol = `gpt-6.1-sol`, and astra =
  `model_not_found` on this account.
* **Modes work per session on one child process.** A read-only session could
  not create a file while a workspace-write session on the same child could.
  The default mode is `agent` ("Auto review"), not `workspace-write`, so the
  server must set the mode itself.
* **No permission requests fired** in read-only or workspace-write mode for
  commands, edits or network access. The sandbox blocks silently ("Read-only
  file system"). This makes a mode-based `deny_exec` real enforcement, and it
  also blocks edits.
* **`session/load` works** (about 0.4 s) but resets model, effort and mode to
  defaults (`gpt-5.6-sol`, `medium`, `agent`). All three must be set again.
* **Cancel is immediate:** the prompt returns `stopReason: "cancelled"` with no
  extra delay.
* **Web search works** in read-only and workspace-write mode and is reported as
  a tool call of kind `search`.
* **Auth:**
  * No login gives `-32000 "Authentication required"` at `session/new`.
  * An expired ChatGPT refresh token gives `-32603 "failed to load workspace
    requirements"` at `session/new`, although `codex login status` still says
    "Logged in".
  * A stray `OPENAI_API_KEY` is ignored while a login is valid.
  * `authenticate` with `api-key` returns success even for a bogus key. The
    failure appears later, at `session/prompt`, as `-32000`.
  * Setting `NO_BROWSER=1` hides the ChatGPT auth method, so the server must
    not set it.
  * A valid API key was not available, so that path is not observed.
* **Hazard found:** Codex loads the user's `~/.codex` skills and `AGENTS.md`. A
  one-line task read a skill file and used 193,000 tokens in 30 seconds. A bare
  prompt costs about 35,000 input tokens.
* **Not observed:** child (subagent) sessions. They are opt-in through a client
  capability that the server does not send.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * One MCP tool `codex_run` with the `agy_run` input and result shapes, plus
    four slash commands.
  * Tier aliases (luna, terra, sol, astra) resolved against the live model
    list; default luna for search, code and review.
  * Both billing modes: ChatGPT subscription login and API key.
  * Warm multi-turn sessions, timeout with partial reply, cancel, `digest`,
    `json_schema`, `deny_exec`.
  * Tests that need no credentials, using a fake ACP server built from
    recorded transcripts.
* **Out-of-Scope Non-Goals:**
  * The agy bwrap and autofs sandbox workaround.
  * An `orchestrator` alias.
  * A browser login flow inside the MCP server.
  * Sharing code with `agy-subagent` through a common package (decision: a
    standalone copy).
  * Changing anything in `~/Gemini/agy-subagent`.

## Alternatives Weighed

None of these is rejected yet. The reviewers asked for a written reason for
each before building.

* **`codex mcp-server`** (Codex's own MCP server). From memory it offers a
  `codex` tool and a `codex-reply` tool. Not tested. It probably lacks tier
  aliases, `digest`, `json_schema` validation, `deny_exec` and typed errors.
  A 30-minute spike would settle whether the port is justified.
* **The existing `Codex Developer` agent in the Claude Code harness.** Not
  compared. It needs no new code, and its result does not have the `agy_run`
  shape.
* **Raw `codex app-server`.** It offers a per-turn sandbox and approval
  policy, a model list call, and native output schemas. The cost is a new
  runner protocol instead of ACP.
* **Shared core with agy-subagent.** Decided against by the owner: a
  standalone copy. The reviewers suggest guardrails: record the agy baseline
  commit, keep generic ranges byte-identical, and put all provider-specific code
  in one `provider.ts` file.
* **Write fresh and smaller** (one child process, in-memory sessions, no crash
  recovery, no sibling-safe retirement). Raised by one lens. Another lens
  prefers reusing the lifecycle code unchanged. Open.

## Key Decisions & Staging for Next Steps

**Decided by the owner:**

* Standalone sibling project, plugin name `codex-subagent`, tool `codex_run`.

* Same contract as `agy_run`, plus the slash commands.

* Tier-matched OpenAI models: hydrogen = luna, neon = terra, carbon = sol,
  default luna; astra is the extra top tier.

* Both subscription and API-key billing must work.

* `deny_exec` keeps the agy meaning (deny shell execution only, never edits).
  It is best effort: the server rejects every execute permission request, and
  the result carries a "deny_exec was not enforced" warning when Codex sent no
  request. A new boolean parameter `read_only` maps to the Codex `read-only`
  session mode, which blocks edits and writes. (Decided 2026-12-04.)

* Default session mode when `read_only` is not set: `review` and `code` use
  `workspace-write`, because a review may have to run tests. `search` uses
  `read-only` (assumption by the author: search needs no commands, and web
  search was verified to work in `read-only`; the owner may overrule). The
  server never selects `agent` or `agent-full-access`. (Decided 2026-12-04.)

* Auth order: a saved ChatGPT login first, then `CODEX_API_KEY`, then
  `OPENAI_API_KEY`. The server calls `authenticate` with the key only when
  there is no login. (Decided 2026-12-04.)

* `/codex-models` calls `codex_run` with an invalid model and prints the live
  ids from the `model_not_found` message. It costs no tokens and adds no tool
  or server mode. The other options (a listing mode, a second tool) add
  surface. (Decided 2026-12-04.)

* Error codes: `agy_missing` becomes `codex_missing` and `agy_unauthenticated`
  becomes `auth_required`. The other codes stay. The README carries a table
  that maps old names to new ones. (Decided 2026-12-04.)

* Scope: feature parity means the same observable behaviour as agy-subagent
  (warm sessions, transparent crash recovery, sibling-safe cancel, concurrent
  sessions, `session_busy`, timeouts with partial replies). It does not require
  the same runner code. (Decided 2026-12-04.)

**Open, needing an owner decision:**

None.

**Before design freeze (all seven lenses):**

* Done (2026-12-04): recorded redacted transcripts from `codex-acp` 2.2.2. See
  "Spike Results". Child sessions and a valid API key were not observed.
  The fake server will replay these recordings.
* Not done: spikes on `codex mcp-server` and `Codex Developer`. The owner chose
  the ACP route, so both stay "not evaluated" in Alternatives Weighed.

**Acceptance criteria suggested by the reviewers:** cold and warm calls pass on
a ChatGPT login; the same on an API key; `auth_required` when neither exists;
`deny_exec` blocks both a write and a shell command; a stubbed model list
without luna gives a defined result; a planted key never appears in the result,
the log or the stderr tail; the suite runs with no credentials.

**Build order if approved:** copy the scaffold and keep the agy test suite
green on the copy; run the spikes and write a design addendum; rewrite
`routing.ts`; adjust `acp.ts`; rebuild the fake server and the end-to-end
tests; update `server.ts` and `plugin.json`; write commands, docs, CI and the
bundle; run a gated live smoke test.

## Decisions after design review (2026-12-04)

The owner made these decisions in chat on 2026-12-04, after the two review
rounds of `docs/designs/codex-subagent.md`. The older text above stays as
written. Where an item below conflicts with it, the item below wins.

Round 1, owner answers Q1 to Q8:

1. Q1: `deny_exec` is accepted for `agy_run` compatibility and has no effect.
   The server adds no warning and drops the `DENY_READONLY_EXEC` setting.
   `read_only` is the only hard switch. `/codex-review` runs in
   `workspace-write`, with a prompt line that asks for no edits. This
   supersedes lines 219-223.
2. Q2: smaller auth flow. The server sends `authenticate` with `api-key` at
   most once per child, and only after a session setup call fails with
   "Authentication required". It never authenticates or retries at
   `session/prompt`.
3. Q3: alternatives. `codex mcp-server` is evaluated from OpenAI's docs and
   the local CLI. The `Codex Developer` agent is not evaluated. The design
   says "rejected by the owner" only where this brief records the decision.
4. Q4: the design's Risks section names only mitigations that the design
   already contains. A risk with none is marked accepted.
5. Q5: the agy model aliases `hydrogen`, `neon`, `carbon` and `orchestrator`
   are not accepted. They return `model_not_found` like any unknown name.
6. Q6: the default `thought_level` per task type is agy's (`search` medium,
   `review` high, `code` medium). The server checks every value against the
   live `reasoning_effort` list of the model.
7. Q7: the test fake is a port of agy's scripted `tests/fake-acp.mjs`, with
   Codex shapes from the fixtures. The test plan gives one disposition per
   agy test.
8. Q8: a cold load (a `session_id` that the server has no record of) runs in
   `read-only` unless the call sets `read_only` or `task_type`.
9. Reading of Q2, confirmed: after `authenticate`, the server repeats the
   failed setup call (`session/new` or `session/load`) once. Without that
   repeat, the API-key path could never start a session.
10. Reading of Q6, confirmed: the `--effort` flag of the slash commands keeps
    its agy name. The rule "one name per idea" (`thought_level`) covers prose
    only.

Round 2, owner decisions D1 to D3:

11. D1: Alternative E (the `Codex Developer` agent) stays "not selected, not
    evaluated". The design makes no claim about other Codex plugins for
    Claude Code.
12. D2: the server accepts only `CODEX_API_KEY` for the `api-key` auth
    method. It does not read or use `OPENAI_API_KEY`. The aim is the least
    risk that a stray key bills the API. The cost: a user who has only
    `OPENAI_API_KEY` set must also set `CODEX_API_KEY`. This supersedes
    lines 231-233 and the variable order on line 31. Evidence: a stray key
    was ignored while a login was valid (line 154;
    `tests/fixtures/q13-key-and-login.ndjson:4` reports `kind` `account`),
    and `codex-acp` uses `CODEX_API_KEY` before `OPENAI_API_KEY`
    (`review-context/codex-acp-readme.md:51-52`).
13. D3: the session options `collaboration_mode` (`default` or `plan`) and
    `fast-mode` (`off` or `on`) are not pinned. The owner accepts the risk
    that a user's `~/.codex` config changes either one.
