# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`Lines 1-470`, everything before "## Detailed Implementation Plan")

Stage 7, Critic Review. One round, with no resolution step. Standard: `feature-spec-standard.md` (for the design and structural reviews).

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-design` | completed |
| `egm-structural` | completed |
| `egm-style` | completed |

Severity counts: 0 Blocker, 16 Major, 15 Nit.

Coverage limits that the reviewers reported:
- `egm-style` had Grep denied. It did not check claims against agy-subagent or the fixtures.
- `egm-structural` verified one fixture header only, and did not read the agy sources.
- `egm-design` read the agy sources and made targeted fixture reads. It did not read the agy `tests/` or the agy design doc.

Fixture-confirmed claims (`egm-design`):
- -32602 on an unknown model or effort (q3-stale-model.ndjson:7,9).
- `_meta.quota.model_usage[0].model` (q6-workspace-edit.ndjson:89).
- The reset after `session/load` (q8-load-after-kill.ndjson:13).
- Cancel within 6 ms (q9-cancel.ndjson:45,48).
- No `session/request_permission` in any fixture.
- -32000 with no login (q13-no-login.ndjson:4).
- A bogus key passes `authenticate` and fails at the prompt (q13-bogus-api-key.ndjson:5,14).

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. `read_only` is called the hard switch for `deny_exec`, but read-only mode does not deny execution - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 85)
* **Affected Scope:** `Lines 94-95, 135-139, 248-255, 373-379`
* **Discrepancy Description**: Codex `read-only` mode blocks writes, not execution.
  - In q6-readonly-forced.ndjson:12, 64-77 the model ran `touch`. The command failed with "Read-only file system".
  - In q6-workspace-edit.ndjson:42-43, shell commands read `$HOME/.claude/...` outside the workspace.
  - Line 95 ("the hard switch") and Alt F's pro ("Real enforcement by the Codex sandbox") overstate what the mode does.
  - agy fires the "deny_exec was not enforced" warning on any unasked execute (agy routing.ts:471-490). With `read_only`/`search`, that warning would fire on almost every turn.
* **Rationale & Recommendation**: State per mode what Codex enforces: writes are blocked, execution is not, and reads anywhere are allowed. For `search` and `review`, mapping `deny_exec` to `read-only` loses nothing. Only `code` + `deny_exec` keeps the conflict, so reconsider Alt F per task type.

### 2. No mode or model rule for a cold `session/load` with an unknown task_type - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 75)
* **Affected Scope:** `Lines 195-201, 237-246, 283-286`
* **Discrepancy Description**: agy accepts a load of a session it has no record of, with `effectiveTaskType = req.taskTypeExplicit ?? null` (agy acp.ts:1151-1156). After the load, Codex resets to mode `agent`, model `gpt-5.6-sol` and effort `medium` (q8-load-after-kill.ndjson:13). The mode table has no row for a null task_type, and the design gives no model rule when the server has no cached model. The session would either stay in `agent`, which line 245 forbids, or run on sol, which line 69 forbids.
* **Rationale & Recommendation**: Add a null-task_type rule: default to `read-only`, or reject with `invalid_request`. Add a cold-load model rule: default to luna, or require `model`. Line 285 says sessions live only in memory, so state whether a cold load is supported at all.

### 3. `ultra` effort triggers automatic task delegation, and the design does not handle it - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 70)
* **Affected Scope:** `Lines 92-93, 109-110, 185-188, 212-214`
* **Discrepancy Description**: The live option list describes `ultra` as "Maximum reasoning with automatic task delegation" (setup.ndjson:5). The design accepts `ultra` (line 187). It also claims that child sessions show up as ordinary tool calls (line 93), but line 109 admits nobody observed this.
  - agy drops updates for unknown session ids (agy acp.ts:399-402).
  - The brief says Codex reports subagents as child sessions (concepts_brief.md:88-91).
  - Output and usage from delegated work could be lost, and `model_usage[0]` could name the delegated model.
* **Rationale & Recommendation**: Reject `ultra` until a recording of an `ultra` turn exists. Read the model from the `model_usage` entry that matches the requested model, not from index 0.

### 4. Redaction scope does not meet the goal "An API key never appears in a result" - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 70)
* **Affected Scope:** `Lines 78, 279-281, 424-428`
* **Discrepancy Description**: Redaction covers only the stderr tail and the log file.
  - q13-bogus-api-key.ndjson:11 sends 401 text with the masked fragment `sk-BOGUS***********7890` as an `agent_message_chunk`, so it reaches `response`.
  - The planned `sk-` rule (8+ characters, as in record.mjs:17) does not match a masked prefix.
  - In the write and read modes, model shell commands can read `~/.codex/auth.json` or print the environment into `response` or `tool_calls`.
* **Rationale & Recommendation**: Redact every outbound field (response, partial_response, tool_calls, tool_errors, warnings), and cover masked prefixes. Add a spike that runs `env | grep -i key` in workspace-write. State in the NFRs that the model can read any file the user can read. The environment-policy concern comes from reviewer memory and has no recording behind it.

### 5. The server cannot enforce the auth order "CODEX_API_KEY then OPENAI_API_KEY" - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 65)
* **Affected Scope:** `Lines 70-72, 264-266`
* **Discrepancy Description**: `authenticate` carries only `{"methodId":"api-key"}` (q13-bogus-api-key.ndjson:3, record.mjs:108). codex-acp reads the key from the environment it inherits at spawn. The design does not say which variable codex-acp reads or how the server enforces the order.
* **Rationale & Recommendation**: Specify the mechanism. One option: set the child's `OPENAI_API_KEY` from `CODEX_API_KEY` at spawn. The other: document codex-acp's own order with a source reference.

### 6. Retry on auth failure at `session/prompt` is ill-defined and costly - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 65)
* **Affected Scope:** `Lines 264-269`
* **Discrepancy Description**: The child authenticates once, so a retry after a prompt-time -32000 has nothing new to try.
  - The bogus-key prompt took about 14.5 s to fail (q13-bogus-api-key.ndjson:8 to 14), so a retry doubles that.
  - A re-sent prompt can duplicate the user turn in the Codex history.
  - An expired login with no key set can also cause a -32000.
* **Rationale & Recommendation**: Do not retry at the prompt stage. Map -32000 to `auth_required`, retire the child, and use `auth_method` to name the billing path that failed. If the retry stays, state how history duplication is avoided.

### 7. The expired-login and quota mappings rest on unrecorded behaviour - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 80)
* **Affected Scope:** `Lines 141-147 (CUJ 4), 270-272, 304, 438-439`
* **Discrepancy Description**: No fixture holds the -32603 "failed to load workspace requirements" response, so the fake server cannot replay CUJ 4. If the server maps every -32603 with that text to `auth_required`, it can misdiagnose a network or enterprise-requirements outage (the fixture plan is `<PLAN>`). `quota_exhausted` uses "rate or usage limit text", but the agy regexes are Gemini-specific (agy routing.ts:177-178), and the design records no Codex limit message.
* **Rationale & Recommendation**: Record a -32603 fixture, or mark that branch of CUJ 4 as unverified. Name the exact Codex usage-limit text or code, or move quota classification to Open Questions.

### 8. The parity claim is stronger than the evidence, and concurrency on one child is not observed - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 60), `egm-style` (confidence 65)
* **Affected Scope:** `Lines 39-41, 54-56, 73-75, 285-286, 335-338`
* **Discrepancy Description**: Line 73 says "Observable agy behaviour carries over", and lines 337-338 say the ported e2e tests serve as the parity check.
  - q5-two-modes runs its three prompts one after another (q5-two-modes.ndjson:21/58/59/88/89).
  - No fixture shows overlapping prompts, sibling-safe cancel or crash recovery under load on one codex-acp child.
  - Line 105 also admits that `json_schema` is untested.
* **Rationale & Recommendation**: Record two overlapping prompts on one child, with a cancel of one, before claiming parity. Otherwise reword the goal to "targeted; verified by ported tests" and list the behaviours that the spike checked.

### 9. Alternatives fail the Alternatives Rule: owner-attributed rejections without a link, and D and E not evaluated - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 85), `egm-structural` (confidence 80), `egm-style` (confidence 80)
* **Affected Scope:** `Lines 107-108, 326-329 (A), 351-352 (C), 354-371 (D, E), 378-379 (F), 390-391 (G), 400-402 (H), 410-411 (I), 419-420 (J)`
* **Discrepancy Description**: The standard requires each rejection to give specific, documented reasons. It forbids attributing a rejection to a maintainer without a link.
  - Each Reason for Rejection reads "Rejected by author: the owner chose ..." or cites "the brief's choice", and none has a link. Line 455 names beads ticket `cdx-9qq.1` without linking it.
  - D (`codex mcp-server`) and E are "Not evaluated", and their reason is identical.
  - D's pros are "From memory", and its cons say "most likely lacks". The cons are labelled "Not tested" and are still listed as cons.
  - D may be the cheapest credible option, because it needs only a manifest.
  - Read literally, the standard says such a spec "fails this standard". `egm-structural` treats this finding as the pass/fail gate.
* **Rationale & Recommendation**: Promote the technical trade-offs that the Cons bullets already hold into each Reason for Rejection, and link the decision record. For D, run the 30-minute spike (concepts_brief.md:191-194), or list with a doc link the contract fields that `codex mcp-server` cannot return. Otherwise mark D and E "Deferred, not evaluated", accept the gap in writing, and merge their duplicate rejection lines.

### 10. No Risks & Mitigations section - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 75), `egm-structural` (confidence 85)
* **Affected Scope:** Whole range (risks are scattered across `Lines 97-110, 279-281, 422-445`)
* **Discrepancy Description**: The standard requires failure modes, security implications and scalability limits, each with a mitigation. These risks have none:
  - One shared child serves all sessions (line 286), so a crash takes all of them down.
  - No cap limits concurrent sessions.
  - Fan-out drains the shared ChatGPT usage window (line 439).
  - Every turn costs a token floor of about 35k (line 436).
  - Inherited AGENTS.md and skills can steer tasks (lines 433-434).
  - `review` and `code` default to `workspace-write` (lines 429-431).
  - `deny_exec` is best-effort only.
  - The API-key path is unverified.
  - codex-acp version drift: only the README pins 2.2.2, and the server checks only the protocol version (lines 443-445).
  - Codex model ids can change.
  - Any absolute `cwd` becomes a writable root (agy routing.ts:255-259), so `cwd: "/home/<user>"` makes all of home writable.
* **Rationale & Recommendation**: Add an H2 "Risks & Mitigations" as a Risk | Impact | Mitigation table. Examples: warn on an `agentInfo.version` mismatch, refuse or warn when `cwd` is `$HOME` or `/`, and document the per-turn token floor.

### 11. agy alias names and the per-task default effort are dropped without notice - Severity: Major
* **Reviewer Lens:** `egm-design` (confidence 60)
* **Affected Scope:** `Lines 24-27, 60-64, 120-122, 223-235`
* **Discrepancy Description**: The goal says `codex_run` accepts every `agy_run` input.
  - agy callers pass `hydrogen`/`neon`/`carbon`/`orchestrator` (agy routing.ts:156-161, server.ts:43).
  - The brief records the mapping hydrogen=luna, neon=terra, carbon=sol (concepts_brief.md:24-25).
  - The design neither accepts these names nor names the error they return.
  - agy defaults effort per task type: search medium, review high, code medium (agy routing.ts:169-173). CUJ 1 says only "the default effort".
* **Rationale & Recommendation**: State the alias mapping, the result for `orchestrator`, and the default effort per task_type.

### 12. `auth_method` source is underspecified and can leak plan data or be dropped - Severity: Major
* **Reviewer Lens:** `egm-structural` (confidence 60), `egm-design` (fixture evidence)
* **Affected Scope:** `Lines 197, 275-277`
* **Discrepancy Description**: The notification holds `params.authStatus.kind`, not a top-level `kind` (q8-load-after-kill.ndjson:4).
  - Observed values: `account` (setup.ndjson:4) and `api_key` (q13-bogus-api-key.ndjson:4).
  - `label` embeds the plan name ("<PLAN LABEL>"), so reading it would break the "never returns plan" promise.
  - In q8 the notification arrives during `session/load`, and step 3 (line 197) drops the replayed notifications. The server could lose the auth status after a crash recovery.
* **Rationale & Recommendation**: Give the exact field path and the expected values. State that the server never reads `label`. Exempt `_auth/status_update` from the replay drop.

### 13. CUJ 1 says the server sets model `luna` - Severity: Major
* **Reviewer Lens:** `egm-structural` (confidence 70)
* **Affected Scope:** `Line 120`
* **Discrepancy Description**: Lines 219-233 say each tier resolves to a live id, and Codex rejects unknown values with -32602. The literal value `luna` would fail.
* **Rationale & Recommendation**: Write "sets the model that tier `luna` resolves to (for example `gpt-6-luna`)".

### 14. Three names for one decision-maker, and inconsistent decision labels - Severity: Major
* **Reviewer Lens:** `egm-style` (confidence 85), `egm-structural` (confidence 85, rated Nit)
* **Affected Scope:** `Lines 326, 336-343, 351, 362, 370, 378, 390, 400, 410, 419`
* **Discrepancy Description**: The document uses "author" (the header: dd), "owner" and "drafter" for decisions. Line 340 reads "The reason is the drafter's, not a decision of the author". "Rejected by author: the owner chose" mixes two of these roles in one phrase. A and D-J use "Reason for Rejection", and B and C use "Status". "The copy" (lines 336-337, 341) has no defined referent.
* **Rationale & Recommendation**: Use one role, or define each role once in the header. Use one label set, for example "Decision: Rejected | Not selected | Deferred" plus "Rationale". Replace "the copy" with "the ported runner".

### 15. Token-cost figures mix units and conditions - Severity: Major
* **Reviewer Lens:** `egm-style` (confidence 75), `egm-design` (confidence 80, rated Nit)
* **Affected Scope:** `Lines 395-396, 436-438`
* **Discrepancy Description**: Line 396 gives "about 193,000 tokens for one trivial task", and line 436 calls 35,000 "input tokens".
  - Both numbers are `totalTokens`. The 192,941 total is 152,448 cached tokens plus 39,954 fresh input (q6-workspace-edit.ndjson:89). The 35,000 total is 34,927 (q3).
  - The skill read failed ("No such file", q6-workspace-edit.ndjson:38). The cost came from round-trips spent searching for the skill, not from loading it.
* **Rationale & Recommendation**: Quote fresh-input and cached tokens separately, with one condition, the same in both places. Correct the cause.

### 16. An unverified third-party claim drives no decision - Severity: Major
* **Reviewer Lens:** `egm-style` (confidence 80)
* **Affected Scope:** `Lines 386-389`
* **Discrepancy Description**: "One third-party write-up says Codex CLI 0.149 removed ... That claim is not verified." The claim names no source, and other reasons already reject that alternative.
* **Rationale & Recommendation**: Drop the claim, or cite its source.

### 17. "Model ids carry no tier word" contradicts the resolver - Severity: Nit
* **Reviewer Lens:** `egm-design` (confidence 80)
* **Affected Scope:** `Lines 45-46, 223-225`
* **Discrepancy Description**: Live ids contain the tier as a hyphen part, for example `gpt-6-luna` (setup.ndjson:5). The whole-part rule would also match a suffixed id such as `gpt-6.1-sol-mini` as `sol`.
* **Rationale & Recommendation**: Say "agy tier words", and define how the resolver treats suffixed ids.

### 18. "1,400-line AcpRunner" is wrong - Severity: Nit
* **Reviewer Lens:** `egm-design` (confidence 85)
* **Affected Scope:** `Line 333`
* **Discrepancy Description**: `class AcpRunner` spans agy acp.ts:668-1518, about 850 lines. The whole file is 1,518 lines.
* **Rationale & Recommendation**: Correct the figure.

### 19. The NO_BROWSER claim has no fixture behind it - Severity: Nit
* **Reviewer Lens:** `egm-design` (confidence 50)
* **Affected Scope:** `Lines 192-193`
* **Discrepancy Description**: record.mjs:26 sets `NO_BROWSER=1`, yet all fixtures still list the `chat-gpt` auth method.
* **Rationale & Recommendation**: Record one fixture that shows the method hidden, or cite where someone observed it.

### 20. Permission handling departs from agy without saying so, and a missing `codex` binary has no error class - Severity: Nit
* **Reviewer Lens:** `egm-design` (confidence 55)
* **Affected Scope:** `Lines 206-208, 249-251`
* **Discrepancy Description**: agy allows non-execute requests and rejects only execute under `deny_exec` (agy acp.ts:518-536). The design rejects every request. `codex_missing` covers only `codex-acp`, so a missing `codex` binary would surface as `protocol_error`.
* **Rationale & Recommendation**: List the permission change among the README differences. Extend `codex_missing` to cover the `codex` binary.

### 21. A missing luna makes every default call fail - Severity: Nit
* **Reviewer Lens:** `egm-design` (confidence 55)
* **Affected Scope:** `Lines 67-69, 226-230`
* **Discrepancy Description**: With no `model` set, an absent luna yields `model_not_found` on every call. This can happen on API-key accounts, whose model list no fixture records. The brief asked the design to name a fallback (concepts_brief.md:72-73).
* **Rationale & Recommendation**: State the consequence under Risks or Open Questions.

### 22. Subjective or unmeasurable wording - Severity: Nit
* **Reviewer Lens:** `egm-style` (confidence 70)
* **Affected Scope:** `Lines 49-50, 262, 267, 289-290, 306, 438`
* **Discrepancy Description**:
  - "unhelpful internal error" (line 49)
  - "stray" (line 262) and "bogus" (line 267)
  - "with no extra delay" (line 289)
  - "the cheapest" (line 438)
  - "check the log file and versions" (line 306)
* **Rationale & Recommendation**: Quote the -32603 text. Use "unrelated" and "invalid". Give measured milliseconds, or say no one measured them. Cite a price source, or write "lowest tier by name". Name the codex-acp and protocol versions.

### 23. Undefined or overloaded terms - Severity: Nit
* **Reviewer Lens:** `egm-style` (confidence 70)
* **Affected Scope:** `Lines 11-12, 33, 74, 252-254, 290, 311-315`
* **Discrepancy Description**:
  - "warm" is undefined.
  - "sibling" has three meanings: the plugin, the cancel and the turns.
  - The agy meaning of `deny_readonly_exec` is opaque to a new reader.
  - The five options appear without the `CODEX_SUBAGENT_` prefix.
* **Rationale & Recommendation**: Define each term once. State the `deny_readonly_exec` meaning in one sentence. Spell out the option names in full.

### 24. The model goal has ambiguous wording - Severity: Nit
* **Reviewer Lens:** `egm-style` (confidence 60)
* **Affected Scope:** `Lines 76-77`
* **Discrepancy Description**: "never only the requested one" can be read in more than one way.
* **Rationale & Recommendation**: "The reported `model` is the model that ran, read from the prompt result, not the requested value."

### 25. Rules repeat across sections - Severity: Nit
* **Reviewer Lens:** `egm-style` (confidence 70)
* **Affected Scope:** `Lines 77-78, 118-139, 237-247, 279-281, 351-352, 424-432`
* **Discrepancy Description**:
  - The API-key redaction rule appears three times.
  - The read-only/workspace-write mapping appears four times.
  - Alt C says "Not tested." twice.
* **Rationale & Recommendation**: State each rule once, and cross-reference it.

### 26. An AGENTS.md caveat has no reader decision - Severity: Nit
* **Reviewer Lens:** `egm-style` (confidence 55)
* **Affected Scope:** `Lines 292-293, 433-434`
* **Discrepancy Description**: "A task can follow instructions written for interactive Codex sessions" names no operator choice.
* **Rationale & Recommendation**: Drop the caveat, or move it to the README and the cost warning with the choice named. Overlaps finding 10.

### 27. Open Questions mixes decisions with unknowns and sits too early - Severity: Nit
* **Reviewer Lens:** `egm-style` (confidence 70), `egm-structural` (confidence 60)
* **Affected Scope:** `Lines 97-110, 459-467`
* **Discrepancy Description**: "The owner chose the ACP route" is a decision. The child-sessions item repeats Non-Goal 92-93. The section refers to alternatives and `json_schema` details that the document defines later. Future Improvements repeats four of its five items.
* **Rationale & Recommendation**: Remove the decided items, and move the section after Alternatives. An alternative is to merge it with Future Improvements as "Open Questions & Follow-ups".

### 28. Additional Resources and Future Improvements sit under NFR - Severity: Nit
* **Reviewer Lens:** `egm-structural` (confidence 80)
* **Affected Scope:** `Lines 447, 457`
* **Discrepancy Description**: Both are H3s under "Non-Functional Requirements", and neither is a non-functional requirement.
* **Rationale & Recommendation**: Promote both to H2.

### 29. Standard header names differ - Severity: Nit
* **Reviewer Lens:** `egm-structural` (confidence 55)
* **Affected Scope:** `Lines 31, 58, 82, 157`
* **Discrepancy Description**: The standard uses "Problem Statement", "Goals & Non-Goals" and "Proposed Architecture". The document uses "The Problem", separate "Goals" and "Non-Goals", and "Technical Plan (Architecture)". The content maps cleanly.
* **Rationale & Recommendation**: Optional. Rename the headers to the standard terms.

### 30. References are not links - Severity: Nit
* **Reviewer Lens:** `egm-structural` (confidence 75)
* **Affected Scope:** `Lines 449-455`
* **Discrepancy Description**: `github.com/agentclientprotocol/codex-acp` has no scheme. The repo files and `cdx-9qq.1` appear as bare code spans.
* **Rationale & Recommendation**: Use Markdown links: https URLs for external pages and relative links for repo files.

### 31. One line exceeds the wrap width - Severity: Nit
* **Reviewer Lens:** `egm-structural` (confidence 70)
* **Affected Scope:** `Line 206`
* **Discrepancy Description**: The line is about 84 characters long, but the document wraps at 80.
* **Rationale & Recommendation**: Rewrap the line.
