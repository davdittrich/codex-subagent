# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`1-653`)

Stage 8, Intermediate Zoom Out. One round, no resolution step. Nobody has edited the target since Stage 5. Context: `zoom_out_report.md` (Stage 5), `comprehension_report.md` (Stage 6), `critic_report.md` (Stage 7).

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |

**Verdict:** approve after changes. The top-level scope is right: a copied three-module port, live tier resolution, the invalid-model probe for `/codex-models`, and a fake-backed test suite. The extra weight is in three places: `read_only` with the restored `deny_exec` warning, the auth retry logic, and a fake server that the plan builds from scratch. All 17 Stage 5 findings still stand.

**Counts:** 0 Blocker, 13 Major (8 carry-over, 5 new), 13 Nit (9 carry-over, 4 new).

**Reviewer limits:** The reviewer did not read these files in full: agy `acp.ts`, the agy tests and the agy design doc. The agy behaviour for unknown session ids and for concurrency comes from the Stage 7 citations. Glob and Grep were denied, so the reviewer searched with lean-ctx.

## Prioritized Findings (Blockers -> Major -> Nits)

### S5-1. `deny_exec` only warns, and `/codex-review` can edit the repo it reviews - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 94-95, 200-201, 237-255, 493-500, 593`
* **Discrepancy Description**: The copy already implements Alternative F. `deny_exec` picks the mode, and when the caller omits it, every task except `code` runs read-only (`src/routing.ts:527-534`). The copy has no `read_only` parameter. The two Rework items undo this: they add `read_only` and restore agy's warning and `DENY_READONLY_EXEC`. agy's own warning text recommends a read-only sandbox (`agy-subagent/src/routing.ts:471-472`). Stage 7 shows that `read-only` blocks writes but not execution, so "the hard switch" at line 95 is false. Four fixtures carry `kind:"execute"` on reads, so the restored warning would fire on almost every turn.
* **Rationale & Recommendation**: Keep the copy's `sessionMode`. Drop `read_only`, the warning and the `DENY_READONLY_EXEC` rework (lines 497-500). State that `read-only` blocks writes, not execution. Document the one remaining conflict: `code` with `deny_exec: true` blocks edits. This reverses the decision recorded at lines 493-496, so the owner must sign off.

### S5-2. `skill` and `review_skill` are undefined on Codex - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 202-204, 314-315, 593, 600-601`
* **Discrepancy Description**: The schema says "Codex replies SKILL_NOT_FOUND" (`src/server.ts:73`). The design does not say where Codex would resolve a Claude skill name. agy falls back to `agy plugin import claude` (`agy-subagent/commands/agy-review.md:20-21`). Codex has no such fallback. The 193k-token turn came from the model searching for a skill that did not exist.
* **Rationale & Recommendation**: The simplest fix is to drop `skill` and `REVIEW_SKILL` and list them as a contract difference. If they stay, define the lookup in `~/.codex/skills` and the missing-skill result.

### S5-3. 193k tokens is not a per-turn cost - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 51-52, 292-293, 396, 435-437`
* **Discrepancy Description**: Stage 7 narrows the cause. The skill read failed, and the cost came from the search round-trips that followed.
* **Rationale & Recommendation**: The S5-2 fix removes most of this cost. A private `CODEX_HOME` (Alternative H) does not address the cause. Restate the number as the cost of one failed skill lookup.

### S5-4. The mode is not read back after it is set - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 198-201, 513-515, 560`
* **Discrepancy Description**: The fake plans an "ignored set" fault, but the design defines no server behaviour for that case.
* **Rationale & Recommendation**: Compare the mode with the `configOptions` that the set call returns. On a mismatch, fail closed with `protocol_error`. Then keep the fault and name its test, or drop the fault.

### S5-5. `json_schema` breaks on narration - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 103-106, 459-460`
* **Discrepancy Description**: The design defers a small, local fix (group by `messageId`) and also keeps an Open Question about the same issue.
* **Rationale & Recommendation**: Do the fix or delete the Open Question. Do not keep both.

### S5-6. Hard-coded `thought_level` list, and `ultra` delegates - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 185-188, 231-233`
* **Discrepancy Description**: The copy hard-codes the effort list (`src/routing.ts:5,154,234`). Stage 7 adds that `model_usage[0]` can name a delegated model.
* **Rationale & Recommendation**: Accept any non-empty string and let Codex's `-32602` reject bad values. Reject `ultra` explicitly, which matches the non-goal at lines 92-93. Do not parse `[effort]` suffixes.

### S5-7. The "identical code ranges" port plan is already false - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands; Stage 6 finding 16 repeats it)
* **Affected Scope:** `Lines 326-329`
* **Discrepancy Description**: agy has changed since the copy was taken, so the copied code ranges are no longer identical.
* **Rationale & Recommendation**: Use `git -C agy-subagent log 504ae4b..HEAD -- src tests` as the port queue.

### S5-8. Version pin - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 442-445`
* **Discrepancy Description**: The pin fails on an `agentInfo.version` change, but only a protocol change breaks the server.
* **Rationale & Recommendation**: Fail hard only when `protocolVersion != 1`. Log a different `agentInfo.version` and continue.

### N1. The plan builds a new transcript-replay fake; port agy's scripted fake instead - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (new)
* **Affected Scope:** `Lines 79-80, 180, 551-560`
* **Discrepancy Description**: agy has a 759-line scripted fake with about 25 prompt-token triggers (`agy-subagent/tests/fake-acp.mjs:289-704`). The e2e tests that lines 565-566 port "one to one" depend on these triggers. The fixtures are sequential (Stage 7 finding 8). A replay engine cannot drive the concurrency, sibling-cancel or crash-under-load tests.
* **Rationale & Recommendation**: Copy `fake-acp.mjs` and change only the Codex shapes:
  - the config ids `model`, `reasoning_effort` and `mode`
  - the live id list
  - `_meta.quota.model_usage`
  - the `-32000`, `-32603` and `-32602` errors
  - `_auth/status_update`

  Use the fixtures as the shape reference, not as a replay source. Change item 7 from "Create" to "Port", and reword lines 79-80.

### N3. The auth logic is bigger than it needs to be - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (new; endorses Stage 7 findings 5 and 6 as simplifications)
* **Affected Scope:** `Lines 70-72, 264-269, 516-518`
* **Discrepancy Description**: The copy's `withAuth` also wraps `session/prompt` (`src/acp.ts:1008-1016,1180`). `authPromise` is cached for each child process. So a `-32000` at prompt time retries the same prompt with nothing new to try. This doubles a failure of about 14.5 s and can run the turn twice. The server also cannot enforce the order "`CODEX_API_KEY` then `OPENAI_API_KEY`", because `authenticate` takes only `methodId`.
* **Rationale & Recommendation**: Retry only at `session/new`. Map a `-32000` at prompt time directly to `auth_required`. Replace the order claim with "codex-acp reads the key from its environment" and cite the source. As an alternative, copy `CODEX_API_KEY` into the child's `OPENAI_API_KEY` at spawn, which takes one line. Lines 264-269 record the current choice, so the owner must sign off.

### N4. The goal "an API key never appears in a result" cannot be met as written - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (new)
* **Affected Scope:** `Lines 78, 279-281, 424-428`
* **Discrepancy Description**: Stage 7 finding 4 shows key fragments in `response`. In both modes, the model can read the environment and `~/.codex/auth.json`.
* **Rationale & Recommendation**: Do not add the proposed `env | grep` spike. Apply the existing `redactSecrets` (`src/routing.ts:541-552`) once, where the result leaves the server, to every outbound string field. Widen its pattern to cover masked prefixes. Reword the goal as best-effort redaction, and state that the model can read any file the user can read.

### N5. The Stage 7 risk proposals add mechanisms beyond parity - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (new; concerns a Stage 7 proposal, not current text)
* **Affected Scope:** `Lines 422-445` (NFR section)
* **Discrepancy Description**: Stage 7 finding 10 proposes these new mechanisms:
  - refusing `cwd` = `$HOME` or `/`
  - a concurrency cap
  - version warnings

  agy has none of them, so they go beyond the parity goal.
* **Rationale & Recommendation**: If the Risks section is added, keep it to documentation. Map each risk to an existing mitigation or mark it "accepted". Add only mechanisms that another finding already justifies: S5-4 (read-back) and S5-8 (protocol check).

### N8. The cheapest alternative, D (`codex mcp-server`), is still unevaluated - Severity: Major
* **Reviewer Lens:** `egm-zoom-out` (new from the YAGNI side; Stage 7 finding 9 raised it from the standards side)
* **Affected Scope:** `Lines 107-108, 354-371, 466-467`
* **Discrepancy Description**: The brief prices Alternative D as a 30-minute spike (`concepts_brief.md:191-194`). The planned port is a runner of about 1,400 lines, a fake server and 4 test files. The copy already exists, so blocking on this would be out of proportion.
* **Rationale & Recommendation**: Run the spike, or record in writing that the owner accepts the gap, with a link to the decision. Merge the D and E rejection lines, which are identical.

### S5-9. The `-32603` expired-login mapping has no recording - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands; Stage 7 rates it Major)
* **Affected Scope:** `Lines 270-272`
* **Discrepancy Description**: No fixture contains "workspace requirements". The copy already implements the mapping (`src/routing.ts:576-584`).
* **Rationale & Recommendation**: Mark the expired-login branch of CUJ 4 as unverified. Do not add a spike.

### S5-10. Wrong `auth_method` path - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands in the document; the code is correct)
* **Affected Scope:** `Lines 275-276, 520-521`
* **Discrepancy Description**: The code reads `params.authStatus.kind` (`src/acp.ts:352`), but the document gives a different path.
* **Rationale & Recommendation**: Fix the document text. State that the server never reads `label` (Stage 7 finding 12).

### S5-11. Step 4 says "or `deny_exec`" - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Line 201`
* **Discrepancy Description**: The step names `deny_exec` as an alternative input, which conflicts with the mode rules elsewhere in the document.
* **Rationale & Recommendation**: The finding goes away if S5-1 adopts the copy's behaviour.

### S5-12. "Three places" names only two rework items - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands; Stage 6 finding 1 repeats it)
* **Affected Scope:** `Line 477`
* **Discrepancy Description**: The text announces three places and then names two.
* **Rationale & Recommendation**: Name the third place or change the count.

### S5-13. The default effort for each task type is not stated - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 120-121`
* **Discrepancy Description**: The copy keeps agy's default effort for each task type (`src/routing.ts:160`), but the document does not say so.
* **Rationale & Recommendation**: Add one line.

### S5-14. Probe sessions are never closed - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 219, 311-313`
* **Discrepancy Description**: The probe opens a session and the design never closes it.
* **Rationale & Recommendation**: Close the probe session after the probe.

### S5-15. Retiring the child after `auth_required` can hit sibling tasks - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands; Stage 6 finding 3 repeats it)
* **Affected Scope:** `Lines 273-274`
* **Discrepancy Description**: Other tasks can share the child, and the document does not define "retire".
* **Rationale & Recommendation**: Define "retire" once and reuse the cancel path.

### S5-16. The `resume` alternative - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands, optional)
* **Affected Scope:** `resume` alternative
* **Discrepancy Description**: The alternative depends on an unstable ACP method.
* **Rationale & Recommendation**: Treat it as optional. Adding the method now is speculative.

### S5-17. `NO_BROWSER` - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (Stage 5 carry-over, still stands)
* **Affected Scope:** `Lines 192-194, 574-579`
* **Discrepancy Description**: Every fixture lists `chat-gpt`, although `record.mjs:26` sets `NO_BROWSER=1` by default (Stage 7 finding 19). No evidence supports the claim that `NO_BROWSER` hides the method.
* **Rationale & Recommendation**: Keep "do not set it", which costs nothing. Drop the claim about the cause.

### N2. The ported tests carry dead permission-path cases - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (new)
* **Affected Scope:** `Line 568`, item 8
* **Discrepancy Description**: agy's fake and tests exercise permission flows (`fake-acp.mjs:382-523`):
  - `[PERM_EXEC]`, `[PERM_ALLOW_ALWAYS_ONLY]`, `[PERM_NOKIND]`
  - `[ASKED_EXEC_COMPLETED]`, `[AGY_ALWAYS_PROCEED]`
  - the `[UNASKED_EXEC:*]` variants

  No fixture contains a `session/request_permission` from Codex.
* **Rationale & Recommendation**: Port one test: any permission request gets `reject_once`. Drop the rest, together with the S5-1 warning.

### N6. Accepting agy alias names would be scope creep - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (new; concerns Stage 7 finding 11)
* **Affected Scope:** `Lines 60-64, 633`
* **Discrepancy Description**: The grep gate at line 633 forbids `hydrogen`, `neon` and `carbon` in `src`. Accepting these names in `codex_run` would break that gate and put Gemini names in a Codex tool. Today they already return `model_not_found`.
* **Rationale & Recommendation**: Add one README line that states this. Drop the "accepts every input" wording for these names.

### N7. A cold load of an unknown `session_id` needs one table row, not a new path - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (new; concerns Stage 7 finding 2)
* **Affected Scope:** `Lines 239-246`
* **Discrepancy Description**: The copy already treats a null task type as read-only (`src/routing.ts:533`).
* **Rationale & Recommendation**: Add the table row "no known task_type: `read-only`, tier `luna`". Do not add a rejection path.

### N9. The settings naming is a document gap only - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out` (new; concerns Stage 6 finding 4)
* **Affected Scope:** `Lines 313-315, 585-587`
* **Discrepancy Description**: The copy reuses agy's rule: `CODEX_SUBAGENT_CFG_<NAME>` wins over `CODEX_SUBAGENT_<NAME>` (`src/routing.ts:518-523`, same as `agy-subagent/src/routing.ts:649-659`). The document does not state the rule.
* **Rationale & Recommendation**: State the rule in one sentence. Nothing needs to be built.

## Scope Judgment

**Shrink:**
- Drop `read_only` and the restored warning (S5-1).
- Drop `skill` or define it (S5-2).
- Drop the auth retry at prompt time (N3).
- Port agy's fake instead of building a replay engine (N1).
- Drop the dead permission tests (N2).

**Add only:**
- the mode read-back (S5-4)
- the `ultra` rejection (S5-6)
- redaction where the result leaves the server (N4)

**Reject:** the new mechanisms proposed at Stage 7: the `cwd` refusal, the concurrency cap and alias acceptance.

**Owner sign-off:** S5-1 and N3 reverse decisions recorded at lines 493-500 and 264-269.
