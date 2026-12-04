# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`1-1024`)

Stage 5 (Initial Zoom Out), review round 2. Each reviewer judged the document fresh. Neither reviewer read `review-round-1/`.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |
| `egm-inventive-catalyst` | completed |

Severity totals after deduplication: 0 Blocker, 6 Major, 10 Nit.

Both reviewers say the core design is sound. It reuses the agy three-module structure, adds no new seam, and the owner decisions keep the scope tight. The inventive catalyst confirms these choices: one shared child with crash recovery, the mode set and read back on every turn, the last-`messageId` selection for `json_schema`, the `ultra` rejection, and live tier resolution. It does not challenge the `deny_exec` no-op (an owner decision).

## Prioritized Findings (Blockers -> Major -> Nits)

### No check for an existing Codex integration for Claude Code - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 555-557` (Alternative E); also `Lines 44-50` (Overview, Problem Statement)
* **Discrepancy Description**: Alternative E reads "Not selected, not evaluated" and gives no reason. The concepts brief gave one (`concepts_brief.md:195-197`): no new code, but its result lacks the `agy_run` shape. The design dropped that reason. The reviewer also recalls an official OpenAI Claude Code plugin for Codex (`openai/codex-plugin-cc`) but could not verify it with the allowed sources (unconfirmed).
* **Rationale & Recommendation**: The Leverage Existing standard asks this question before about 860 lines of runner and a 759-line fake are ported. Restore the one-line reason: the contract does not match (no `task_type`, tiers, `json_schema`, typed errors or warm `session_id`). Add one sentence that names any existing Codex plugin for Claude Code and says why it does not meet the contract. No spike is needed.

### The no-edit rule for review is soft - Severity: Major
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 137-145, 241-242, 462-465, 486-487` (CUJ 3, `codex-review`, Risks)
* **Discrepancy Description**: A review must run tests, so it needs `workspace-write`. The design accepts that a review can edit files and guards against this with a prompt line only. Nothing detects or reports an edit after the turn. `warnings` stays in the type but nothing sets it.
* **Rationale & Recommendation**: Turn the write into a signal. The codex-acp README offers "A per-turn agent file-change report after capability negotiation" (`review-context/codex-acp-readme.md:27`). Opt in, and on a `review` turn put any changed paths in `warnings`. The other option is to run the review in a temporary `git worktree`. Costs: the report capability is unrecorded, so it needs a spike and a new fake shape. A worktree costs setup time and disk space, must copy uncommitted changes, and needs a path mapping back to the real tree. Both options work only in repositories.

### The server carries its own auth retry logic - Severity: Major
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 343-385` (Authentication rules 2-3, crash recovery on an API key)
* **Discrepancy Description**: The server owns an authenticate-once-then-repeat-setup state machine. The design marks its main use (`session/load` on a new child with an API key) as "inferred; not recorded".
* **Rationale & Recommendation**: The README lists `DEFAULT_AUTH_REQUEST` (`codex-acp-readme.md:56`). Set it to `{"methodId":"api-key"}` in the child environment only when `CODEX_API_KEY` or `OPENAI_API_KEY` is set. codex-acp then authenticates by itself when it needs to, and the owner's login-first order stays. Rules 2 and 10 (`withAuth` on load) and their tests could go. Costs: the option comes from the main-branch README and is not verified on 2.2.2 (needs one spike). Tests can no longer prove that the server sent only one `authenticate`. A bad key still fails only at the prompt.

### The only mitigation for inherited `~/.codex` cost is a README warning - Severity: Major
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 408-409, 490, 579-589, 611-621` (inherited `~/.codex`, Alternative H, NFR cost)
* **Discrepancy Description**: The design accepts about 35k fresh input tokens for a bare prompt and 193k for a one-line task. It frames the choice as "isolate the home and lose the login, or keep the home and pay". For a plugin whose default tier is chosen for low cost, a README note is a passive mitigation.
* **Rationale & Recommendation**: Keep `CODEX_HOME` as it is and remove the injection instead. `CODEX_CONFIG` is "merged into the Codex session config" (`codex-acp-readme.md:54`). Add an Open Question next to Alternative H: spike whether `CODEX_CONFIG` can turn off `AGENTS.md`, project-doc and skill injection for the child. Costs: the config keys are unverified. The setting applies to the whole child, so no call can opt back in. It may weaken the `skill` option.

### A missing skill is left for the model to find - Severity: Major
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 426-433` (`skill` option)
* **Discrepancy Description**: When a skill is missing, the model searches for it and the design accepts the token cost (q6 lines 37-48). Codex already advertises the user's skills as `$<name>` entries in `available_commands_update` (`tests/fixtures/q13-bogus-api-key.ndjson:9`, for example `$review-agent`).
* **Rationale & Recommendation**: Cache this list per child. Check `skill` against it before the prompt, and return an `invalid_request` without a turn. Or name the skill as `$name` in the prompt. Costs: in that fixture the update arrived 4 ms after `session/prompt` (lines 8-9), so a turn-1 check needs a wait or a list from an earlier session. The `$name` form is undocumented. The fake needs this update.

### Tier resolution claims hold only for the ChatGPT login - Severity: Major
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 156-163, 251-263, 813, 827-829, 897` (CUJ 5, tier resolution, fake, smoke test, test plan)
* **Discrepancy Description**: The live model list differs by auth method. Under the API key, `q13-bogus-api-key.ndjson:7` lists `gpt-6-astra` and `gpt-5.5` and no `gpt-6.1-terra`, with different descriptions. On an API key, `astra` resolves to `gpt-6-astra` and `terra` falls to `gpt-5.6-terra`. `gpt-5.5` has no tier word, so only its exact id reaches it. The fake has one seven-id list, and the test at line 897 asserts that `astra` returns `model_not_found`.
* **Rationale & Recommendation**: State that the live list depends on the auth method and the account. Give the fake a second list from q13, selected by `FAKE_ACP_AUTH_KIND`. Add a test where `astra` resolves. Note that `gpt-5.5` is reachable only by exact id. The smoke test should expect `model_not_found` for `astra` only on a login. Cost: one more fixture-derived list to keep in the fake.

### Alternative C con also applies to the chosen route - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 536-541` (Alternative C); `Line 497` (Risks)
* **Discrepancy Description**: The con "app-server is experimental and isn't supported for production workloads" also applies to codex-acp, which wraps `codex app-server` (line 24; codex-acp README). The real difference is that codex-acp bundles a compatible codex binary (`codex-acp-readme.md:37`) and so absorbs app-server churn.
* **Rationale & Recommendation**: Reword the con: no ACP reuse, plus a new spike and a new fake. Add the inherited app-server instability to the Risks row "A new codex-acp release changes the protocol".

### Source line numbers in architecture sections will go stale - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 42, 148-151, 216-217, 228, 233-235, 268, 274-275, 291, 303-304, 341, 364, 389, 406, 414-435, 477`
* **Discrepancy Description**: These sections cite `src/acp.ts` and `src/routing.ts` by line range. The change table (rows 1-16, lines 675-692) edits the same files, so the citations will point at the wrong lines after Phases 1-2. Helper names (`buildTurn1Prompt`, `applySessionConfig`, `withAuth`) belong to the implementation plan, not to Request flow.
* **Rationale & Recommendation**: Above the "Detailed Implementation Plan" rule, cite behaviour and fixtures, not source lines. Keep source line references only in the change table, which is meant as a snapshot.

### The `loadSession` guard is speculative - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 212-215, 682-683` (rows 6-7), `869, 940-941`
* **Discrepancy Description**: The guard has its own fake switch (`FAKE_ACP_NO_LOAD_SESSION`) and its own e2e test. codex-acp advertises `loadSession: true` (`setup.ndjson:2`). Without it, `session/load` would fail anyway and `classifyError` would already return `protocol_error`.
* **Rationale & Recommendation**: Drop the guard, the switch and the test, or only log the flag. Keep the `protocolVersion` check (it guards the v1/v2 method-name split) and the mode read-back (it guards the sandbox).

### `thought_level` validation: two paths, and it runs after the model is set - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** `Lines 221-226, 296-304, 677-678` (row 3), `898, 905, 924-926`
* **Discrepancy Description**: The design pre-checks `thought_level` against the live `reasoning_effort` list and also maps Codex's own `-32602` rejection to `invalid_request`. The same error then has two code paths and two tests (zoom-out). The check also runs only after the model is set, which allows a partial-config state: model changed, effort rejected (inventive catalyst).
* **Rationale & Recommendation**: Keep one primary path. The reviewers suggest different paths:
  * Zoom-out: rely on `-32602` and append the live list from cached `configOptions`. Or keep the pre-check and drop the separate `-32602` effort test.
  * Inventive catalyst: validate model and effort together before any `set_config_option`, from `models.availableModels` `<model>[<effort>]` pairs (`setup.ndjson:5`; `gpt-6-luna` has no `[ultra]`). Keep `-32602` as a backstop. Cost: this depends on the shape of the legacy `models` field.

  The `ultra` rejection stays either way.

### Probe sessions left on disk - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** `Lines 276-281, 466-471, 499`
* **Discrepancy Description**: The design says the server does not close probe sessions "because no fixture records a close call". `initialize` advertises `sessionCapabilities` `close` and `delete` (`setup.ndjson:2`). Each turn-1 `model_not_found` and each `/codex-models` probe leaves a session on disk.
* **Rationale & Recommendation**: Cache the live model list per child from the first `session/new` or `session/load`. Resolve the turn-1 tier and answer `/codex-models` from that cache before `session/new`, so only the first probe on a fresh child creates a session. State that close and delete are advertised but unrecorded. Spike them before adding a call, or keep the side effect documented. Clear the cache when the child is retired, because the list follows auth (see the tier-resolution Major).

### Spike citation overstates what q5 recorded - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 87-90`
* **Discrepancy Description**: The text says the spike recorded load, cancel and per-session modes on one child (`q5-two-modes.ndjson:21,58,59,88,89`). q5 holds only `session/new`, `set_config_option` and three `session/prompt` calls. Load is in `q8-load-after-kill.ndjson:3`, on a fresh child after a kill. Cancel is in `q9-cancel.ndjson:45`, on a single-session child.
* **Rationale & Recommendation**: Reword to "per-session modes on one child (q5); load on a new child (q8); cancel on a single-session child (q9)".

### Process metadata inside the design - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 3-8, 503-504, 648-649, 797-799, 973-1024`
* **Discrepancy Description**: The Review disposition (action ids M-A to N-F, owner decisions Q1-Q8) and the "drafter's reason" labels are process records. A fresh reader cannot resolve them without the review report. The file-disposition table names `consolidated_review_report.md` and five other reports with no directory, while References puts them under `review-round-1/`.
* **Rationale & Recommendation**: Move the disposition list into the review-round record. Fix the paths in the disposition table.

### Agy test table keyed by line number - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 735-776, 886-912`
* **Discrepancy Description**: These lines hold verbatim parameter strings, field-by-field `plugin.json` edits, and a disposition table keyed to agy test line numbers. That detail suits an implementation plan. But the agy line numbers break once agy changes, and the design plans to port agy changes (line 516).
* **Rationale & Recommendation**: Key the test table by test name, not line number. Leave the rest.

### Expired-login hint is a guess on every `-32603` - Severity: Nit
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 362-367, 443`
* **Discrepancy Description**: Every `-32603` "failed to load workspace requirements" error gets the `codex login` hint, and the mapping is inferred.
* **Rationale & Recommendation**: On this error, check the `_auth/status_update` `kind` already received on that child, or the auth status a client can read before a session (`codex-acp-readme.md:47`). Give the hint only when the status shows a login; otherwise return `protocol_error`. Cost: the expired-login status shape is unrecorded, so the fake needs an inferred shape.

### Fail-safe default mode for the child - Severity: Nit
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 196-205, 334-335`
* **Discrepancy Description**: Between `session/new` or `session/load` and the first mode set, a session rests in `agent` mode. This also applies when a user later opens the session in Codex.
* **Rationale & Recommendation**: Spawn the child with `INITIAL_AGENT_MODE=read-only` (`codex-acp-readme.md:57`). The value is small, because the read-back already blocks the prompt. Costs: it is unknown whether `session/load` honours the variable (`q8-load-after-kill.ndjson:13` shows a reset to `agent` without it). It adds one more environment key, and the `CLAUDE_PLUGIN_` filter test must allow for it.

## Reviewer Caveats

* `egm-zoom-out` did not check the `src/` line citations against the current `src/acp.ts` and `src/routing.ts`. It spot-checked some fixture lines by pattern only (q6:89 `model_usage`, q8:9/13, q13). It could not confirm that `openai/codex-plugin-cc` exists.
* `egm-inventive-catalyst` read nothing from agy sources or agy tests, because Grep and Glob were denied. It did not check the fixture lines cited for q5, q6-readonly-forced, q9 or q11. The auth, `CODEX_CONFIG`, file-change-report, session-close and `INITIAL_AGENT_MODE` proposals rely on main-branch README features that are not verified on codex-acp 2.2.2.
* The synthesizer did not re-verify reviewer fixture citations.
