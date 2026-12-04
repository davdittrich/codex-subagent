# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`1-1327`)

Stage 8 (Intermediate Zoom Out), round 3. The document has not changed since Stage 5. The Stage 5 findings in `zoom_out_report.md` still stand, and F2 and F3 below extend them.

**Overall:** The scope is still right. Most Stage 6 and 7 findings are text fixes. Four proposals would add new mechanism: critic #3, #4 and #12, and comprehension #10. Decline them. One evidence gap is real (critic #1). Fix it by tightening the smoke run the design already has.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |

Severity counts: 0 Blocker, 1 Major, 5 Nit.

## Prioritized Findings (Blockers -> Major -> Nits)

### F1. Smoke item 3 cannot detect the read-only gap that critic #1 found - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 151-155, 355-360, 971-972`
* **Discrepancy Description**:
  * `tests/fixtures/q6-readonly-forced.ndjson:12` forces `touch $HOME/...`, but that file has no `"sessionUpdate":"tool_call"` line.
  * Every `tool_call` in the fixtures comes from a `workspace-write` session (`q6-workspace-edit`, `q5-two-modes`, `q6-workspace-net`, `q9-cancel`) or from a web search (`q11-search-readonly:34-35`).
  * Smoke item 3 passes when "the file is absent afterwards". A model that refuses without running anything also passes. So the live smoke run never proves that the sandbox enforces `read_only`, the owner's only hard switch.
* **Rationale & Recommendation**:
  * Do not add a separate spike. Tighten smoke item 3 instead.
  * Reuse the forced-command prompt of `q6-readonly-forced.ndjson:12` with `verbose: true`.
  * New pass rule: `tool_calls` holds an `execute` call with `status: "failed"`, and the file is absent.
  * Until the item passes, mark CUJ 3, line 355 and Alternative F (line 641) as unrecorded.
  * Not checked: whether codex-acp emits a `tool_call` for a command that the sandbox blocks. If it emits none, the pass rule must use the absent file plus the `stderr` text. (Confidence 85)

### F2. The code already answers how a warm turn resolves a model; state it and decline the Stage 5 pre-resolve - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 227-229, 260, 297-298`
* **Discrepancy Description**:
  * Comprehension #3 asks which list resolves a model set on a warm turn.
  * `src/acp.ts:1113-1116` resolves against `conn.liveModels`. Three results set that list: `session/new` (`:1056`), `session/load` (`:1100`) and each `set_config_option` (`:750`).
  * The design names only "new or load".
* **Rationale & Recommendation**:
  * Add one sentence: resolution uses the child's latest list, which each new, load and set result refreshes. Add no cache.
  * Decline the optional Stage 5 idea to resolve before `session/new`. It adds a second resolution site and a test for when the two disagree, and a cold child still creates the probe session.
  * That idea is the model-list cache that round 2 declined (line 1313). (Confidence 80)

### F3. One clause in the tool text fixes "a restart silently makes the session read-only" - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 709, 854-856`
* **Discrepancy Description**:
  * Stage 5 offered two options: report `mode` in the result, or persist session records. Both add a contract difference or state on disk.
  * The real gap is the one comprehension #4 found: the `read_only` text that callers read does not mention the cold-load default.
* **Rationale & Recommendation**:
  * Add to the `read_only` parameter text: "An unknown session_id (for example after a server restart) runs read-only unless read_only or task_type is set."
  * Decline both mode-in-result and persistence. `q6-readonly-forced` already shows the failure in the reply text. (Confidence 75)

### F4. Record the codex-acp environment variables; do not strip them - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 212-214, 702, 704`
* **Discrepancy Description**:
  * Critic #3 proposes to strip `DEFAULT_AUTH_REQUEST`, `MODEL_PROVIDER`, `CODEX_CONFIG` and `INITIAL_AGENT_MODE` from the child's environment.
  * Users set these on purpose (codex-acp README, "Runtime options").
  * Stripping them adds a deny-list at `src/acp.ts:149-151`, and that list must follow codex-acp releases.
  * It also blocks real use: `CODEX_CONFIG` is the subject of the design's own Open Question at line 730.
  * The mode read-back on every turn (lines 230-235) already defeats `INITIAL_AGENT_MODE`.
* **Rationale & Recommendation**:
  * In the Risks row at line 702, name `DEFAULT_AUTH_REQUEST` as the documented route by which the child could use `OPENAI_API_KEY`.
  * Add one accepted-risk clause: the child inherits the user's codex-acp variables. Add no code. (Confidence 75)

### F5. An expired login with a valid key: document the limit, do not widen `withAuth` - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 157-165, 377-399`
* **Discrepancy Description**: Critic #4 proposes that `withAuth` also authenticate on the `-32603` "workspace requirements" error. Three reasons argue against it:
  * Owner decision Q2 (`concepts_brief.md:286-289`) allows `authenticate` only after a setup failure that reports "Authentication required".
  * The `-32603` error shape is inferred, and no fixture records it (lines 398 and 1081).
  * The change needs a new trigger, a new fake setup and another test.
* **Rationale & Recommendation**: In rule 4, add: "CODEX_API_KEY is not tried in this case; run `codex login`." Make no code change. (Confidence 80)

### F6. Delete the `NO_BROWSER` sentence; do not add an open question - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 213-214`
* **Discrepancy Description**:
  * The server never uses the `chat-gpt` method, as that line itself says.
  * `tests/record.mjs:26` sets `NO_BROWSER=1` by default. Yet the `initialize` result at line 2 of every fixture still lists `"id":"chat-gpt"`.
  * The evidence supports neither reading of the sentence, and the sentence has no effect on the design.
* **Rationale & Recommendation**: Delete the sentence. This settles comprehension #6 and critic #17 and adds nothing. (Confidence 70)

## Stage 6/7 findings to decline

| Finding | Reason |
| --- | --- |
| Critic #3 (strip codex-acp variables) | It adds mechanism against a user's deliberate configuration, and the list must follow codex-acp releases. Use F4's clause instead. |
| Critic #4 (authenticate on `-32603`) | It conflicts with Q2 (`concepts_brief.md:286-289`), and no fixture records the error shape. Use F5's clause instead. |
| Critic #12 (new Risks row for the 14.5 s invalid-key cost) | Rule 3 (lines 391-393) already states the cost. At most, add "each such call leaves an orphan session" to the Stage 5 orphan-session bullet. |
| Critic #23, saving `codex --help` output | The saved removal page is the primary source. Drop the `--help` sentence (lines 625-627) instead of adding an artifact. |
| Critic #1, a new spike | Tighten smoke item 3 instead (F1). |
| Critic #10, a new smoke item for `-32002` | Label the claim inferred and stop there. `classifyError` is ported agy behaviour. |
| Comprehension #2 (coverage tests not named) | Refuted. Lines 1128-1129 name "e2e: defaults", "crash recovery drops replay" and "cold uncached load". These are the tests that the coverage table (1199-1200) and the state-file paragraph (1034-1037) cite. |
| Comprehension #10 (document what each kept fake marker means) | About 20 lines copy `../agy-subagent/tests/fake-acp.mjs`, which the port reads anyway. This detail is too low-level for the design. |
| Comprehension #7 (document the log format) | The code is ported. One pointer is enough: `logEvent` writes the `spawn` event with `pid` (`src/acp.ts:577-579,655`). |
| Comprehension #1, as Major | Downgrade it to Nit. `taskTypeExplicit` holds the task type, not a boolean (`src/acp.ts:1064,1079`). Add "(task type the call set, or undefined)" to row 4. |
| Stage 5 optional items | Decline pre-resolve before `session/new` (F2). Decline mode-in-result and persisted sessions (F3). |

## Stage 6/7 findings in scope (text only, no new mechanism)

* Critic #1: downgrade the evidence wording, and apply F1.
* Critic #2: move the `$HOME` read citation under `workspace-write`.
* Critic #5: drop the "as ... has" clause. `sk-BOGUS***` has 5 key characters before the mask, so it does not match the `{6,}` regex.
* Critic #6: state only what was recorded.
* Critic #7: the copy of `src/acp.ts` has 1426 lines. Correct "about 860" or drop the number.
* Critic #8: add the two facts from `concepts_brief.md:195-197` to the Pros and Cons of Alternative E. This stays within D1.
* Text fixes: critic #9, #10 (labels only), #11, #13-#16 and #18-#24, except the `--help` artifact.
* Comprehension #3 (via F2) and #4 (via F3).
* Comprehension #5, #6, #8, #11 and #12: one line each.
* Comprehension #9: the Stage 5 recorder-fix Nit resolves it better than an allow-list does. That fix adds the `label`/`plan` rule to `redact()` at `tests/record.mjs:14-20`.
* Guard: none of these fixes should add a Risks row, a fake switch or a test. None should grow the Review disposition appendix, which Stage 5 already recommends moving out.

## Not checked

* The agy `tests/`, `commands/` and `skills/` files.
* Token figures, other than through the critic report.
* Whether codex-acp emits a `tool_call` for a command that the sandbox blocks (see F1).
