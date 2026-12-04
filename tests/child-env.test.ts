import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseToolJson, withMcpClient } from "./mcp-helper.js";

describe("ACP child environment", () => {
  it("strips CLAUDE_PLUGIN_ vars from the codex-acp child environment", async () => {
    await withMcpClient(
      {
        CLAUDE_PLUGIN_ROOT: "/plugin/root",
        CLAUDE_PLUGIN_DATA: "/plugin/data",
        CHILD_ENV_MARKER: "kept",
      },
      async (client) => {
        const res = await client.callTool({
          name: "codex_run",
          arguments: { prompt: "dump [ENV_DUMP]", task_type: "review" },
        });
        assert.equal(res.isError, false);
        const body = parseToolJson(res) as { response: string };
        const seen = JSON.parse(body.response.match(/env=(\{.*\})/)![1]!) as Record<
          string,
          string | null
        >;
        assert.equal(seen.root, null);
        assert.equal(seen.data, null);
        assert.equal(seen.marker, "kept");
        assert.equal(seen.path, process.env.PATH);
      },
    );
  });
});
