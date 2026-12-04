# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`Lines 1-659`, the FeatureRange before "## Detailed Implementation Plan" at line 660)

Stage 7 (Critic Review), round 2 of the revised document. One round, no resolution step. Standard for design and structural: `feature-spec-standard.md`. Style used no standard.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-design` | completed |
| `egm-structural` | completed |
| `egm-style` | completed |

**Severity totals after deduplication:** 1 Blocker, 15 Major, 19 Nit.

**Coverage limits that reviewers reported:**
- No reviewer verified the `src/...` line citations (`src/acp.ts`, `src/routing.ts`).
- The fixture line citations were checked only in part.
- Design read only the agy README. Style and structural did not read the agy sources.
- Style had no Grep/Glob access.

## Prioritized Findings (Blockers -> Major -> Nits)

### deny_exec no-op is credited to an owner decision that its cited record contradicts - Severity: Blocker
* **Reviewer Lens:** `egm-design` (Blocker), `egm-structural` (Major), `egm-style` (Major)
* **Affected Scope:** `Lines 559-567` (Alternative F). The decision is also relied on at 74-76, 112-113, 337-341, 488 and 576-577 (Alternative G), and the labelling rule is at 503-504.
* **Discrepancy Description**: Alternative F says "Rejected by the owner" and cites `concepts_brief.md:219-223`. Those lines record a different decision: `deny_exec` keeps the agy meaning, the server rejects execute permission requests on a best-effort basis, and a "deny_exec was not enforced" warning is added. The "owner decision of 2026-12-04 that makes `deny_exec` a no-op" has no linked record. Outside the range, line 981 calls it "owner decision Q1", also with no link.
* **Rationale & Recommendation**: The Alternatives Rule forbids crediting a rejection to a maintainer without a link. The document's own rule at 503-504 requires the record of the owner's decision. This is the main contract change of the spec. Link the dated record of the no-op decision and say that it supersedes `concepts_brief.md:219-223`. If no record exists, relabel it "Drafter's proposal, pending owner". Remove the 219-223 citation as support for the no-op.

### Alternative E has no evaluation and no reason for rejection - Severity: Major
* **Reviewer Lens:** `egm-design`, `egm-structural`, `egm-style`
* **Affected Scope:** `Lines 555-557`
* **Discrepancy Description**: The entry reads only "Decision: Not selected, not evaluated." It has no Pros, no Cons and no owner. The brief has the material (`concepts_brief.md:195-197`): it needs no new code, and its result does not have the `agy_run` shape. The brief also records that the owner chose the ACP route (`concepts_brief.md:258-259`).
* **Rationale & Recommendation**: The standard fails a rejection that has no specific, documented reason. Add Pros (no new code) and Cons (no `agy_run` result shape: no tiers, `digest`, `json_schema` or typed errors). Cite `concepts_brief.md:258-259` for the owner's choice of the ACP route, or drop the entry.

### Alternative C is rejected for a reason that also applies to the chosen design - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 23-24, 536-541`; Risks table `479-499`
* **Discrepancy Description**: C is rejected partly because OpenAI calls app-server "experimental and isn't supported for production workloads". The chosen route depends on app-server too: `codex-acp` wraps it (line 24 and the `codex-acp` README). The Risks table does not name this dependency.
* **Rationale & Recommendation**: This is not a valid trade-off. Remove that con from C, or add a Risks row for the dependency on experimental app-server through `codex-acp`. Mitigate the row with version pinning and the protocol check.

### The list of behaviour changes against agy is incomplete - Severity: Major
* **Reviewer Lens:** `egm-design` (Major), `egm-style` (Nit)
* **Affected Scope:** `Lines 22, 73-76`
* **Discrepancy Description**: Line 74 says "the three that change behaviour are…", and line 22 sends the reader to Goals, which then defers to a README that does not exist yet. The following differences are left out of the list:
  * agy falls back from one tier to the next (agy README:99-107), and this design never does (79-81, 269-270).
  * `/codex-review` drops `deny_exec` and runs in `workspace-write` (462-465). `agy-review` uses `deny_exec`.
  * `DENY_READONLY_EXEC` is dropped (340-341).
  * A cold-loaded session is forced to `read-only` (317).
  * `auth_method` is added, and `codex_missing` and `auth_required` are renamed (442-443).
  * No `warnings` are set (241-242).
* **Rationale & Recommendation**: The spec promises contract parity, so callers that migrate need the full list. Replace the "three" claim with one complete table of `agy_run` differences in this document, and point line 22 at it. Record who decided to drop the fallback.

### Overview states API-key support that was never observed - Severity: Major
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Line 33`; related `82, 382-384, 495, 632`
* **Discrepancy Description**: "The plugin works with a ChatGPT subscription login and with an API key" is stated as fact. Lines 495 and 632 and `concepts_brief.md:159` say no valid key was observed. The API-key crash recovery path is inferred.
* **Rationale & Recommendation**: Calibrate the claim, for example: "Targets both; only the ChatGPT login was verified (see Open Questions)."

### A stray API key can silently switch billing from subscription to the API - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 82-84, 345-357`; Risks table
* **Discrepancy Description**: Rule 2 authenticates with `api-key` whenever setup returns -32000 and either `CODEX_API_KEY` or `OPENAI_API_KEY` is set. Other tools often set `OPENAI_API_KEY`. A user without a saved ChatGPT login is then billed through the API with no opt-in. The only signal is `auth_method`, after the fact. The brief flagged this hazard (`concepts_brief.md:80-81`, ideal at 116), but the Risks table omits it.
* **Rationale & Recommendation**: Add the Risks row and choose a mitigation. Options: accept only `CODEX_API_KEY`, require an opt-in setting, or warn on the first turn billed to the API key.

### The "astra is not live" claim is wrong for API-key accounts, and the live list differs by auth method - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 158-159, 250-263` (CUJ 5, model and tier resolution)
* **Discrepancy Description**: `q13-bogus-api-key.ndjson:7` (an API-key session) lists `gpt-6-astra` and has no `gpt-6.1-terra`. In that list, terra resolves to `gpt-5.6-terra`, and the list also holds `gpt-5.5` with no tier word. The spec presents `setup.ndjson:5` as "the spike's live list".
* **Rationale & Recommendation**: Cite both lists and correct CUJ 5. State that the tier result depends on the account and the auth method. Say what happens when a reload under the other auth method cannot find the stored model.

### Session options that change cost and behaviour are not pinned - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 218-226, 306-335`
* **Discrepancy Description**: `setup.ndjson:5` shows two more config options: `fast-mode` ("1.5x speed, increased usage") and `collaboration_mode` (`plan`). The server pins only mode, model and reasoning_effort. Per the brief (143-144), `session/load` resets values to their defaults.
* **Rationale & Recommendation**: A user default of fast mode bills more on every turn. A user default of plan mode can make `code` turns plan instead of edit. Set `fast-mode=off` and `collaboration_mode=default` on new and loaded sessions and read them back like the mode. Otherwise, state in Risks why not.

### A retired child with a stuck cancelled turn has no kill deadline - Severity: Major
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 38-42, 401-407`
* **Discrepancy Description**: After the cancel grace time, a retired child is killed only when its last running turn ends. The case being handled is a turn that ignored cancel, so that turn may never end. The backing code at `src/acp.ts:663-685, 1287-1305` was not verified.
* **Rationale & Recommendation**: The result is a leaked process with possible quota use and no session to observe it. Add a hard kill deadline (grace x N, or a fixed maximum), or add a Risks row that states the bound.

### Overlapping prompts on one child are a Goal with no live evidence - Severity: Major
* **Reviewer Lens:** `egm-design` (structural also lists this item as an unrecorded unknown)
* **Affected Scope:** `Lines 85-90, 399-400, 485`
* **Discrepancy Description**: Line 89 admits that no overlapping prompts were recorded and that tests against the fake cover them. A fake ported from agy cannot show how real `codex-acp` behaves under concurrent turns. The README mentions a Codex "writer lock".
* **Rationale & Recommendation**: If Codex serialises or rejects overlapping turns, concurrent use hangs until the timeout. Record one live fixture with two overlapping `session/prompt` calls before freeze. Otherwise, list it as a risk with a fallback, such as one child per busy session.

### No stated scalability, concurrency or shared-quota limits - Severity: Major
* **Reviewer Lens:** `egm-structural`, `egm-design`
* **Affected Scope:** `Lines 399-400, 479-499, 498, 606-628`
* **Discrepancy Description**: "Sessions live in memory until the MCP server exits" and "One child serves all sessions" grow with no upper limit. Measured cost is about 35k tokens for a bare prompt (q3:17) and 74k-193k for recorded turns. These turns drain the same ChatGPT window as the user's interactive Codex work. The only mitigation, "default luna; quota_exhausted", rests on inferred quota text patterns (451-452).
* **Rationale & Recommendation**: The standard requires scalability limits and their mitigation. Add Risks or NFR rows for session-map growth, concurrent turns per child and shared-quota drain. State each limit, or its deliberate absence, with a mitigation. Options: a `MAX_CONCURRENT_TURNS` setting, or an explicit accepted risk with the expected peak. Record a real usage-limit message before relying on the `quota_exhausted` classifier.

### Unresolved unknowns stay in the architecture text and never reach Open Questions - Severity: Major
* **Reviewer Lens:** `egm-structural` (Major), `egm-style` (Nit, NO_BROWSER placement)
* **Affected Scope:** `Lines 200-205, 89-90, 362-370, 382-384, 451-452` (against the list at `630-642`)
* **Discrepancy Description**: Step 2 of the request flow contains a five-line debate about `NO_BROWSER` and ends "The fixtures do not settle this". In contrast, `concepts_brief.md:157-158` states the effect as observed. The following items are also marked inferred or unrecorded, but Open Questions (five items) lists none of them:
  * overlapping prompts on one child;
  * a fresh child picking up a new `codex login`;
  * API-key session load failing with `-32000`;
  * the quota text patterns;
  * the expired-login mapping.
* **Rationale & Recommendation**: A reader of Open Questions gets an incomplete list, and `NO_BROWSER` decides whether the ChatGPT login path works. Add one Open Questions entry per item, each with a section reference and a planned live-smoke item (or "none planned"). Move the `NO_BROWSER` evidence there. Keep the one-line decision in step 2.

### Close and delete are advertised, but the spec reasons as if they were unknown - Severity: Major
* **Reviewer Lens:** `egm-style` (Major), `egm-design` (Nit)
* **Affected Scope:** `Lines 278-281, 499, 637`
* **Discrepancy Description**: "The server does not close it, because no fixture records a close call." But `setup.ndjson:2` advertises `sessionCapabilities.close` and `delete`. Open Questions names `resume` but not `close`. Every `codex_run` session persists in the user's `~/.codex` history, not only the empty `model_not_found` sessions.
* **Rationale & Recommendation**: Reword: "`codex-acp` advertises `close`/`delete` (`setup.ndjson:2`), but no call was recorded." Add `close` to Open Questions next to `resume`. Delete probe sessions, or document the effect on the user's Codex history and disk.

### Risks preamble claims every row has a mitigation in the design - Severity: Major
* **Reviewer Lens:** `egm-style` (Major), `egm-structural` (Nit)
* **Affected Scope:** `Lines 481, 495, 496, 499`
* **Discrepancy Description**: "Each mitigation below is already part of this design." But row 495 is a future smoke-test report, row 496 says "None in the server" and row 499 says "Documented".
* **Rationale & Recommendation**: Reword to "Mitigation, or 'accepted' where none exists", and mark the accepted risks explicitly.

### Token-cost explanation assigns a cause without a measurement - Severity: Major
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 618-621`
* **Discrepancy Description**: "The cost came from that search, not from loading a skill" assigns the 192,941 tokens to one cause. No per-step breakdown is cited, and 152,448 of those tokens are cached input re-sent across tool steps. `concepts_brief.md:160-161` says the task "read a skill file".
* **Rationale & Recommendation**: State only what was observed (`q6-workspace-edit.ndjson:37-48`). Drop the causal sentence, or back it with per-step usage figures.

### "holds" carries two meanings in the mode table - Severity: Major
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 37-38` (definition), `316-317` (table rows)
* **Discrepancy Description**: "Warm session" means the server "still holds" the session in memory on a running child. Row 316 says a session "reloaded after a crash" is one the server "holds", which here means "has a stored record". Row 317 uses "does not hold" for a cold load. An implementer cannot tell which meaning decides between the two rows.
* **Rationale & Recommendation**: Use one term for each idea, for example "known session" (stored record and mode) and "warm session" (live on the current child), and reword rows 316-317 with them.

### Alternatives do not share one entry structure - Severity: Nit
* **Reviewer Lens:** `egm-structural`, `egm-style`
* **Affected Scope:** `Lines 503-504, 543-557`
* **Discrepancy Description**: D uses "Finding" instead of Pros/Cons. E has only a Decision. Line 503 requires that every "Not selected" entry says whose reason it is.
* **Rationale & Recommendation**: Give every alternative the same fields. For D: "Pros: none (removed command)", with the Finding text as Cons.

### Section header name differs from the standard - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Line 479` (compare 66, 630)
* **Discrepancy Description**: The header reads "## Risks and Mitigations", while the standard and the other headers use "&".
* **Rationale & Recommendation**: Rename it to "## Risks & Mitigations".

### Section order differs from the standard's list - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 479-628`
* **Discrepancy Description**: Risks comes before Alternatives. Non-Functional Requirements sits after Alternatives, although Goals and Architecture point forward to it (409, 433, 582). The standard's list is non-exhaustive.
* **Rationale & Recommendation**: Optional reorder: Architecture, NFR, Alternatives, Risks & Mitigations, Open Questions, References.

### Link styles are mixed, and one path is machine-specific - Severity: Nit
* **Reviewer Lens:** `egm-structural`
* **Affected Scope:** `Lines 539, 546-547, 650-653`; README citations at `356, 453, 574`
* **Discrepancy Description**: Body URLs are bare text. Line 650 gives `$HOME/Gemini/agy-subagent` as plain text. `docs/session-options.md` has no link. The README section citations do not link the README.
* **Rationale & Recommendation**: Use `[text](url)` throughout, and replace the absolute home path with a repository-relative or remote reference.

### Reference to a "Review disposition" outside the feature range - Severity: Nit
* **Reviewer Lens:** `egm-design`, `egm-structural`, `egm-style`
* **Affected Scope:** `Lines 648-649` (against line 797, outside the range)
* **Discrepancy Description**: The entry points to `../../review-round-1/consolidated_review_report.md` for "the Review disposition", which is not in lines 1-659. The repository-files table lists the report with no directory.
* **Rationale & Recommendation**: Make the path the same in both places. Consider moving References to the end of the document, or out of the feature range.

### Alternative C credits facts to a source that does not contain them - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 534-535`
* **Discrepancy Description**: The claims about per-turn sandbox and approval policy, a model list call and native output schemas are cited "per the `codex-acp` documentation". The saved README has none of them.
* **Rationale & Recommendation**: Cite the exact document (for example `docs/session-options.md`), or mark the claims as unverified.

### Ported-runner claim goes beyond its evidence - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 526-527, 89-90`
* **Discrepancy Description**: "already has these behaviours and typechecks": typechecking shows only that the code compiles. "ported tests against the fake cover them" reads as if those tests exist and pass.
* **Rationale & Recommendation**: State the test status (planned, or passing at commit X).

### Metadata lines conflict with the "Drafter's reason" decisions - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 3-6` (against 526, 540, 552, 576, 587)
* **Discrepancy Description**: "the owner makes every decision this document records" conflicts with lines 5-6 and with the drafter-reasoned decisions.
* **Rationale & Recommendation**: Say which labels mark owner decisions and which mark drafter recommendations that await owner review.

### Same caveats repeated in many places - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `deny_exec` no-op at 75, 112-113, 337-341, 488, 559-567; key echo at 93-94, 390-394, 496; missing-skill cost at 432-433, 618-621
* **Discrepancy Description**: Each restatement adds reading cost and a chance of drift (see the Blocker).
* **Rationale & Recommendation**: State each fact once and cross-reference it from the other places.

### "Two name generations" undercounts - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 58-59, 594`
* **Discrepancy Description**: `setup.ndjson:5` shows three version prefixes: `6.1`, `6` and `5.6`.
* **Rationale & Recommendation**: Say "several version prefixes (`6.1`, `6`, `5.6`) are live at once".

### Two `thought_level` rules read as if they conflict - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 290-291, 296-298`
* **Discrepancy Description**: An unlisted default keeps Codex's value, but an unlisted value returns `invalid_request`.
* **Rationale & Recommendation**: Start line 296 with "A caller-supplied value...".

### Subjective wording in Alternative I - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Line 593`
* **Discrepancy Description**: "Simple to read and to test" has no measure.
* **Rationale & Recommendation**: Make it concrete: "No resolution code; tests need no model list."

### `usage` fallback mixes two measures - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 245-246`
* **Discrepancy Description**: The prompt `usage` holds token counts. `usage_update` holds `{used, size}`, which is context-window occupancy (q6-readonly-forced:78). The brief warned of this at line 106.
* **Rationale & Recommendation**: On fallback, map it to a distinct field or return null.

### "Read-only file system" evidence is mostly model narration - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 142-145, 326-327`
* **Discrepancy Description**: The string appears only in agent-message chunks (q6-readonly-forced:64-71). `q8:9` is replayed history with different wording.
* **Rationale & Recommendation**: Cite a tool-call output or the file's absence, or say that the evidence is the model's own report.

### NO_BROWSER from the user's environment reaches the child - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 199-205`
* **Discrepancy Description**: The server does not set `NO_BROWSER`, but it does not strip it either. Remote and SSH users often have it set, and per the README it hides the ChatGPT auth method.
* **Rationale & Recommendation**: Delete `NO_BROWSER` from the child's environment.

### A missing skill could be rejected before any tokens are spent - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 426-433`
* **Discrepancy Description**: `available_commands_update` lists the installed skills as `$name` (q13-bogus-api-key:9), but the spec does not use this list.
* **Rationale & Recommendation**: Validate `skill` against that list before prompting.

### `ultra` rejection rationale conflicts with the codex-acp README - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 110-111, 292-295, 634-636`
* **Discrepancy Description**: Per the README, without the subagent contract, subagent work "stays an ordinary ACP tool call". It does not escape tracking.
* **Rationale & Recommendation**: Restate the reason as cost or unverified behaviour.

### A cold load accepts any session id on disk - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 210-217, 317`
* **Discrepancy Description**: The server can load and append turns to the user's own interactive Codex sessions. After a restart, a former `code` session silently becomes `read-only`, and its writes fail without an error code.
* **Rationale & Recommendation**: Document both effects. Consider a warning when a cold load forces `read-only`.

### Smaller auth and versioning gaps - Severity: Nit
* **Reviewer Lens:** `egm-design`
* **Affected Scope:** `Lines 362-367, 387-390, 624-628`
* **Discrepancy Description**: There are three gaps:
  * An expired login with a key set returns `auth_required`, and its hint does not mention the key.
  * `redactSecrets` misses ChatGPT bearer and refresh tokens. `record.mjs` does redact Bearer tokens.
  * `ACP_CMD` defaults to an unpinned `codex-acp` on PATH.
* **Rationale & Recommendation**: Extend the redaction to Bearer tokens. Warn when `agentInfo.version` differs from the tested version.
