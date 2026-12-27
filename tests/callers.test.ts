import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { parseToolJson, withMcpClient } from "./mcp-helper.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function withTmp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "codex-callers-")));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const run = (client: Client, args: Record<string, unknown>) =>
  client.callTool({ name: "codex_run", arguments: args });

const toolNames = async (client: Client) => (await client.listTools()).tools.map((t) => t.name);

describe("self-call rule", () => {
  for (const [label, env, clientName] of [
    ["its own agent as client", {}, "codex-mcp-client"],
    ["a set depth variable", { CODEX_SUBAGENT_DEPTH: "1" }, "e2e-test-client"],
  ] as const) {
    it(`hides codex_run for ${label} and rejects a direct call`, async () => {
      await withTmp(async (dir) => {
        const methodLog = path.join(dir, "methods.log");
        await withMcpClient(
          { ...env, FAKE_ACP_METHOD_LOG: methodLog },
          async (client) => {
            assert.deepEqual(await toolNames(client), []);
            const res = await run(client, { prompt: "hi", cwd: dir });
            assert.equal(res.isError, true);
            assert.match(JSON.stringify(res.content), /codex_run disabled/);
            assert.equal(fs.existsSync(methodLog), false);
          },
          { clientName },
        );
      });
    });
  }

  it("offers codex_run to another agent", async () => {
    await withMcpClient(
      {},
      async (client) => assert.deepEqual(await toolNames(client), ["codex_run"]),
      { clientName: "antigravity-client" },
    );
  });

  it("marks the child with CODEX_SUBAGENT_DEPTH=1", async () => {
    await withMcpClient({}, async (client) => {
      const body = parseToolJson(await run(client, { prompt: "[ENV_DUMP]" }));
      assert.match(body.response as string, /"depth":"1"/);
    });
  });
});

describe("unexpanded plugin setting", () => {
  it("falls through to the plain variable", async () => {
    await withTmp(async (dir) => {
      const logFile = path.join(dir, "log.jsonl");
      await withMcpClient(
        {
          CODEX_SUBAGENT_CFG_LOG_FILE: "${user_config.log_file}",
          CODEX_SUBAGENT_LOG_FILE: logFile,
        },
        async (client) => {
          assert.equal((await run(client, { prompt: "hi" })).isError, false);
          assert.ok(fs.existsSync(logFile));
        },
        { cwd: dir },
      );
    });
  });
});

describe("cwd when the server runs in its plugin directory", () => {
  it("refuses a new session and a cold session_id without cwd, and accepts both with it", async () => {
    await withTmp(async (dir) => {
      const stateFile = path.join(dir, "sessions.json");
      fs.writeFileSync(
        stateFile,
        JSON.stringify({ "cold-1": { sessionId: "cold-1", cwd: dir, turns: 1 } }),
      );
      await withMcpClient(
        { FAKE_ACP_STATE_FILE: stateFile },
        async (client) => {
          for (const args of [{ prompt: "hi" }, { prompt: "hi", session_id: "cold-1" }]) {
            const res = await run(client, args);
            assert.equal(res.isError, true);
            const body = parseToolJson(res);
            assert.equal(body.error_code, "invalid_request");
            assert.match(body.message as string, /^No cwd was given.*Pass cwd/);

            const ok = await run(client, { ...args, cwd: dir });
            assert.equal(ok.isError, false);
            // A cached session keeps its cwd, so a follow-up needs none.
            const next = await run(client, { prompt: "again", session_id: parseToolJson(ok).session_id });
            assert.equal(next.isError, false);
          }
        },
        { cwd: repoRoot },
      );
    });
  });
});
