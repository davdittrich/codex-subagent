# Comprehension Report (Stage 6, round 3)

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (FeatureRange 1-756, DetailedRange 757-1327)

Reviewer: `egm-comprehension`, status: completed. It read the whole target and its persona file, with no standard and no other file. It did not check whether the cited `concepts_brief.md` lines, fixture lines or `src` line numbers support their claims.

# FeatureRange (lines 1-756)

**What this proposes**

A Claude Code plugin, `codex-subagent`, that exposes one MCP tool, `codex_run`, and four slash commands: `/codex`, `/codex-search`, `/codex-review` and `/codex-models`. Through them Claude can run OpenAI Codex models as multi-turn subagents. The server drives one `codex-acp` child process over ACP. The tool keeps the `agy_run` contract except for one listed set of differences:
- `read_only` is a new hard sandbox switch.
- `deny_exec` is accepted but does nothing.
- Models are picked by tiers (`luna`/`terra`/`sol`/`astra`) that resolve against the live model list, with no fallback between tiers.
- `ultra` is rejected.
- The error codes are renamed.
- Success results gain `auth_method`.
- Only `CODEX_API_KEY` is used as an API key.

Authentication works with a saved ChatGPT login or with `CODEX_API_KEY`. If setup fails with "Authentication required", the server authenticates once and repeats the call once. The session mode is the only sandbox control: search and cold loads run `read-only`, while review and code run `workspace-write`. The mode is set on every turn and read back. Several behaviours are labelled as inferred and are carried as accepted risks or open questions.

**How the existing system works, per this document**

`agy-subagent` is a sibling plugin. It runs Google Antigravity models behind `agy_run` with the same structure:
- `src/server.ts` is the MCP adapter.
- `src/routing.ts` holds the pure rules.
- `src/acp.ts` holds `AcpRunner`, which owns the child process.

It provides task-type routing, warm sessions, crash recovery, timeouts that return a partial reply, `digest`/`skill`/`json_schema` output contracts, typed errors, a ladder that falls back between model tiers, permission-based `deny_exec`, and a bwrap sandbox workaround. This repository already holds edited copies of the agy sources, which typecheck, and the spike recordings in `tests/fixtures/`. On the Codex side, `codex-acp` wraps `codex app-server`. It returns the live model, mode and effort lists as session config options, replays history on `session/load`, and loads the user's `~/.codex` skills and `AGENTS.md`.

# DetailedRange (lines 757-1327)

**What this proposes**

A four-phase plan with gates:
1. A 19-row change table against cited line numbers in `src/`, a port of agy's fake ACP server with Codex shapes, and four ported test files, gated by `npm run ci`.
2. MCP description texts, the command files, `marketplace.json` and `SKILL.md`, gated by `npm run ci` and `claude plugin validate --strict`.
3. README, CI workflow, rumdl config, fixture scrub, the first commit and mutation checks.
4. A 15-item live smoke run recorded in `docs/live-smoke.md`, which is the stop point.

The plan also gives a disposition for each agy test (Port, Rewrite or Delete), a list of new tests, a coverage table, a verification list (build drift check, grep gate, secrets scan, privacy check), and an appendix on how each review item was handled.

**How the existing system works, per this document**

The repository has no commits, no tests and no fake. `tsc` passes, but `npm test` fails because `package.json` lists five test files that do not exist. agy's `tests/fake-acp.mjs` (759 lines) uses prompt markers and environment switches to script e2e behaviour. It keeps a session store in `FAKE_ACP_STATE_FILE` that survives a restart. Several runner behaviours already match the design: the env filter, the permission handler, the mode set on every turn, the retire and kill rules, `resolveModel` and `classifyError`.

# Findings

1. **Severity**: Major
   **Affected Scope**: Change table row 4 (line 778); Session mode table (lines 336-344).
   **Discrepancy Description & Rationale**: The new signature is `sessionMode({ readOnly, taskTypeExplicit, storedMode, coldLoad })`. It replaces `sessionMode(denyExec, effectiveTaskType)`. The name `taskTypeExplicit` reads as a boolean. The mode table, however, needs the task type's value to tell `search` (`read-only`) from `review`/`code` (`workspace-write`), and it also needs the default `code` for a new session. Without a value parameter, a reader cannot see how the function picks between those rows. State the type of `taskTypeExplicit`, or add the task-type value as a parameter.

2. **Severity**: Major
   **Affected Scope**: Coverage table (lines 1197-1209) against the agy test dispositions (lines 1110-1139) and the users of `FAKE_ACP_STATE_FILE` (lines 1034-1037).
   **Discrepancy Description & Rationale**: The coverage table cites "e2e defaults" for CUJ 1 and "e2e crash recovery" for CUJ 2. The state-file paragraph cites "crash recovery" and "cold load" tests. None of these four names appears in the disposition table, which claims one row per agy test (round-1 B-3), or in the new-test list. A reader cannot find the tests that cover CUJ 1, CUJ 2 or the cold-load row. The cold-load row matters most: it is the behaviour whose writes "fail with no error code" (Risks, line 709). Name these tests in one of the two lists.

3. **Severity**: Major
   **Affected Scope**: Request flow step 5 (lines 227-229); Model and tier resolution (line 260); the declined "model-list cache" (line 1313).
   **Discrepancy Description & Rationale**: The live ids are said to come only from the results of `session/new` or `session/load`. A warm follow-up skips both calls, yet it may set a new `model` (line 297). The document does not say which list resolves that model. It could be a list stored from the session's first call, the config options returned by the last `session/set_config_option` (which returns the full options per line 1018), or no resolution at all. The `/codex-models` design depends on resolution happening "before any prompt" too, so the source of the list on warm turns should be stated.

4. **Severity**: Major
   **Affected Scope**: Phase 2 tool description and `read_only` parameter text (lines 847-856), against the Session mode table rows 5-6 (lines 342-343).
   **Discrepancy Description & Rationale**: The texts Claude sees say that, without `read_only`, "search uses read-only, review and code use workspace-write, and a follow-up keeps its session's mode". They omit that a cold load (an unknown `session_id`, for example after a server restart) runs `read-only`, and that a call setting `task_type` overrides the stored mode. A caller reading only the tool schema would expect a former `code` session to keep `workspace-write`. That is the failure the Risks row at line 709 accepts. The MCP texts should state the cold-load default, or the document should say why they leave it out.

5. **Severity**: Nit
   **Affected Scope**: Definition of "Retire a child" (lines 45-51).
   **Discrepancy Description & Rationale**: In "If that caller is the only one, the server kills the child at once", the referent of "that caller" is unclear. It appears to mean "if the only remaining caller is the one whose turn ignored cancel", but the sentence can also be read as the first caller in the definition. Rewrite it as one explicit condition.

6. **Severity**: Nit
   **Affected Scope**: Request flow step 2 (line 214).
   **Discrepancy Description & Rationale**: `NO_BROWSER` is never defined. The reader does not learn what it is (a `codex-acp` environment variable?), what it does, or why it would matter. Define it in one clause or delete the sentence.

7. **Severity**: Nit
   **Affected Scope**: Phase 4 smoke items 2 and 11 (lines 969-985); the `LOG_FILE` setting (lines 521, 835).
   **Discrepancy Description & Rationale**: The smoke run relies on a `spawn` event that carries a pid in the JSONL log. The log's event names and fields are not described anywhere in the document, so the harness author must already know agy's log format.

8. **Severity**: Nit
   **Affected Scope**: Smoke item 13 (lines 989-990).
   **Discrepancy Description & Rationale**: Running the slash commands through `claude -p` needs the plugin installed into Claude Code, for example from the local marketplace. The setup step that installs it before Phase 4 is not stated.

9. **Severity**: Nit
   **Affected Scope**: Verification, privacy check (lines 1235-1239).
   **Discrepancy Description & Rationale**: The check refers to "an allow-list of non-personal hits" but does not say where that list lives, what it contains, or who maintains it. CI cannot run the step as written.

10. **Severity**: Nit
    **Affected Scope**: Marker list (lines 1045-1051).
    **Discrepancy Description & Rationale**: Kept markers such as `[NAMED_FAIL_PASTCAP]`, `[OVERFLOW_LINE]`, `[NOID_UPDATES]`, `[HANG_CANCEL]` and `FAKE_ACP_INIT_INVALID` are listed without meanings. Only `[SLOW_FAIL:n]` is explained. A fresh reader has to open agy's fake to understand which behaviour each kept test exercises.

11. **Severity**: Nit
    **Affected Scope**: Line 371 ("owner decision D2"), line 1310 ("scope filter"), lines 225 and 480 (`-32002`).
    **Discrepancy Description & Rationale**:
    - D2 is used about 880 lines before the labels D1-D3 are introduced (line 1250).
    - "Scope filter" is never defined.
    - `-32002` is given as a code, but its meaning ("resource not found") is never stated, although disposition M-2 claims it is "defined in Errors".

12. **Severity**: Nit
    **Affected Scope**: Phase 1 gate (line 838) against the file table (line 948); "drift check" (lines 916, 953).
    **Discrepancy Description & Rationale**:
    - The Phase 1 gate already builds `dist/server.cjs` (through `pretest`), but the file table lists that file as "Create in Phase 3". The table seems to mean "commit", and saying so would remove the apparent contradiction.
    - "Drift check" is used twice before it is defined in Verification (line 1217).

Severity counts: 0 Blocker, 4 Major, 8 Nit.
