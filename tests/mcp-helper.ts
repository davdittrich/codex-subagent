import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const serverCjsPath = path.join(repoRoot, "dist", "server.cjs");
export const fakeAcpPath = path.join(repoRoot, "tests", "fake-acp.mjs");

// The developer's environment is copied, but the credentials are dropped unless the test
// passes them, so the no-credential tests do not depend on the machine.
export async function withMcpClient<T>(
  extraEnv: Record<string, string>,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ name: "e2e-test-client", version: "0.1.0" });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  delete env.CODEX_API_KEY;
  delete env.OPENAI_API_KEY;
  env.CODEX_SUBAGENT_ACP_CMD = JSON.stringify([process.execPath, fakeAcpPath]);
  Object.assign(env, extraEnv);

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverCjsPath],
    env,
    stderr: "pipe",
  });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

export function parseToolJson(
  res: Awaited<ReturnType<Client["callTool"]>>,
): Record<string, unknown> {
  const content = res.content as Array<{ type: string; text: string }>;
  assert.ok(Array.isArray(content) && content.length > 0);
  return JSON.parse(content[0]!.text) as Record<string, unknown>;
}
