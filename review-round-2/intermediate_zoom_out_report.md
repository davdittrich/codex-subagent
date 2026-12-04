# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`1-1024`)

Stage 8 (Intermediate Zoom Out), round 2. The document has not changed since Stage 5. Stage 5 findings that this report does not mention still stand unchanged: Alternative E, the Alternative C con, stale source line numbers, the two thought_level paths, the q5 citation, process metadata, the test table keyed by line number, the expired-login hint and the fail-safe default mode.

Overall verdict: the scope is still right. The three-module port, the mode read-back, live tier resolution, the ultra rejection and the deny_exec no-op are the simplest workable core. The reviewer found no missing core piece. Several recommendations from Stages 5 and 7 would add mechanisms out of proportion to the problem. This report says which ones to decline.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `zoom-out` | completed |

Reviewer limits: Grep and Glob were denied, so the reviewer used ctx_search and ctx_read. It did not read the agy repository, the codex-acp README copies or most fixtures.

## Prioritized Findings (Blockers -> Major -> Nits)

No Blockers.

### Tier resolution claims hold only for the ChatGPT login; simplify the remedy - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 156-163, 250-263, 813, 897`
* **Discrepancy Description**: The reviewer confirms the Stage 5 error in the document. But the Stage 5 remedy adds a second model list to the fake, switched by `FAKE_ACP_AUTH_KIND`. `resolveModel` is a pure function in routing.ts, so the fake does not need a second list.
* **Rationale & Recommendation**: Correct the CUJ 5 and resolution text: the model list depends on the account and the auth method. Add one routing.test.ts case with the q13 list (astra resolves to `gpt-6-astra`, terra resolves to `gpt-5.6-terra`). Keep one list in the fake. The smoke step expects `model_not_found` for astra on a ChatGPT login only. Confidence 75.

### Decline the Stage 7 recommendations that grow scope - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 85-90, 210-217, 317, 479-499 (Risks), 606-628 (NFR)`
* **Discrepancy Description**: Each of these Stage 7 remedies adds machinery the problem does not need:
  * `MAX_CONCURRENT_TURNS`: a new setting that agy lacks, with no measured need.
  * A "one child per busy session" fallback for overlapping turns: a new runner topology.
  * Warnings for a forced `read-only` mode on a cold load and for a changed `agentInfo.version`: both revive the unused `warnings` path.
  * An opt-in setting or a first-turn warning for API-key billing.

  Taken together, they reverse the choice to set no warnings, and they add settings, code paths and tests.
* **Rationale & Recommendation**: Answer the concurrency, session-map growth and shared-quota concerns with explicit "accepted" rows in Risks. Record one overlapping-prompt fixture with tests/record.mjs, or make it a Phase 5 smoke item, and design no fallback now. Add one Risks row for the stray-key billing hazard, because `auth_method` already reports the billing path. Accepting only `CODEX_API_KEY` is the smallest stronger step, but it reverses concepts_brief.md:231-233 and so is the owner's decision. Keep version pinning in the README (line 627). Confidence 70.

### Settle deny_exec by recording the owner decision, not by reverting to the brief's design - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 74-76, 112-113, 337-341, 559-567, 571-577, 641-642`
* **Discrepancy Description**: If the no-op is relabelled "pending owner", the fallback is the brief's design (concepts_brief.md:219-223): a reject-execute permission path plus a "not enforced" warning. That warning would fire on nearly every turn, because Codex sent no permission requests (design line 338). The no-op is simpler and more honest. Also, the "Hard deny_exec" Open Question (641-642) and Alternative G spike a feature that the owner rule "read_only is the only hard switch" rules out. The missing owner record is the Stage 7 finding; this finding covers only the scope view.
* **Rationale & Recommendation**: Ask the owner to record the no-op as superseding brief lines 219-223. Drop the "Hard deny_exec" Open Question as YAGNI. Keep Alternative G only as a rejected alternative. Adopt the Stage 7 single difference table, and remove the repeated deny_exec statements at 75, 112-113, 337-341 and 488. This is a net cut. Confidence 70.

### Inherited `~/.codex` cost (Stage 5) confirmed - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 408-409, 490, 579-589, 611-621`
* **Discrepancy Description**: A bare prompt costs about 35k tokens. That is the largest real cost in the design.
* **Rationale & Recommendation**: The remedy is cheap: one Open Question for a `CODEX_CONFIG` spike. No change from Stage 5. Confidence 65.

### Phase 1 gate cannot pass as scoped - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Line 680 (row 4); lines 710-727 (Phases 1-2)`
* **Discrepancy Description**: This confirms Comprehension finding 1. The `sessionMode` signature change (row 4), and possibly the `thought_level` type change (row 2), break `src/acp.ts:1128`. Phase 1 does not edit acp.ts, but its gate runs `tsc` on the whole project.
* **Rationale & Recommendation**: Merge Phases 1 and 2 into one phase with the `npm test` gate. The other option is to list the `src/acp.ts:1128` call-site edit in Phase 1. Do not add an adapter or overload to keep the old signature. Confidence 80.

### The retired-child kill deadline needs a wording fix, not a mechanism (Stage 7 Major is wrong) - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 38-42 ("Retire a child" term), 401-407`
* **Discrepancy Description**: The code already limits the leak:
  * src/acp.ts:1287-1291 kills the child at once when the stuck turn is the only caller.
  * In all other cases the stuck turn's caller still returns. Its `finally` block calls `releaseCaller` (src/acp.ts:1380-1387), which kills the retired child when the last other caller ends (679-685).

  Line 41 ("when its last running turn ends") reads as if the stuck turn keeps the child alive, and that wording misled Stage 7.
* **Rationale & Recommendation**: Do not add a hard kill timer. Reword line 41: "kills the child when the last caller using it has returned; a turn that ignored cancel does not count". Confidence 75. The reviewer did not check whether sibling turns always carry a timeout.

### Missing-skill finding (Stage 5 Major) targets the wrong cause; downgrade - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 426-435, 473, 616-621`
* **Discrepancy Description**: The 192,941-token turn came from an inherited AGENTS.md instruction ("The prompt named no skill", line 618). A check of `skill` against `available_commands_update` would not have prevented that cost. That check would also need a wait or a cache, because the update arrives after `session/prompt`. `REVIEW_SKILL` has no default (`resolveSkill`, src/routing.ts:97-107), so default review turns trigger no skill lookup.
* **Rationale & Recommendation**: Say at line 434 that `REVIEW_SKILL` is unset by default. Add no skill pre-check. The real cost lever is the inherited `~/.codex` finding. Comprehension finding 3 needs only this sentence. Confidence 80.

### Auth retry logic (Stage 5 Major) is overstated; downgrade - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 350-357, 382-384, 685-686 (rows 9-10)`
* **Discrepancy Description**: The "state machine" is `withAuth`, 9 lines that already exist (src/acp.ts:1008-1016). Rows 9-10 only move where it applies. A switch to `DEFAULT_AUTH_REQUEST` would replace code that the fake already tests with a main-branch README option. Nobody has checked that option on 2.2.2, and it would need its own spike. The tests would also lose sight of the authenticate call.
* **Rationale & Recommendation**: Keep `withAuth`. List `DEFAULT_AUTH_REQUEST` at most as a one-line Open Question. Confidence 75.

### Soft no-edit rule for review (Stage 5 Major): accept the risk; downgrade - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 137-145, 462-465, 486-487`
* **Discrepancy Description**: Both Stage 5 remedies add large scope. A per-turn file-change report needs a capability that no fixture records, a spike, a new fake shape and a new `warnings` path. A temporary git worktree needs copying and path mapping. The hard switch already exists (`read_only: true`), and the owner chose `workspace-write` for review so that tests can run (concepts_brief.md:225-229).
* **Rationale & Recommendation**: Keep the Risks rows at 486-487 and mark them as accepted. Add neither mechanism. Confidence 70.

### Probe sessions left on disk (Stage 5 Nit): retract the cache remedy - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 276-281, 466-471, 499`
* **Discrepancy Description**: A per-child cache of the live model list adds state, auth-dependent invalidation and a new resolution order, only to avoid empty session files. Every `codex_run` session already persists in `~/.codex` (Stage 7), so probe sessions are a small share of them.
* **Rationale & Recommendation**: Keep the side effect documented. Reword "no fixture records a close call" to "close/delete are advertised (`setup.ndjson:2`) but unrecorded". Look at this again only after a `session/close` spike. Add no cache. Confidence 70.

### NO_BROWSER paragraph can mostly go - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 200-205`
* **Discrepancy Description**: The server sends `authenticate` only with `api-key` (line 353; src/acp.ts:1013), never with `chat-gpt`. So it does not matter whether NO_BROWSER hides that method from `authMethods`. Stage 7 asks to move this debate into Open Questions, which makes the document longer.
* **Rationale & Recommendation**: Replace lines 200-205 with one sentence: "The server never uses the chat-gpt auth method, so NO_BROWSER does not affect it." Add no Open Question. Confidence 60. This assumes a saved login works whatever the NO_BROWSER value; no fixture records that.

### Delete the `usage_update` fallback - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 245-246`
* **Discrepancy Description**: `usage_update` holds context occupancy, not token counts (Stage 7). A map to a separate field would add to the contract.
* **Rationale & Recommendation**: Remove the fallback. `usage` comes from the prompt result, or it is absent. Confidence 70.

### Session options not pinned (Stage 7): if adopted, reuse the existing apply step - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 218-226`
* **Discrepancy Description**: The plan-mode concern is credible, because fast-mode and collaboration_mode appear in the fixtures' `configOptions`. But a set plus a read-back for two more options adds two failure paths and two tests.
* **Rationale & Recommendation**: If the owner adopts it, add the two sets to `applySessionConfig`, at the same time as model and effort, with no read-back and no new error. If not, add one accepted-risk line. Confidence 55.

### `loadSession` guard is speculative (Stage 5 Nit) confirmed - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `Lines 212-215, 682-683, 869, 940-941`
* **Discrepancy Description**: Codex advertises `loadSession`. Without the guard, a failed load already maps to `protocol_error`.
* **Rationale & Recommendation**: Remove the guard. That deletes one table row, one fake switch and one test. Confidence 70.

## Severity Summary

| Severity | Count |
| --- | --- |
| Blocker | 0 |
| Major | 5 |
| Nit | 9 |

Severity changes against Stage 5: three Majors become Nits (missing skill, auth retry, soft no-edit rule). One Nit remedy is retracted (probe-session cache). One Major is kept with a smaller remedy (tier resolution). Against Stage 7: the Major on the retired-child kill deadline is judged wrong.
