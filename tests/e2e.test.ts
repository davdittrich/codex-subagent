import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { fakeAcpPath, parseToolJson, withMcpClient } from "./mcp-helper.js";

// The fake echoes the session's mode in the reply: " mode=<value> prompt=...".
const modeOf = (body: Record<string, unknown>): string | undefined =>
  (body.response as string).match(/ mode=(\S+) /)?.[1];

describe("CUJ 1: Cold single-turn codex_run tracer bullet", () => {
  it("defaults code and search turns to gpt-6-luna/medium", async () => {
    await withMcpClient({}, async (client) => {
      for (const [args, mode] of [
        [{ prompt: "hi" }, "workspace-write"],
        [{ prompt: "hi", task_type: "search" }, "read-only"],
      ] as const) {
        const res = await client.callTool({ name: "codex_run", arguments: args });
        assert.equal(res.isError, false);
        const body = parseToolJson(res);
        assert.equal(body.model, "gpt-6-luna");
        assert.equal(body.thought_level, "medium");
        assert.equal(modeOf(body), mode);
      }
    });
  });

  it("rejects a thought_level outside the live list and names the list", async () => {
    await withMcpClient({}, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "hi", thought_level: "minimal" },
      });
      assert.equal(res.isError, true);
      const body = parseToolJson(res);
      assert.equal(body.error_code, "invalid_request");
      assert.equal(
        body.message,
        'thought_level "minimal" is not supported by the active model. Live values: low, medium, high, xhigh, max.',
      );
    });
  });

  it("routes review to gpt-6-luna/high, emits progress, and respects verbose flag", async () => {
    await withMcpClient({}, async (client) => {
      const progressEvents: unknown[] = [];
      const res = await client.callTool(
        {
          name: "codex_run",
          arguments: {
            prompt: "Review src/acp.ts [TOOL_CALL]",
            task_type: "review",
            verbose: false,
          },
        },
        undefined,
        {
          onprogress: (p) => progressEvents.push(p),
        },
      );

      assert.equal(res.isError, false);
      const body = parseToolJson(res);
      assert.equal(body.model, "gpt-6-luna");
      assert.equal(body.thought_level, "high");
      assert.equal(modeOf(body), "workspace-write");
      assert.equal(body.tool_calls_count, 1);
      assert.equal(body.tool_calls, undefined);
      assert.equal(body.stop_reason, "end_turn");
      assert.ok(typeof body.session_id === "string" && body.session_id.length > 0);
      assert.ok(progressEvents.length >= 1);

      const resVerbose = await client.callTool({
        name: "codex_run",
        arguments: {
          prompt: "Review again [TOOL_CALL]",
          task_type: "review",
          verbose: true,
        },
      });
      assert.equal(resVerbose.isError, false);
      const bodyVerbose = parseToolJson(resVerbose);
      assert.deepEqual(bodyVerbose.tool_calls, [
        { kind: "read", title: "Read src/acp.ts", status: "completed" },
      ]);
    });
  });
});

describe("CUJ 2: Warm multi-turn sessions, follow-up overrides, and crash recovery", () => {
  it("reuses warm session, preserves model across task_type change, and rejects cwd mismatch", async () => {
    await withMcpClient({}, async (client) => {
      const t1 = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { prompt: "first", task_type: "review" },
        }),
      );
      assert.equal(t1.model, "gpt-6-luna");
      assert.equal(modeOf(t1), "workspace-write");
      const sid = t1.session_id as string;
      const pid1 = (t1.response as string).match(/pid=(\d+)/)?.[1];

      // Follow-up with task_type: "search" but no model -> keeps session.model (luna)
      const t2 = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: {
            session_id: sid,
            prompt: "follow-up",
            task_type: "search",
          },
        }),
      );
      assert.equal(t2.model, "gpt-6-luna");
      assert.equal(t2.thought_level, "high");
      assert.equal(modeOf(t2), "read-only");
      assert.ok((t2.response as string).includes(`pid=${pid1} turn=2`));
      // Warm: no session/load (which would reset the config); only the mode was set again.
      assert.ok((t2.response as string).includes("cfgcalls=4"));
      assert.ok(!(t2.response as string).includes("web search"));

      // Mismatched cwd fails with invalid_request and preserves session_id
      const badCwd = await client.callTool({
        name: "codex_run",
        arguments: {
          session_id: sid,
          prompt: "bad cwd",
          cwd: "/tmp",
        },
      });
      assert.equal(badCwd.isError, true);
      const errBody = parseToolJson(badCwd);
      assert.equal(errBody.error_code, "invalid_request");
      assert.equal(errBody.session_id, sid);
    });
  });

  it("keeps model and thought level on a warm follow-up without re-sending them", async () => {
    await withMcpClient({}, async (client) => {
      const t1 = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { prompt: "first", task_type: "search", model: "sol", thought_level: "low" },
        }),
      );
      assert.equal(t1.model, "gpt-6.1-sol");
      assert.equal(t1.thought_level, "low");
      // mode, model and reasoning_effort were each set once.
      assert.ok((t1.response as string).includes("cfgcalls=3"));

      const t2 = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { session_id: t1.session_id, prompt: "follow-up" },
        }),
      );
      assert.equal(t2.model, "gpt-6.1-sol");
      assert.equal(t2.thought_level, "low");
      // The agent already holds model and effort: only the mode is set again.
      assert.ok((t2.response as string).includes("cfgcalls=4"));
    });
  });

  it("keeps a session's mode on a follow-up that sets neither read_only nor task_type", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-keepmode-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    try {
      await withMcpClient({ FAKE_ACP_STATE_FILE: stateFile }, async (client) => {
        const call = async (args: Record<string, unknown>) =>
          parseToolJson(await client.callTool({ name: "codex_run", arguments: { cwd: tmpDir, ...args } }));

        // read_only wins over the default code task type; a bare follow-up keeps it.
        const t1 = await call({ prompt: "one", read_only: true });
        assert.equal(modeOf(t1), "read-only");
        const sid = t1.session_id as string;
        assert.equal(modeOf(await call({ session_id: sid, prompt: "two" })), "read-only");

        // A task_type changes it, and the new mode is the one kept.
        assert.equal(modeOf(await call({ session_id: sid, prompt: "three", task_type: "code" })), "workspace-write");
        assert.equal(modeOf(await call({ session_id: sid, prompt: "four" })), "workspace-write");

        // read_only false beats a search task type, and is kept.
        assert.equal(
          modeOf(await call({ session_id: sid, prompt: "five", task_type: "search", read_only: false })),
          "workspace-write",
        );
        assert.equal(modeOf(await call({ session_id: sid, prompt: "six", read_only: true })), "read-only");

        // After a child crash the reloaded session gets the stored mode, not the load default.
        await client.callTool({ name: "codex_run", arguments: { session_id: sid, prompt: "[CRASH_NOW]" } });
        assert.equal(modeOf(await call({ session_id: sid, prompt: "after crash" })), "read-only");
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("recovers transparently after child crash via session/load and drops replayed updates", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cuj2-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    try {
      await withMcpClient({ FAKE_ACP_STATE_FILE: stateFile }, async (client) => {
        // Values that differ from the fake's load defaults (gpt-5.6-sol, medium).
        const t1 = parseToolJson(
          await client.callTool({
            name: "codex_run",
            arguments: {
              prompt: "turn 1",
              task_type: "review",
              model: "sol",
              thought_level: "low",
              cwd: tmpDir,
            },
          }),
        );
        const sid = t1.session_id as string;
        const pid1 = (t1.response as string).match(/pid=(\d+)/)?.[1];

        const crashRes = await client.callTool({
          name: "codex_run",
          arguments: { session_id: sid, prompt: "[CRASH_NOW]" },
        });
        assert.equal(crashRes.isError, true);
        const crashErr = parseToolJson(crashRes);
        assert.equal(crashErr.error_code, "protocol_error");
        assert.equal(crashErr.session_id, sid);

        const t3 = parseToolJson(
          await client.callTool({
            name: "codex_run",
            arguments: { session_id: sid, prompt: "after crash" },
          }),
        );
        const pid2 = (t3.response as string).match(/pid=(\d+)/)?.[1];
        assert.notEqual(pid2, pid1);
        assert.equal(t3.model, "gpt-6.1-sol");
        assert.equal(t3.thought_level, "low");
        // session/load reset the config; mode, model and reasoning_effort were set again.
        assert.ok((t3.response as string).includes("cfgcalls=3"));
        assert.ok(!(t3.response as string).includes("REPLAYED_HISTORY_MUST_BE_DROPPED"));
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("sets mode, model and effort again after session/load even when they equal the load defaults", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cuj2-same-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    try {
      await withMcpClient({ FAKE_ACP_STATE_FILE: stateFile }, async (client) => {
        const t1 = parseToolJson(
          await client.callTool({
            name: "codex_run",
            arguments: { prompt: "turn 1", model: "gpt-5.6-sol", thought_level: "medium", cwd: tmpDir },
          }),
        );
        const sid = t1.session_id as string;
        await client.callTool({ name: "codex_run", arguments: { session_id: sid, prompt: "[CRASH_NOW]" } });
        const t3 = parseToolJson(
          await client.callTool({ name: "codex_run", arguments: { session_id: sid, prompt: "after crash" } }),
        );
        assert.equal(t3.model, "gpt-5.6-sol");
        assert.equal(t3.thought_level, "medium");
        assert.ok((t3.response as string).includes("cfgcalls=3"));
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("evicts a session that session/load reports as not found", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-evict-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    try {
      await withMcpClient({ FAKE_ACP_STATE_FILE: stateFile }, async (client) => {
        const t1 = parseToolJson(
          await client.callTool({ name: "codex_run", arguments: { prompt: "turn 1", cwd: tmpDir } }),
        );
        const sid = t1.session_id as string;
        await client.callTool({ name: "codex_run", arguments: { session_id: sid, prompt: "[CRASH_NOW]" } });
        // The restarted child no longer knows the session.
        fs.writeFileSync(stateFile, "{}", "utf8");
        const lost = await client.callTool({
          name: "codex_run",
          arguments: { session_id: sid, prompt: "after crash" },
        });
        assert.equal(lost.isError, true);
        assert.equal(parseToolJson(lost).error_code, "invalid_request");
        assert.equal(parseToolJson(lost).session_id, null);
        // Evicted: the id has no cached cwd to mismatch against.
        const again = parseToolJson(
          await client.callTool({
            name: "codex_run",
            arguments: { session_id: sid, prompt: "again", cwd: os.tmpdir() },
          }),
        );
        assert.equal(again.error_code, "invalid_request");
        assert.equal(again.session_id, null);
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("keeps the session when the child crashes during session/load", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-loadcrash-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    try {
      await withMcpClient(
        { FAKE_ACP_STATE_FILE: stateFile, FAKE_ACP_LOAD_CRASH: "1" },
        async (client) => {
          const t1 = parseToolJson(
            await client.callTool({ name: "codex_run", arguments: { prompt: "turn 1", cwd: tmpDir } }),
          );
          const sid = t1.session_id as string;
          await client.callTool({ name: "codex_run", arguments: { session_id: sid, prompt: "[CRASH_NOW]" } });
          const res = await client.callTool({
            name: "codex_run",
            arguments: { session_id: sid, prompt: "follow-up" },
          });
          assert.equal(res.isError, true);
          const body = parseToolJson(res);
          assert.equal(body.error_code, "protocol_error");
          assert.equal(body.session_id, sid);
        },
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("handles cached partial config failure by clearing conn and recovering via session/load", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cuj2-cfg-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    try {
      await withMcpClient(
        {
          FAKE_ACP_STATE_FILE: stateFile,
          FAKE_ACP_REJECT_THOUGHT_FOR_LUNA: "1",
        },
        async (client) => {
          const t1 = parseToolJson(
            await client.callTool({
              name: "codex_run",
              arguments: { prompt: "start", model: "sol", thought_level: "high" },
            }),
          );
          const sid = t1.session_id as string;

          // Switch model to luna + thought_level low -> model succeeds, thought_level fails -32602
          const failRes = await client.callTool({
            name: "codex_run",
            arguments: {
              session_id: sid,
              prompt: "switch fail",
              model: "luna",
              thought_level: "low",
            },
          });
          assert.equal(failRes.isError, true);
          const failBody = parseToolJson(failRes);
          assert.equal(failBody.error_code, "invalid_request");
          assert.equal(failBody.session_id, sid);

          // Next follow-up without overrides reloads via session/load and uses committed sol/high
          const t3 = parseToolJson(
            await client.callTool({
              name: "codex_run",
              arguments: { session_id: sid, prompt: "recover" },
            }),
          );
          assert.equal(t3.model, "gpt-6.1-sol");
          assert.equal(t3.thought_level, "high");
        },
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("supports cold uncached session/load with custom cwd", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cuj2-cold-"));
    const stateFile = path.join(tmpDir, "sessions.json");
    fs.writeFileSync(
      stateFile,
      JSON.stringify({
        "cold-codex-1": { sessionId: "cold-codex-1", cwd: tmpDir, turns: 1 },
      }),
      "utf8",
    );
    try {
      await withMcpClient({ FAKE_ACP_STATE_FILE: stateFile }, async (client) => {
        const res = parseToolJson(
          await client.callTool({
            name: "codex_run",
            arguments: {
              session_id: "cold-codex-1",
              cwd: tmpDir,
              prompt: "resume cold",
            },
          }),
        );
        assert.equal(res.session_id, "cold-codex-1");
        assert.equal(res.model, "gpt-6-luna");
        assert.equal(res.thought_level, "medium");
        assert.ok((res.response as string).includes(`cwd=${tmpDir}`));
        // A cold load has no stored mode and no task_type: read-only, not the load default "agent".
        assert.equal(modeOf(res), "read-only");
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("CUJ 3 & CUJ 4: Parallel sessions, overlap guard, cancellation, and teardown", () => {
  it("runs independent sessions concurrently on one child PID and guards same-session overlap", async () => {
    await withMcpClient({}, async (client) => {
      const [r1, r2] = await Promise.all([
        client.callTool({ name: "codex_run", arguments: { prompt: "p1 [SLOW:100]" } }),
        client.callTool({ name: "codex_run", arguments: { prompt: "p2 [SLOW:100]" } }),
      ]);
      const b1 = parseToolJson(r1);
      const b2 = parseToolJson(r2);
      const pid1 = (b1.response as string).match(/pid=(\d+)/)?.[1];
      const pid2 = (b2.response as string).match(/pid=(\d+)/)?.[1];
      assert.ok(pid1);
      assert.equal(pid1, pid2);
      assert.notEqual(b1.session_id, b2.session_id);

      // Overlap guard on active session_id
      const sid = b1.session_id as string;
      const slowFollowUp = client.callTool({
        name: "codex_run",
        arguments: { session_id: sid, prompt: "slow [SLOW:200]" },
      });
      await new Promise((r) => setTimeout(r, 30));
      const busyRes = await client.callTool({
        name: "codex_run",
        arguments: { session_id: sid, prompt: "overlap" },
      });
      assert.equal(busyRes.isError, true);
      const busyErr = parseToolJson(busyRes);
      assert.equal(busyErr.error_code, "session_busy");
      assert.equal(busyErr.session_id, sid);

      const slowDone = await slowFollowUp;
      assert.equal(slowDone.isError, false);
    });
  });

  it("handles client abort -> session/cancel -> retired child with healthy sibling & JSONL logging", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cuj4-"));
    const logFile = path.join(tmpDir, "codex.jsonl");
    const secretPrompt = "SUPER_SECRET_PROMPT_TEXT_NEVER_LOGGED";
    try {
      await withMcpClient(
        {
          CODEX_SUBAGENT_CANCEL_GRACE_MS: "200",
          CODEX_SUBAGENT_LOG_FILE: logFile,
        },
        async (client) => {
          const siblingPromise = client.callTool({
            name: "codex_run",
            arguments: { prompt: "healthy sibling [SLOW:450]" },
          });

          const abortController = new AbortController();
          const hangPromise = client
            .callTool(
              {
                name: "codex_run",
                arguments: {
                  prompt: `${secretPrompt} [SLOW:2000] [HANG_CANCEL]`,
                },
              },
              undefined,
              { signal: abortController.signal },
            )
            .catch((err: unknown) => err);

          await new Promise((r) => setTimeout(r, 80));
          abortController.abort();

          const hangResult = await hangPromise;
          assert.ok(hangResult instanceof Error);

          // Healthy sibling on the retired child still completes!
          const siblingRes = await siblingPromise;
          assert.equal(siblingRes.isError, false);
          const siblingBody = parseToolJson(siblingRes);
          const oldPid = (siblingBody.response as string).match(/pid=(\d+)/)?.[1];

          // New call spawns a fresh child PID
          const freshRes = parseToolJson(
            await client.callTool({
              name: "codex_run",
              arguments: { prompt: "fresh child" },
            }),
          );
          const newPid = (freshRes.response as string).match(/pid=(\d+)/)?.[1];
          assert.notEqual(newPid, oldPid);
        },
      );

      const rawLog = fs.readFileSync(logFile, "utf8");
      assert.ok(!rawLog.includes(secretPrompt));
      const events = rawLog
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      for (const ev of events) {
        assert.deepEqual(Object.keys(ev).sort(), [
          "duration_ms",
          "error_code",
          "event",
          "pid",
          "session_id",
          "ts",
        ]);
      }
      assert.ok(
        events.some(
          (e) => e.event === "cancel" && e.error_code === "cancelled",
        ),
      );
      assert.ok(
        events.some(
          (e) => e.event === "turn_end" && e.error_code === "cancelled",
        ),
      );
      assert.ok(events.some((e) => e.event === "shutdown"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces timeout_ms with a partial reply and 4 MiB line/reply overflow caps", async () => {
    await withMcpClient({ CODEX_SUBAGENT_CANCEL_GRACE_MS: "150" }, async (client) => {
      const t1 = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "init" } }),
      );
      const sid = t1.session_id as string;

      const timedOut = await client.callTool({
        name: "codex_run",
        arguments: {
          session_id: sid,
          prompt: "timeout [SLOW:2000]",
          timeout_ms: 100,
        },
      });
      assert.equal(timedOut.isError, true);
      const toBody = parseToolJson(timedOut);
      assert.equal(toBody.error_code, "timeout");
      assert.equal(toBody.session_id, sid);

      const partial = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { session_id: sid, prompt: "p [PARTIAL] [SLOW:2000]", timeout_ms: 300 },
        }),
      );
      assert.equal(partial.error_code, "timeout");
      assert.equal(partial.partial_response, "partial text");
      assert.equal(toBody.partial_response, undefined);

      const lineOverflow = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "[OVERFLOW_LINE]" },
      });
      assert.equal(lineOverflow.isError, true);
      assert.equal(parseToolJson(lineOverflow).error_code, "protocol_error");

      const replyOverflow = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "[OVERFLOW_REPLY]" },
      });
      assert.equal(replyOverflow.isError, true);
      assert.equal(parseToolJson(replyOverflow).error_code, "protocol_error");
    });
  });

  it("logs no turn event when a call times out while waiting for the previous child to close", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-closing-"));
    const logFile = path.join(tmpDir, "codex.jsonl");
    try {
      await withMcpClient(
        { CODEX_SUBAGENT_CANCEL_GRACE_MS: "50", CODEX_SUBAGENT_LOG_FILE: logFile },
        async (client) => {
          const sid = parseToolJson(
            await client.callTool({ name: "codex_run", arguments: { prompt: "init" } }),
          ).session_id as string;
          // The timeout kills the child, but a detached grandchild holds stdout, so close lags.
          const t2 = await client.callTool({
            name: "codex_run",
            arguments: {
              session_id: sid,
              prompt: "x [HOLD_STDIO:1500] [SLOW:2000] [HANG_CANCEL]",
              timeout_ms: 100,
            },
          });
          assert.equal(parseToolJson(t2).error_code, "timeout");
          const mark = fs.readFileSync(logFile, "utf8").trim().split("\n").length;
          // This call times out inside the closing-wait, before any child exists for it.
          const t3 = await client.callTool({
            name: "codex_run",
            arguments: { session_id: sid, prompt: "p", timeout_ms: 100 },
          });
          assert.equal(parseToolJson(t3).error_code, "timeout");
          const later = fs
            .readFileSync(logFile, "utf8")
            .trim()
            .split("\n")
            .slice(mark)
            .map((l) => JSON.parse(l) as Record<string, unknown>)
            .filter((e) => e.event === "turn_start" || e.event === "turn_end");
          assert.deepEqual(later, []);
        },
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("cleans up child process on MCP stdin EOF", async () => {
    let childPid = 0;
    await withMcpClient({}, async (client) => {
      const res = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "hi" } }),
      );
      childPid = Number((res.response as string).match(/pid=(\d+)/)?.[1]);
      assert.ok(childPid > 0);
    });
    // Give OS a moment to reap exited child after client.close()
    await new Promise((r) => setTimeout(r, 100));
    let alive = true;
    try {
      process.kill(childPid, 0);
    } catch {
      alive = false;
    }
    assert.equal(alive, false);
  });
});

describe("CUJ 5: Agent requests and actionable error mapping", () => {
  it("answers a permission request with reject_once", async () => {
    await withMcpClient({}, async (client) => {
      const body = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "[PERM_EXEC]" } }),
      );
      assert.ok((body.response as string).includes('"optionId":"deny"'));
    });
  });

  it("names a refused permission request in warnings, on success and on a timeout, capped and redacted", async () => {
    await withMcpClient({}, async (client) => {
      const warned = async (args: { prompt: string; timeout_ms?: number }) =>
        JSON.stringify(parseToolJson(await client.callTool({ name: "codex_run", arguments: args })).warnings ?? []);
      assert.match(await warned({ prompt: "[PERM_MCP:x: write]" }), /Refused a permission request for: x: write/);
      assert.match(await warned({ prompt: "[PERM_MCP:x: write] [SLOW:2000]", timeout_ms: 500 }), /x: write/);
      // A command request: its title is the command and must not appear.
      assert.match(await warned({ prompt: "[PERM_EXEC]" }), /for: execute\./);
      const long = await warned({ prompt: `[PERM_MCP:sk-${"a".repeat(300)}]` });
      assert.ok(long.length < 250 && !long.includes("sk-aaaa"), long);
    });
  });

  it("answers an unexpected agent request with -32601", async () => {
    await withMcpClient({}, async (client) => {
      const body = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "[UNEXPECTED_REQ]" } }),
      );
      assert.ok((body.response as string).includes("unexpected_err=-32601"));
    });
  });

  it("does not take a concurrent session's stderr for its own failure", async () => {
    await withMcpClient({}, async (client) => {
      const call = (prompt: string) => client.callTool({ name: "codex_run", arguments: { prompt } });
      const b = call("[SLOW_FAIL:400]");
      await new Promise((r) => setTimeout(r, 100));
      const a = await call("[AUTH_STDERR_ERROR]");
      // B's own failure carries no stderr of its own; A's authentication line is not B's.
      assert.equal(parseToolJson(await b).error_code, "protocol_error");
      // Trade-off: with overlap, A also loses its stderr-only label.
      assert.equal(parseToolJson(a).error_code, "protocol_error");
    });
  });

  it("counts id-less tool_call_update events zero times", async () => {
    await withMcpClient({}, async (client) => {
      const body = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "[NOID_UPDATES]" } }),
      );
      assert.equal(body.tool_calls_count, 1);
    });
  });

  it("returns model_not_found with the live ids for an unknown id and for __list_models__", async () => {
    await withMcpClient({}, async (client) => {
      for (const model of ["astra", "gpt-99-unknown", "__list_models__"]) {
        const res = await client.callTool({ name: "codex_run", arguments: { prompt: "hi", model } });
        assert.equal(res.isError, true, model);
        const body = parseToolJson(res);
        assert.equal(body.error_code, "model_not_found", model);
        assert.match(body.message as string, /Live models: gpt-6\.1-sol, gpt-6\.1-terra, /, model);
        assert.equal(body.session_id, null);
        assert.match(body.hint as string, /live model/i);
      }
    });
  });

  it("maps reasoning_effort -32602 to invalid_request and model -32602 to model_not_found", async () => {
    await withMcpClient({ FAKE_ACP_REJECT_THOUGHT_FOR_LUNA: "1" }, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "hi", model: "luna", thought_level: "low" },
      });
      assert.equal(res.isError, true);
      assert.equal(parseToolJson(res).error_code, "invalid_request");
    });
    await withMcpClient({ FAKE_ACP_REJECT_MODEL: "gpt-6-luna" }, async (client) => {
      const res = await client.callTool({ name: "codex_run", arguments: { prompt: "hi", model: "luna" } });
      assert.equal(res.isError, true);
      assert.equal(parseToolJson(res).error_code, "model_not_found");
    });
  });

  it("reports the model from model_usage, else from the last model set", async () => {
    await withMcpClient({ FAKE_ACP_MODEL_USAGE: "gpt-6-sol" }, async (client) => {
      const body = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "hi", model: "luna" } }),
      );
      assert.equal(body.model, "gpt-6-sol");
    });
    await withMcpClient({ FAKE_ACP_MODEL_USAGE: "none" }, async (client) => {
      const body = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "hi", model: "luna" } }),
      );
      assert.equal(body.model, "gpt-6-luna");
    });
  });

  it("sets mode on every turn and returns protocol_error without a prompt when the mode does not hold", async () => {
    // Normal fake: turn 1 sets mode and model (2 config calls); a follow-up sets the mode again (3).
    await withMcpClient({}, async (client) => {
      const t1 = parseToolJson(await client.callTool({ name: "codex_run", arguments: { prompt: "a" } }));
      assert.equal(modeOf(t1), "workspace-write");
      const t2 = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { session_id: t1.session_id, prompt: "b", read_only: true } }),
      );
      assert.equal(modeOf(t2), "read-only");
      assert.ok((t1.response as string).includes("cfgcalls=2"));
      assert.ok((t2.response as string).includes("cfgcalls=3"));
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ignoremode-"));
    const methodLog = path.join(tmpDir, "methods.log");
    try {
      await withMcpClient({ FAKE_ACP_IGNORE_MODE: "1", FAKE_ACP_METHOD_LOG: methodLog }, async (client) => {
        const res = await client.callTool({ name: "codex_run", arguments: { prompt: "a" } });
        assert.equal(res.isError, true);
        const body = parseToolJson(res);
        assert.equal(body.error_code, "protocol_error");
        assert.equal(
          body.message,
          'codex-acp did not apply mode "workspace-write" (current: "agent").',
        );
        const methods = fs.readFileSync(methodLog, "utf8").split("\n");
        assert.ok(methods.includes("session/set_config_option"));
        assert.ok(!methods.includes("session/prompt"));

        // The same read-back guards read-only: a read-only request must not run in "agent".
        const ro = parseToolJson(
          await client.callTool({ name: "codex_run", arguments: { prompt: "b", read_only: true } }),
        );
        assert.equal(ro.error_code, "protocol_error");
        assert.equal(ro.message, 'codex-acp did not apply mode "read-only" (current: "agent").');
        assert.ok(!fs.readFileSync(methodLog, "utf8").split("\n").includes("session/prompt"));
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("names no current mode when the agent reports none", async () => {
    await withMcpClient({ FAKE_ACP_NO_MODE_OPTION: "1" }, async (client) => {
      const res = await client.callTool({ name: "codex_run", arguments: { prompt: "a" } });
      assert.equal(res.isError, true);
      const body = parseToolJson(res);
      assert.equal(body.error_code, "protocol_error");
      assert.equal(body.message, 'codex-acp did not apply mode "workspace-write" (current: "none").');
    });
  });

  it("accepts deny_exec and changes nothing", async () => {
    await withMcpClient({}, async (client) => {
      for (const [args, mode] of [
        [{ prompt: "a", deny_exec: true }, "workspace-write"],
        [{ prompt: "b", deny_exec: false, task_type: "search" }, "read-only"],
        [{ prompt: "c", deny_exec: false, read_only: true }, "read-only"],
      ] as const) {
        const res = await client.callTool({ name: "codex_run", arguments: args });
        assert.equal(res.isError, false, JSON.stringify(args));
        const body = parseToolJson(res);
        assert.equal(modeOf(body), mode, JSON.stringify(args));
        assert.equal(body.warnings, undefined);
      }
    });
  });

  it("maps -32603 workspace requirements to auth_required", async () => {
    await withMcpClient({ FAKE_ACP_WORKSPACE_REQ: "1" }, async (client) => {
      const res = await client.callTool({ name: "codex_run", arguments: { prompt: "hi" } });
      assert.equal(res.isError, true);
      assert.equal(parseToolJson(res).error_code, "auth_required");
    });
  });

  it("adds the web search hint to a search turn once", async () => {
    await withMcpClient({}, async (client) => {
      const body = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { prompt: "find the docs", task_type: "search" },
        }),
      );
      const response = body.response as string;
      assert.equal(response.split("Use your web search tool").length - 1, 1);
    });
  });

  it("never writes a planted key into an error, the log or the stderr tail", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-leak-"));
    const logFile = path.join(tmpDir, "codex.jsonl");
    const key = "plantedvalue1234567890";
    try {
      await withMcpClient(
        { CODEX_API_KEY: key, CODEX_SUBAGENT_LOG_FILE: logFile },
        async (client) => {
          const res = await client.callTool({ name: "codex_run", arguments: { prompt: "[LEAK_KEY]" } });
          assert.equal(res.isError, true);
          const text = JSON.stringify(parseToolJson(res));
          // Positive control: the failure reached the error text, redacted.
          assert.match(text, /Command failed: \[redacted\] \[redacted\]/);
          // Positive control for the stderr tail, which holds the same two values.
          assert.match(text, /\(stderr: .*\[redacted\]/);
          assert.ok(!text.includes(key));
          assert.ok(!text.includes("sk-PLANTEDKEY0000"));
        },
      );
      const log = fs.readFileSync(logFile, "utf8");
      assert.ok(log.includes("turn_end"));
      assert.ok(!log.includes(key));
      assert.ok(!log.includes("sk-PLANTEDKEY0000"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("maps the remaining reachable MCP error codes with exact hints and session_id", async () => {
    await withMcpClient({}, async (client) => {
      // model_not_found
      const mnf = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "hi", model: "hydrogen" },
      });
      assert.equal(mnf.isError, true);
      assert.equal(parseToolJson(mnf).error_code, "model_not_found");
      assert.match(parseToolJson(mnf).hint as string, /live model/i);
      assert.equal(parseToolJson(mnf).session_id, null);

      // invalid_request on cold unknown session (-32002)
      const notFound = await client.callTool({
        name: "codex_run",
        arguments: { session_id: "does-not-exist", prompt: "hi" },
      });
      assert.equal(notFound.isError, true);
      assert.equal(parseToolJson(notFound).error_code, "invalid_request");
      assert.match(parseToolJson(notFound).hint as string, /parameter/);
      assert.equal(parseToolJson(notFound).session_id, null);

      // Turn 1 cached session for subsequent prompt errors
      const t1 = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "init" } }),
      );
      const sid = t1.session_id as string;

      // quota_exhausted (usage null)
      const quotaErr = await client.callTool({
        name: "codex_run",
        arguments: { session_id: sid, prompt: "[QUOTA_ERROR]" },
      });
      assert.equal(quotaErr.isError, true);
      assert.equal(parseToolJson(quotaErr).error_code, "quota_exhausted");
      assert.match(parseToolJson(quotaErr).hint as string, /lower thought_level/);
      assert.equal(parseToolJson(quotaErr).session_id, sid);
      assert.equal(parseToolJson(quotaErr).usage, null);

      // -32602 on session/prompt -> protocol_error (not invalid_request)
      const promptInvalid = await client.callTool({
        name: "codex_run",
        arguments: { session_id: sid, prompt: "[PROMPT_INVALID_PARAMS]" },
      });
      assert.equal(promptInvalid.isError, true);
      assert.equal(parseToolJson(promptInvalid).error_code, "protocol_error");
      assert.equal(
        parseToolJson(promptInvalid).hint,
        "Check CODEX_SUBAGENT_LOG_FILE and codex-acp --version.",
      );

      // auth_required via stderr. Last call on this session: a later change may retire the child.
      const authErr = await client.callTool({
        name: "codex_run",
        arguments: { session_id: sid, prompt: "[AUTH_STDERR_ERROR]" },
      });
      assert.equal(authErr.isError, true);
      assert.equal(parseToolJson(authErr).error_code, "auth_required");
      assert.equal(parseToolJson(authErr).session_id, sid);

      // malformed JSON -> protocol_error, on a new session
      const malformed = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "[MALFORMED_JSON]" },
      });
      assert.equal(malformed.isError, true);
      assert.equal(parseToolJson(malformed).error_code, "protocol_error");
    });

    // codex_missing (ENOENT)
    await withMcpClient(
      { CODEX_SUBAGENT_ACP_CMD: JSON.stringify(["nonexistent-codex-acp-binary-xyz"]) },
      async (client) => {
        const missing = await client.callTool({
          name: "codex_run",
          arguments: { prompt: "hi" },
        });
        assert.equal(missing.isError, true);
        assert.equal(parseToolJson(missing).error_code, "codex_missing");
        assert.equal(
          parseToolJson(missing).hint,
          "Install codex-acp and ensure it is on PATH.",
        );
        assert.equal(parseToolJson(missing).session_id, null);
      },
    );

    // initialize JSON-RPC errors (do not hang waiting for child close)
    await withMcpClient({ FAKE_ACP_INIT_AUTH_ERROR: "1" }, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "hi" },
      });
      assert.equal(res.isError, true);
      assert.equal(parseToolJson(res).error_code, "auth_required");
    });

    await withMcpClient({ FAKE_ACP_INIT_INVALID: "1" }, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "hi" },
      });
      assert.equal(res.isError, true);
      assert.equal(parseToolJson(res).error_code, "protocol_error");
    });
  });
});

describe("authentication and child start", () => {
  const KEY = "plantedkey1234567890";
  const HINT =
    "Run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY alone is not used.";

  // Runs fn with a FAKE_ACP_METHOD_LOG; count(m) reads how often the fake received method m,
  // methods() lists every received method in order.
  async function withLog(
    extraEnv: Record<string, string>,
    fn: (
      client: Client,
      count: (method: string) => number,
      methods: () => string[],
    ) => Promise<void>,
  ): Promise<void> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-auth-"));
    const methodLog = path.join(tmpDir, "methods.log");
    const methods = (): string[] =>
      (fs.existsSync(methodLog) ? fs.readFileSync(methodLog, "utf8") : "")
        .split("\n")
        .filter(Boolean);
    const count = (method: string): number => methods().filter((l) => l === method).length;
    try {
      await withMcpClient({ FAKE_ACP_METHOD_LOG: methodLog, ...extraEnv }, (client) =>
        fn(client, count, methods),
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const run = async (client: Client, args: Record<string, unknown>) => {
    const res = await client.callTool({ name: "codex_run", arguments: args });
    return { res, body: parseToolJson(res) };
  };

  it("authenticates once with api-key after -32000 at session/new and repeats it once", async () => {
    await withLog({ FAKE_ACP_NO_LOGIN: "1", CODEX_API_KEY: KEY }, async (client, count) => {
      const first = await run(client, { prompt: "hi" });
      assert.equal(first.res.isError, false);
      assert.equal(count("authenticate"), 1);
      assert.equal(count("session/new"), 2);
      assert.equal(first.body.auth_method, "api-key");

      // Second call, same child: no second authenticate and no repeat.
      const second = await run(client, { prompt: "again" });
      assert.equal(second.res.isError, false);
      assert.equal(count("authenticate"), 1);
      assert.equal(count("session/new"), 3);
    });
  });

  it("shares one authenticate between overlapping calls", async () => {
    await withLog({ FAKE_ACP_NO_LOGIN: "1", CODEX_API_KEY: KEY }, async (client, count) => {
      const both = await Promise.all([run(client, { prompt: "a" }), run(client, { prompt: "b" })]);
      for (const r of both) assert.equal(r.res.isError, false);
      assert.equal(count("authenticate"), 1);
    });
  });

  it("does not repeat a setup call that started after the child's authenticate", async () => {
    await withLog(
      { FAKE_ACP_NO_LOGIN: "always", CODEX_API_KEY: KEY, FAKE_ACP_AUTH_DELAY_MS: "1500" },
      async (client, count) => {
        const first = run(client, { prompt: "a" });
        // The second call starts while the first call's authenticate is in flight.
        for (let i = 0; count("authenticate") === 0; i += 1) {
          assert.ok(i < 250, "authenticate never reached the fake");
          await new Promise((r) => setTimeout(r, 20));
        }
        const second = await run(client, { prompt: "b" });
        const both = [await first, second];
        // First: new, authenticate, repeat (2 new). Second: one new, no repeat.
        assert.equal(count("session/new"), 3);
        assert.equal(count("authenticate"), 1);
        for (const r of both) assert.equal(r.body.error_code, "auth_required");
      },
    );
  });

  it("returns auth_required when the repeated setup call fails again", async () => {
    await withLog({ FAKE_ACP_NO_LOGIN: "always", CODEX_API_KEY: KEY }, async (client, count) => {
      const { res, body } = await run(client, { prompt: "hi" });
      assert.equal(count("authenticate"), 1);
      assert.equal(count("session/new"), 2);
      assert.equal(res.isError, true);
      assert.equal(body.error_code, "auth_required");
      assert.ok(!("auth_method" in body));
    });
  });

  it("returns auth_required on -32000 at the prompt with no authenticate and no retry", async () => {
    await withLog({ FAKE_ACP_BAD_KEY: "1", CODEX_API_KEY: KEY }, async (client, count) => {
      const { res, body } = await run(client, { prompt: "hi" });
      assert.equal(count("authenticate"), 0);
      assert.equal(count("session/prompt"), 1);
      assert.equal(res.isError, true);
      assert.equal(body.error_code, "auth_required");
    });
  });

  it("does not authenticate on a -32000 whose text is not Authentication required", async () => {
    await withLog({ FAKE_ACP_SETUP_FAIL: "1", CODEX_API_KEY: KEY }, async (client, count) => {
      const { res, body } = await run(client, { prompt: "hi" });
      assert.equal(count("authenticate"), 0);
      assert.equal(count("session/new"), 1);
      assert.equal(res.isError, true);
      assert.equal(body.error_code, "protocol_error");
    });
  });

  // One codex_run in a fresh server; returns the log events of that call (read after shutdown).
  async function logEventsOf(
    extraEnv: Record<string, string>,
    args: Record<string, unknown>,
  ): Promise<{ events: Record<string, unknown>[]; errorCode: unknown }> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-turnlog-"));
    const logFile = path.join(tmpDir, "codex.jsonl");
    try {
      let errorCode: unknown;
      await withMcpClient({ CODEX_SUBAGENT_LOG_FILE: logFile, ...extraEnv }, async (client) => {
        errorCode = (await run(client, args)).body.error_code;
      });
      const events = fs
        .readFileSync(logFile, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      return { events, errorCode };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  const countOf = (events: Record<string, unknown>[], name: string) =>
    events.filter((e) => e.event === name);

  it("logs one turn_end with auth_required and no turn_start when setup fails on login", async () => {
    const { events, errorCode } = await logEventsOf({ FAKE_ACP_NO_LOGIN: "1" }, { prompt: "hi" });
    assert.equal(errorCode, "auth_required");
    assert.equal(countOf(events, "spawn").length, 1);
    assert.equal(countOf(events, "turn_start").length, 0);
    const ends = countOf(events, "turn_end");
    assert.equal(ends.length, 1);
    assert.equal(ends[0].error_code, "auth_required");
  });

  it("logs one turn_end with model_not_found and no turn_start when the model is unknown", async () => {
    const { events, errorCode } = await logEventsOf({}, { prompt: "hi", model: "hydrogen" });
    assert.equal(errorCode, "model_not_found");
    assert.equal(countOf(events, "turn_start").length, 0);
    const ends = countOf(events, "turn_end");
    assert.equal(ends.length, 1);
    assert.equal(ends[0].error_code, "model_not_found");
  });

  it("logs one turn_end with protocol_error and no turn_start when the mode does not hold", async () => {
    const { events, errorCode } = await logEventsOf({ FAKE_ACP_IGNORE_MODE: "1" }, { prompt: "hi" });
    assert.equal(errorCode, "protocol_error");
    assert.equal(countOf(events, "turn_start").length, 0);
    const ends = countOf(events, "turn_end");
    assert.equal(ends.length, 1);
    assert.equal(ends[0].error_code, "protocol_error");
  });

  it("logs no turn event when a call times out during initialize", async () => {
    const { events, errorCode } = await logEventsOf(
      { FAKE_ACP_INIT_DELAY_MS: "1000" },
      { prompt: "hi", timeout_ms: 100 },
    );
    assert.equal(errorCode, "timeout");
    assert.equal(countOf(events, "turn_start").length, 0);
    assert.equal(countOf(events, "turn_end").length, 0);
  });

  it("ignores OPENAI_API_KEY", async () => {
    await withLog({ FAKE_ACP_NO_LOGIN: "1", OPENAI_API_KEY: KEY }, async (client, count) => {
      const { res, body } = await run(client, { prompt: "hi" });
      assert.equal(count("authenticate"), 0);
      assert.equal(count("session/new"), 1);
      assert.equal(res.isError, true);
      assert.equal(body.error_code, "auth_required");
    });
  });

  it("uses a working login and sends no authenticate even when a key is set", async () => {
    await withLog({ CODEX_API_KEY: KEY }, async (client, count) => {
      const { res, body } = await run(client, { prompt: "hi" });
      assert.equal(count("authenticate"), 0);
      assert.equal(res.isError, false);
      assert.equal(body.auth_method, "chatgpt");
    });
  });

  it("returns auth_required with no login and no key, and retires the child", async () => {
    await withLog({ FAKE_ACP_NO_LOGIN: "always" }, async (client, count) => {
      const first = await run(client, { prompt: "hi" });
      const second = await run(client, { prompt: "hi" });
      assert.equal(count("authenticate"), 0);
      // A retired child makes the second call start a fresh one.
      assert.equal(count("initialize"), 2);
      for (const r of [first, second]) {
        assert.equal(r.res.isError, true);
        assert.equal(r.body.error_code, "auth_required");
        assert.equal(r.body.hint, HINT);
      }
    });
  });

  it("retires the child when initialize answers Authentication required", async () => {
    await withLog({ FAKE_ACP_INIT_AUTH_ERROR: "1" }, async (client, count) => {
      const first = await run(client, { prompt: "hi" });
      await run(client, { prompt: "hi" });
      assert.equal(count("initialize"), 2);
      assert.equal(first.body.error_code, "auth_required");
      assert.equal(first.body.hint, HINT);
    });
  });

  it("re-authenticates after session/load fails with -32000 when recovering on an API key", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-auth-load-"));
    try {
      await withLog(
        {
          FAKE_ACP_NO_LOGIN: "1",
          CODEX_API_KEY: KEY,
          FAKE_ACP_STATE_FILE: path.join(tmpDir, "sessions.json"),
        },
        async (client, count, methods) => {
          const t1 = await run(client, { prompt: "turn 1" });
          assert.equal(t1.res.isError, false);
          const sid = t1.body.session_id as string;
          const crash = await run(client, { session_id: sid, prompt: "[CRASH_NOW]" });
          assert.equal(crash.res.isError, true);

          const t3 = await run(client, { session_id: sid, prompt: "after crash" });
          assert.equal(count("session/load"), 2);
          assert.equal(count("authenticate"), 2);
          // After the second initialize: load fails, authenticate, load again, then the prompt.
          const all = methods().filter((m) => m !== "session/set_config_option");
          assert.deepEqual(all.slice(all.lastIndexOf("initialize")), [
            "initialize",
            "session/load",
            "authenticate",
            "session/load",
            "session/prompt",
          ]);
          assert.equal(t3.res.isError, false);
          assert.equal(t3.body.auth_method, "api-key");
        },
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects an ACP protocol version other than 1 and retires the child", async () => {
    await withLog({ FAKE_ACP_PROTOCOL_VERSION: "2" }, async (client, count) => {
      const first = await run(client, { prompt: "hi" });
      assert.equal(first.res.isError, true);
      assert.equal(first.body.error_code, "protocol_error");
      assert.equal(first.body.message, "codex-acp reported ACP protocol version 2; expected 1");
      assert.equal(first.body.session_id, null);
      assert.equal(count("session/new"), 0);

      await run(client, { prompt: "hi" });
      assert.equal(count("initialize"), 2);
    });
  });

  it("retires a child whose start failed for two callers", async () => {
    await withLog({ FAKE_ACP_PROTOCOL_VERSION: "2" }, async (client, count) => {
      const both = await Promise.all([run(client, { prompt: "a" }), run(client, { prompt: "b" })]);
      for (const r of both) assert.equal(r.body.error_code, "protocol_error");
      await run(client, { prompt: "c" });
      assert.equal(count("initialize"), 2);
    });
  });

  it("maps authStatus.kind to auth_method", async () => {
    // account -> chatgpt is asserted above with a working login; api_key -> api-key in the
    // first test. Here the login path of a warm follow-up keeps the value.
    await withMcpClient({}, async (client) => {
      const t1 = await run(client, { prompt: "hi" });
      assert.equal(t1.body.auth_method, "chatgpt");
      const t2 = await run(client, { session_id: t1.body.session_id as string, prompt: "more" });
      assert.equal(t2.body.auth_method, "chatgpt");
    });
  });
});

describe("output contracts: digest and json_schema", () => {
  const count = (s: string, needle: string) => s.split(needle).length - 1;
  const schema = {
    type: "object",
    properties: { c: { type: "string" } },
    required: ["c"],
  };

  it("appends the digest contract once per turn, only when digest is true", async () => {
    await withMcpClient({}, async (client) => {
      const t1 = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "look", digest: true } }),
      );
      assert.equal(count(t1.response as string, "OUTPUT CONTRACT (digest)"), 1);
      const t2 = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { prompt: "again", digest: true, session_id: t1.session_id as string },
        }),
      );
      assert.equal(count(t2.response as string, "OUTPUT CONTRACT (digest)"), 1);
      const plain = parseToolJson(
        await client.callTool({ name: "codex_run", arguments: { prompt: "look" } }),
      );
      assert.equal(count(plain.response as string, "OUTPUT CONTRACT"), 0);
    });
  });

  it("points codex at a named skill, with CODEX_SUBAGENT_REVIEW_SKILL as the review default", async () => {
    const run = async (env: Record<string, string>, args: Record<string, unknown>) =>
      withMcpClient(env, async (client) =>
        parseToolJson(await client.callTool({ name: "codex_run", arguments: args })),
      );
    const marker = "SKILL: ";
    const explicit = await run({}, { prompt: "x", skill: "caveman:caveman-review" });
    assert.equal(count(explicit.response as string, marker), 1);
    assert.ok((explicit.response as string).includes("`caveman:caveman-review`"));

    const env = { CODEX_SUBAGENT_REVIEW_SKILL: "env:skill" };
    const dflt = await run(env, { prompt: "x", task_type: "review" });
    assert.ok((dflt.response as string).includes("`env:skill`"));
    const win = await run(env, { prompt: "x", task_type: "review", skill: "a:b" });
    assert.ok((win.response as string).includes("`a:b`"));
    assert.ok(!(win.response as string).includes("env:skill"));
    const search = await run(env, { prompt: "x", task_type: "search" });
    assert.equal(count(search.response as string, marker), 0);
    const unset = await run({}, { prompt: "x", task_type: "review" });
    assert.equal(count(unset.response as string, marker), 0);
  });

  it("lets plugin config values (CODEX_SUBAGENT_CFG_*) override the environment", async () => {
    const run = (env: Record<string, string>, args: Record<string, unknown>) =>
      withMcpClient(env, async (client) =>
        parseToolJson(await client.callTool({ name: "codex_run", arguments: args })),
      );
    const skill = await run(
      { CODEX_SUBAGENT_REVIEW_SKILL: "env:skill", CODEX_SUBAGENT_CFG_REVIEW_SKILL: "cfg:skill" },
      { prompt: "x", task_type: "review" },
    );
    assert.ok((skill.response as string).includes("`cfg:skill`"));
    assert.ok(!(skill.response as string).includes("env:skill"));

    // env command is bogus; only the config command can start a child
    const viaCfg = await run(
      {
        CODEX_SUBAGENT_ACP_CMD: JSON.stringify(["/nonexistent/codex-acp"]),
        CODEX_SUBAGENT_CFG_ACP_CMD: JSON.stringify([process.execPath, fakeAcpPath]),
      },
      { prompt: "x" },
    );
    assert.equal(viaCfg.error_code, undefined);
    assert.ok(typeof viaCfg.session_id === "string");
  });

  it("returns structured_output for valid JSON, even fenced across chunks", async () => {
    await withMcpClient({}, async (client) => {
      const ok = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { prompt: "[JSON_OK]", json_schema: schema },
        }),
      );
      assert.deepEqual(ok.structured_output, { c: "red" });
    });
  });

  it("validates json_schema against the final message after narration", async () => {
    await withMcpClient({}, async (client) => {
      const res = parseToolJson(
        await client.callTool({
          name: "codex_run",
          arguments: { prompt: "[JSON_AFTER_NARRATION]", json_schema: schema },
        }),
      );
      assert.deepEqual(res.structured_output, { c: "red" });
      assert.equal(res.response, 'I will check the file.{"c":"red"}');
    });
  });

  it("returns usage null on timeout even when a usage_update carries a usage object", async () => {
    await withMcpClient({ CODEX_SUBAGENT_CANCEL_GRACE_MS: "150" }, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "[USAGE_IN_UPDATE] [SLOW:2000]", timeout_ms: 100 },
      });
      assert.equal(res.isError, true);
      const body = parseToolJson(res);
      assert.equal(body.error_code, "timeout");
      assert.equal(body.usage, null);
    });
  });

  it("returns schema_mismatch and keeps the session on bad or non-JSON replies", async () => {
    await withMcpClient({}, async (client) => {
      const bad = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "[JSON_BAD]", json_schema: schema },
      });
      assert.equal(bad.isError, true);
      const badJson = parseToolJson(bad);
      assert.equal(badJson.error_code, "schema_mismatch");
      assert.notEqual(badJson.session_id, null);
      assert.equal(badJson.hint, "Follow up with session_id asking for JSON only.");

      const echo = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "plain", json_schema: schema },
      });
      assert.equal(echo.isError, true);
      assert.equal(parseToolJson(echo).error_code, "schema_mismatch");
      assert.match(parseToolJson(echo).message as string, /reply is not JSON; reply starts: pid=/);
    });
  });

  it("redacts the API key and sk- tokens from the schema_mismatch message", async () => {
    const key = "dummy-key-for-redaction-test";
    await withMcpClient({ CODEX_API_KEY: key }, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "[JSON_LEAK]", json_schema: schema },
      });
      assert.equal(res.isError, true);
      const body = parseToolJson(res);
      assert.equal(body.error_code, "schema_mismatch");
      const text = JSON.stringify(body);
      assert.equal(text.includes(key), false);
      assert.equal(text.includes("sk-PLANTEDKEY0000"), false);
    });
  });

  it("keeps tool_errors and the turn_end log on a schema_mismatch turn", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-c39-"));
    const logFile = path.join(tmpDir, "codex.jsonl");
    try {
      await withMcpClient({ CODEX_SUBAGENT_LOG_FILE: logFile }, async (client) => {
        const res = await client.callTool({
          name: "codex_run",
          arguments: { prompt: "[TOOL_FAIL:1][JSON_BAD]", json_schema: schema },
        });
        assert.equal(res.isError, true);
        const body = parseToolJson(res);
        assert.equal(body.error_code, "schema_mismatch");
        assert.equal((body.tool_errors as unknown[]).length, 1);
      });
      const events = fs
        .readFileSync(logFile, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      const ends = events.filter((e) => e.event === "turn_end");
      assert.equal(events.filter((e) => e.event === "turn_start").length, ends.length);
      assert.deepEqual(
        ends.map((e) => e.error_code),
        ["schema_mismatch"],
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects an uncompilable json_schema before any codex-acp call", async () => {
    await withMcpClient({ CODEX_SUBAGENT_ACP_CMD: '["/nonexistent/codex-acp"]' }, async (client) => {
      const res = await client.callTool({
        name: "codex_run",
        arguments: { prompt: "x", json_schema: { $ref: "#/nope" } },
      });
      assert.equal(res.isError, true);
      assert.equal(parseToolJson(res).error_code, "invalid_request");
    });
  });
});
