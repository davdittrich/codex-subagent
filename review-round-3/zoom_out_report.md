# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`1-1327`)

Stage 5 (Initial Zoom Out), round 3. Both reviewers judged the document fresh. No reviewer read the review-round-1/ or review-round-2/ folders.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |
| `egm-inventive-catalyst` | completed |

Severity counts: 0 Blocker, 0 Major, 4 Nit.

Both reviewers say the design holds up. Zoom-out found that the scope traces to the owner's decisions or to recorded fixtures, and that the citations it sampled match the code. The inventive catalyst does not reopen any trade-off that the owner decided (concepts_brief.md:273-328). It also leaves alone the items that the round-2 scope filter declined (document lines 1310-1313).

## Prioritized Findings (Blockers -> Major -> Nits)

### Hand scrub and a permanent CI privacy check instead of a recorder fix - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 923-930` (Phase 3 "Fixture scrub") and `Lines 1235-1239` (Verification "Privacy check")
* **Discrepancy Description**: The plan removes `"label":"<PLAN LABEL>"` and `"plan":"<PLAN>"` from 13 fixtures by hand. It notes that `tests/record.mjs` does not redact these fields, so the next recording brings them back. It then adds a permanent CI check to catch that, with a jq-based grep, an allow-list and a positive control. That check is a workaround at the symptom. `tests/record.mjs:14-20` already holds a central `redact()` function for HOME, `sk-`, `Bearer`, email and `/tmp`, but it has no rule for `label` or `plan`. The value appears at line 4 of all 13 login fixtures, for example `tests/fixtures/setup.ndjson:4`.
* **Rationale & Recommendation**: Fix the redaction at its owner. Add one `label`/`plan` rule to `redact()` and keep the one-time scrub. Limit the CI check to the hazard that `redact()` cannot catch, which is a home path split across `agent_message_chunk` pieces (the jq join step). The alternative is to make the scan a one-time Phase 3 check.

### Review-process history in the design body - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `Lines 1246-1327` (Review disposition appendix), `Lines 768-771` (preamble of the "Current state" table), `Lines 742-743` (References entry for the review records)
* **Discrepancy Description**: About 85 lines record which review action ids (B-1, M-4, N-C and others) were applied. A fresh reader cannot look up those ids from the design. The text does not change the architecture, the plan or the gates, and it goes stale when the design is frozen.
* **Rationale & Recommendation**: Move the disposition to the review-round folders or to a short changelog file, and keep one link to it in References. Delete the row-history sentence at lines 769-771. The table already carries its snapshot date.

### Turn-1 setup failures leave an orphan Codex session, and only one cause is stated - Severity: Nit
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 299-303` ("Model and tier resolution", side-effect bullet), `Line 708` (Risks row), `Lines 513-518` (/codex-models)
* **Discrepancy Description**: The document names only the model_not_found probe as a source of an empty leftover session. On turn 1, though, the runner returns every setup error with `errSid = null` (`src/acp.ts:1060`, `:1117-1118`). It stores the session only after the config step succeeds (`src/acp.ts:1143`). As a result, four errors all leave an orphan session that the caller never sees:
  - a thought_level outside the live list
  - `-32602` on the model set
  - protocol_error when the mode does not hold
  - model_not_found

  The child also already holds `conn.liveModels` (`src/acp.ts:109`, refreshed at `:750`, `:1056`, `:1100`). After the first session on a child, the runner could resolve the model before it sends session/new.
* **Rationale & Recommendation**: The cheap fix needs no code. Name every turn-1 setup error in the side-effect bullet and in the Risks row. As an optional change, run `resolveModel` before session/new when `conn.liveModels` is not empty. The list lives and dies with the child, so it is never older than the child. Liabilities of the optional change:
  - The first call on a cold child still creates a probe session.
  - Resolution then runs in a second place, which needs a test for the case where the two checks disagree.
  - Round 2 declined a "model-list cache". The reviewer argues that this field already exists in the copied code, but the owner may still decline it.

### A server restart makes a `code` session read-only without a signal - Severity: Nit
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** `Lines 336-351` ("Session mode"), `Line 439` ("Sessions, cancel and timeouts"), `Lines 706` and `709` (Risks rows)
* **Discrepancy Description**: Known sessions live only in memory (`src/acp.ts:49-56`), and a cold load runs read-only. Together, these two choices make a follow-up on a `code` or `review` session run read-only after any MCP server restart. Its writes then fail without an error code (line 709). Owner decision Q8 (concepts_brief.md:303-304) requires read-only only for ids that the server has no record of. It does not require that the record disappear on a restart. `tests/fixtures/q8-load-after-kill.ndjson:3` shows that session/load on a new child accepts an id from an earlier process. Line 346 shows that the load resets the mode to `agent`.
* **Rationale & Recommendation**: There are two options, cheapest first:
  - (a) Report the applied `mode` in the success result, next to `model` and `auth_method`. A read-only run after a cold load then becomes visible without a warning channel. This adds a contract difference from agy_run, so it needs a row in the "Differences" table and an owner decision.
  - (b) Persist a small record (session id, cwd, mode, model, thought_level) to a state file. This adds concurrent writes from several server processes, stale records, and session paths on disk. It also breaks parity with agy.

  Both options are optional. In `q6-readonly-forced`, the model reported "Read-only file system" in its reply, so the failure already shows in the reply text.

## Coverage notes

- Zoom-out sampled the citations rather than checking each one. It did not check the quota patterns of classifyError, the ladder text in the agy README, or the fixture lines behind each token figure.
- The inventive catalyst spot-checked only the auth, model_usage, q8 and capabilities fixture lines.
- The synthesizer did not re-verify the `file:line` evidence of the reviewers.
