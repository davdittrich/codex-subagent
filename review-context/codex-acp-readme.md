# ACP adapter for Codex CLI

Source: https://github.com/agentclientprotocol/codex-acp (fetched 2026-12-04, main branch README, saved as review context)

Use OpenAI Codex from Agent Client Protocol clients.

`codex-acp` is a stdio ACP agent server. It starts the Codex App Server, translates ACP requests into Codex operations, and maps Codex events back into the client.

## Features

* ChatGPT, API key, and client-provided custom gateway authentication.
* Preview and select model, reasoning effort, fast mode, approval, sandbox mode, and configured Codex permission profiles through session options.
* Concrete recommended model and reasoning-effort values through the opt-in AIR recommended config values capability.
* Text prompts, embedded context, images, resource links, and additional workspace directories.
* Shell command, file change, permission request, MCP tool call, terminal output, reasoning, plan, web search, image generation, image view, token usage, and review events.
* Compact file changes through the negotiated AIR diff patch extension.
* For AIR, one tool call shape with each fact in one field, as the tool call contract defines. Other clients keep the earlier fields.
* Native ACP subagent sessions with separate child histories and permissions. ACP v2 selects the standard route without capability negotiation.
* Session cursors: `cursor_update` positions and `session/fork` at a cursor.
* Editing a user message in place with `_session/rewind` for AIR.
* Mid-turn input through the _session/steering extension, with an opt-in host-owned fallback when no turn can accept it.
* Read-only session history replay through `_session/read`, without acquiring the Codex writer lock or opening the session.
* Async Codex questions as non-blocking form elicitations, with answers steered into the turn that asked them.
* Background terminal tasks with standard ACP v2 state and terminal Stop. ACP v1 retains the Air extension.
* Session-scoped long-running goals in AIR through the goal extension.
* Typed warnings and errors through the opt-in AIR session failure extension.
* A per-turn agent file-change report after capability negotiation.
* Client-provided MCP servers over stdio, HTTP, or the existing ACP connection (MCP-over-ACP).
* Slash commands: `/status`, `/mcp` (with `/mcp reconnect`), `/skills`, `/goal`, `/review`, `/review-branch`, `/review-commit`, `/compact`, and `/logout`, as well as configured skills.

## Installation

Run the published package directly: `npx -y @agentclientprotocol/codex-acp`

Or install it globally: `npm install -g @agentclientprotocol/codex-acp`, then `codex-acp --version`.

The npm package includes a compatible `@openai/codex` dependency. Set `CODEX_PATH` only when you want the adapter to run a different Codex binary.

## Authentication

The adapter advertises ACP auth methods during initialization. Clients can authenticate with:

* ChatGPT login. Set `NO_BROWSER=1` to hide this method in remote or browserless environments.
* API key via `CODEX_API_KEY` or `OPENAI_API_KEY`.
* A custom OpenAI-compatible gateway, when the client opts in to the gateway auth capability.

Clients can query authentication status before starting a session.

## Runtime options

* `CODEX_API_KEY` - API key used when the API-key auth method is selected. Takes precedence over `OPENAI_API_KEY`.
* `OPENAI_API_KEY` - fallback API key used when the API-key auth method is selected.
* `CODEX_PATH` - run a specific Codex executable instead of the bundled package dependency.
* `CODEX_CONFIG` - JSON object merged into the Codex session config.
* `MODEL_PROVIDER` - model provider to pass to Codex for new sessions.
* `DEFAULT_AUTH_REQUEST` - ACP auth request JSON used when Codex requires authentication.
* `INITIAL_AGENT_MODE` - initial mode id: `read-only`, `workspace-write`, `agent`, `agent-full-access`, or `permission-profile:<profile-id>`.
* `NO_BROWSER` - hide browser-based ChatGPT auth when set.
* `APP_SERVER_LOGS` - directory for adapter logs.

### Subagent sessions

Codex subagents are reported as ACP child sessions. A v1 client opts in with `clientCapabilities.subagents: {}` during `initialize`. A v2 client gets them without negotiation. The adapter announces each child with `subagent_update`, reports delegated tasks as `session_message`, and references children from collaboration tool calls with `session` content. A client can cancel a child's current work with `session/cancel`.

Without either contract, the subagent lifecycle stays an ordinary ACP tool call.

### Background work

ACP v2 shows detached children and background terminals in the session's `background` list. Clients can stop a listed terminal without cancelling the foreground turn.
