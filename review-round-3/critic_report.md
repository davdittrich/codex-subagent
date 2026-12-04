# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`Lines 1-756`, FeatureRange before "## Detailed Implementation Plan")

Stage 7 (Critic Review), round 3. One round, no resolution step. Standard: `feature-spec-standard` for the design and structural lenses. The style lens used no standard.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-design` | completed |
| `egm-structural` | completed |
| `egm-style` | completed |

Severity counts after deduplication: 0 Blocker, 8 Major, 16 Nit.

All five sections that the standard requires are present (Problem Statement 53, Goals & Non-Goals 75, Proposed Architecture 178, Alternatives Considered 574, Risks & Mitigations 684). The heading levels, tables and the mermaid block are well formed. The reviewers checked most fixture, code and brief citations and found them correct. The findings below are the exceptions.

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. `read-only` sandbox enforcement is cited as proven, but no fixture shows a command running in it - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 151-155` (CUJ 3), `353-360` (Session mode), `641` (Alternative F cons), `694` (Risks row)
* **Discrepancy Description**: The design says that in `read-only` "commands still run, and a write fails". The evidence is the model's own report of a failed `touch`.
  * In `tests/fixtures/q6-readonly-forced.ndjson`, the mode is set at line 10. Lines 12-81 then contain no `tool_call` update.
  * The model first says it "can't run that command" (lines 15-44). The later "`Read-only file system` (exit code 1)" text (lines 46-77) refers to a command that was never executed.
  * `q6-readonly-edit.ndjson` and `q4-luna-readonly.ndjson` also have no `tool_call`.
  * Every recorded `kind:"execute"` call is in a session that is not read-only: `q6-workspace-edit:42,82`, `q5-two-modes:75`, `q6-workspace-net:29`, `q9-cancel:32`.
  * Nothing recorded shows the sandbox blocking a write. The model may have refused only because its instructions said the mode was read-only.
* **Rationale & Recommendation**: `read_only` is the owner's only hard switch, so this finding is close to a Blocker. Mark both claims as unrecorded. Add a spike or a live-smoke item that forces a real `exec_command` write in `read-only` and records a `tool_call` with `status: failed` and an exit code. Until then, do not call `read_only` a verified guarantee in CUJ 3, Alternative F or Risks.

### 2. The evidence for reads outside the workspace comes from a `workspace-write` session - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 357-359`, and the Risks row at `694`
* **Discrepancy Description**: Under `read-only`, the design cites `q6-workspace-edit.ndjson:42` (`rg --files $HOME/.codex ...`) as proof that reads outside the workspace work. However, `q6-workspace-edit.ndjson:10` sets `"value":"workspace-write"`.
* **Rationale & Recommendation**: Move the citation under `workspace-write`. Mark reads outside the workspace in `read-only` as inferred, and weaken the Risks row to match.

### 3. The child inherits codex-acp's control variables, which can bypass D2 and the session-mode table - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 212-214`, `409-412`, `702`, `704`
* **Discrepancy Description**: The child keeps the whole server environment except `CLAUDE_PLUGIN_*` (`src/acp.ts:148-150`). codex-acp documents variables that change auth, provider and config (`review-context/codex-acp-readme.md:52-58`), and this range addresses none of them:
  * `DEFAULT_AUTH_REQUEST` can make codex-acp authenticate with `api-key` and fall back to `OPENAI_API_KEY`, which defeats D2. This is the documented mechanism behind the unrecorded "uses the key by itself" case at line 702.
  * `CODEX_CONFIG` is merged into the session config and can widen `workspace-write` (network, writable roots).
  * `MODEL_PROVIDER` changes billing and provider.
  * `CODEX_PATH` replaces the bundled binary that line 704 relies on.
  * `INITIAL_AGENT_MODE` changes the initial mode.

  The only mention of `DEFAULT_AUTH_REQUEST` is at line 1312, which is outside the feature range.
* **Rationale & Recommendation**: The smallest fix is to strip `DEFAULT_AUTH_REQUEST`, `MODEL_PROVIDER`, `CODEX_CONFIG` and `INITIAL_AGENT_MODE` from the child environment. The alternative is to list each one in Risks as an accepted bypass. Line 702 should name `DEFAULT_AUTH_REQUEST` as the documented mechanism.

### 4. An expired login blocks the API-key path even when `CODEX_API_KEY` is set - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 377-399` (Authentication rules 2-4), `157-165` (CUJ 4)
* **Discrepancy Description**: `withAuth` sends `authenticate` only on `-32000` "Authentication required". An expired login fails at `session/new` with `-32603` "failed to load workspace requirements" (`concepts_brief.md:151-153`). Rule 4 maps that error straight to `auth_required` (`src/routing.ts:576-584`).

  As a result, a user with an expired login and a valid `CODEX_API_KEY` gets `auth_required` on every call, and the key is never tried. The original order was "login first, then key" (`concepts_brief.md:231-233`). D2 changed which variable is used, not that order.
* **Rationale & Recommendation**: Either let `withAuth` also authenticate on the workspace-requirements error when `CODEX_API_KEY` is set, or record the gap as an accepted limit in Risks and in the CUJ 4 hint.

### 5. The redaction claim cites evidence that the regex does not match - Severity: Major
* **Reviewer Lens:** `egm-style`, `egm-design`
* **Affected Scope:** `Lines 425-427`
* **Discrepancy Description**: The text says `redactSecrets` removes "`sk-` tokens of 6 or more key characters, as the invalid key in `q13-bogus-api-key.ndjson:11` has". Line 11 holds only Codex's masked form, `sk-BOGUS***********7890`. It has 5 key characters before the `*`, so `/\bsk-[A-Za-z0-9_-]{6,}/g` (`src/routing.ts:551`) does not match it. The fixture does not record the raw key.
* **Rationale & Recommendation**: Drop the "as ... has" clause, or cite the length of the planted key from the spike notes. If Codex echoes the masked form, state that the redaction does not remove it. Lines 431-434 already say that model output passes through unchanged.

### 6. A cost cause is stated as fact right after the text says the split is unknown - Severity: Major
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 557-562`
* **Discrepancy Description**: The text says "No per-step usage was recorded, so the share of each step is not known." It then says "The cause is the inherited instruction, not a measured per-turn cost." A bare prompt already costs about 35k tokens (line 554), and 152k of the 193k tokens is cached input from a turn with several tool steps.
* **Rationale & Recommendation**: Say only what was recorded. For example: "The model followed an inherited instruction and searched for a missing skill. How many tokens that cost was not measured."

### 7. The size given for `src/acp.ts` is wrong - Severity: Major
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 595-596`
* **Discrepancy Description**: The text says "about 860 lines of `src/acp.ts`". The worked copy (`$HOME/Gemini/codex-subagent/src/acp.ts`) has 1426 lines, and the agy original has 1518.
* **Rationale & Recommendation**: Give the real count. If 860 measures something else, such as code lines without comments and blanks, name that measure.

### 8. Alternative E has no rationale, which the Alternatives Rule requires - Severity: Major
* **Reviewer Lens:** `egm-structural` (Major), `egm-design` (Nit). The higher severity is kept.
* **Affected Scope:** `Lines 631-636`
* **Discrepancy Description**: Pros and Cons both say "Not evaluated". The standard requires specific, documented reasons and concrete trade-offs for each alternative that is not selected. Owner decision D1 keeps E "not selected, not evaluated" (`concepts_brief.md:314-316`, `:290-292`).
* **Rationale & Recommendation**: The brief already records facts that need no evaluation: E "needs no new code, and its result does not have the `agy_run` shape" (`concepts_brief.md:195-197`). Put those two facts into Pros and Cons and keep the "not evaluated" label. This stays within D1. The other option is to record D1 explicitly as an owner waiver of the rule for E.

### 9. The authenticate-then-retry sequence is not recorded but is not labelled inferred - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 377-386`, `143-144`
* **Discrepancy Description**: Rule 2 describes this sequence on the same child: `session/new` fails with `-32000`, the server sends `authenticate`, and a repeated `session/new` succeeds. No fixture records it. `q13-bogus-api-key.ndjson:3-7` sends `authenticate` before `session/new`, and `q13-no-login.ndjson:4` stops at the failure.
* **Rationale & Recommendation**: Mark the sequence inferred and tie it to the "Valid API key" open question.

### 10. Handling of an unknown session at `session/load` is unrecorded but stated as fact - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 224-226`, Errors table row at `480`
* **Discrepancy Description**: No fixture contains `-32002` or a "not found" error at load.
* **Rationale & Recommendation**: Label it inferred, or add it to the smoke list.

### 11. "The server never reads `OPENAI_API_KEY`" contradicts the redaction design - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Line 409` against `425-426`
* **Discrepancy Description**: `redactSecrets` reads the value of `OPENAI_API_KEY` (`src/routing.ts:536-549`), and line 425 says so.
* **Rationale & Recommendation**: Reword rule 7 to "never uses `OPENAI_API_KEY` for authentication; reads it only to redact it".

### 12. An invalid key costs about 14.5 s per call, and Risks does not list this - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 391-393`, `400-402`, Risks table
* **Discrepancy Description**: Suppose `CODEX_API_KEY` is invalid and there is no login. Then every call does the following:
  1. A fresh child authenticates.
  2. It creates a session, which leaves one more orphan Codex session on disk.
  3. It fails at the prompt after about 14.5 s (`q13-bogus-api-key.ndjson:8,14`).
  4. The server retires the child, so the next call repeats the cycle.
* **Rationale & Recommendation**: Add this as an accepted risk, or note it next to the `session/close` open question.

### 13. The rule "Prose uses no other name" is broken in the same document - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 307-310` against `62`
* **Discrepancy Description**: The rule allows only `thought_level` (or `reasoning_effort` for the Codex option). Line 62 says "per-session model, effort and mode settings".
* **Rationale & Recommendation**: At line 62, replace "effort" with "`reasoning_effort`".

### 14. A token figure is slightly wrong and does not name its model - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 554-555`
* **Discrepancy Description**: The text says "34,927 tokens, all fresh input". The fixture shows 34,922 input tokens and 5 output tokens on `gpt-5.6-sol` (`q3-stale-model.ndjson:17`), not on the default `luna` that the next bullets discuss.
* **Rationale & Recommendation**: Write "34,927 tokens (34,922 fresh input, 5 output) on `gpt-5.6-sol`".

### 15. Risks says tests "cover" behaviour, but Goals says the tests are not written yet - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Line 705` against `100-101`, `599-601`
* **Discrepancy Description**: Line 705 says "ported tests cover them against the fake". Lines 100-101 say the tests are "planned, not yet written".
* **Rationale & Recommendation**: Write "planned ported tests cover them".

### 16. "The ported runner typechecks" is unattributed and stated twice - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 100-101`, `599-601`
* **Discrepancy Description**: This progress claim gives no command and no date. It also appears in Goals, which should state targets, not progress.
* **Rationale & Recommendation**: Keep the claim once, in Alternative B or Open Questions, with the command and the date. Remove it from Goals.

### 17. The `NO_BROWSER` caveat leads to no decision - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 213-214`
* **Discrepancy Description**: "`NO_BROWSER` does not affect it (inferred)." The child inherits the user's environment. The case that matters, a saved login with `NO_BROWSER=1` set, was not recorded.
* **Rationale & Recommendation**: State the untested case and add it to Open Questions, or drop the sentence.

### 18. The `ultra` error message for callers uses internal wording - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 316-319`
* **Discrepancy Description**: The message says "the spike did not record delegated work". Callers do not know what "the spike" is.
* **Rationale & Recommendation**: Use a short message, for example "thought_level ultra is not supported (it delegates work to Codex subagents)". Keep the spike reasoning in the design prose.

### 19. An unclear subject, a misplaced sentence and a dense risk row with a forward reference - Severity: Nit
* **Reviewer Lens:** `egm-style`, `egm-structural`
* **Affected Scope:** `Lines 45-51`, `435`, `702`
* **Discrepancy Description**:
  * 45-51: in "If that caller is the only one", the reader cannot tell which caller "that caller" means.
  * 435: "Keys are not plugin options; the user sets them in the environment." This sentence sits inside the redaction paragraph.
  * 702: one Mitigation cell mixes the mitigation, the user cost, an accepted residual risk, an inferred claim and "smoke item 15". That item is defined only in the plan (line 994).
* **Rationale & Recommendation**:
  * Name the subject at 45-51.
  * Move the sentence at 435 to the Authentication rules or to Slash commands and settings.
  * Split row 702 into the risk and its accepted residual. Replace "smoke item 15" with "Implementation Plan, live smoke item 15".

### 20. Alternative C mixes two decision labels and cites a line about other alternatives - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 612-614`
* **Discrepancy Description**: Lines 576-578 require one label per alternative. C says "Not selected. Drafter's reason" and then cites an owner choice at `concepts_brief.md:258-259`. That line is about D and E (`codex mcp-server`, `Codex Developer`), not about `codex app-server`.
* **Rationale & Recommendation**: Keep "Not selected. Drafter's reason" alone, or cite an owner record that is about this choice.

### 21. The legend of decision labels is incomplete - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 5-7` against `576-578`, `686-687`
* **Discrepancy Description**: The header defines "owner decision", "Rejected by the owner" and "Drafter's reason". The body also uses "Not selected", "Accepted" and "inferred" as formal labels, and defines them only locally.
* **Rationale & Recommendation**: Add "Not selected", "Accepted" and "inferred" to the header legend.

### 22. Code anchors read as current fact but describe the target state - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 100`, `323-325`, `377-386`, `409-412`
* **Discrepancy Description**: The feature section uses present tense with code anchors that the current `src/` does not yet match:
  * `src/acp.ts:1180` wraps `session/prompt` with `withAuth`.
  * `src/acp.ts:1012` acts on any `-32000`.
  * `src/routing.ts:536` makes `hasApiKey` read `OPENAI_API_KEY`.
  * `src/routing.ts:464` gives a message without the live list.
  * `src/routing.ts:154,234` accept `ultra`.
  * `src/routing.ts:527-534` still drive the mode from `deny_exec`.

  The plan's change table (773-793, outside this range) covers this drift.
* **Rationale & Recommendation**: Add one sentence near Modules (180-194). It should say that function names give the target behaviour and that the Implementation Plan lists what is still to change.

### 23. Citations and references are inconsistent - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 539`, `625-627`, `704`, `749`
* **Discrepancy Description**:
  * 539 cites "agy README, model table" with no file:line. The table is at `$HOME/Gemini/agy-subagent/README.md:100-114`.
  * 625-627 rest on `codex --help` output with no saved artifact.
  * 704 quotes `codex-mcp-server-removal.md:18-19`, not `:18`.
  * 749 lists `docs/session-options.md` in the codex-acp repository. It has no link, no saved copy and no citation in the feature section.
* **Rationale & Recommendation**:
  * Add the file:line at 539.
  * Save the `--help` output or mark it as unrecorded.
  * Fix the range at 704.
  * Link or drop the entry at 749.

### 24. Formatting - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 427-428`, `744`
* **Discrepancy Description**: At 427-428 the paragraph wraps oddly: "`redactSecrets` does not" sits on its own short line. At 744, the link `../../../agy-subagent` points outside the repository and breaks on any hosted view.
* **Rationale & Recommendation**: Reflow the paragraph. Show the sibling repository as a path in a code span, not as a relative link.

## Not Checked (as reported by reviewers)

* `q5-two-modes.ndjson:21,58,59,88,89`, line by line.
* The content of `q6-workspace-edit:37-48`.
* The `messageId` split in `q8-load-after-kill:8-9`.
* The `codex --help` claim, which needs a live CLI.
* The agy `commands/`, `skills/` and `tests/` files, which the design lens did not open.
* The `concepts_brief.md` line numbers outside 140-329.
