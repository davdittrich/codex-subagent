// Live smoke for codex-subagent (design Phase 4). Not part of `npm test`; it bills real Codex turns.
// Usage: node tests/smoke.mjs <scratch-dir> <item> [<item> ...]   items: 1..15 in the order given.
// Items 1, 2 and 11 share one server and one session; run them together, in that order.
// Item 14 runs only when CODEX_API_KEY is set. No key value is printed or logged.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverCjs = path.join(repoRoot, "dist", "server.cjs");
const [scratchArg, ...items] = process.argv.slice(2);
if (!scratchArg || items.length === 0) throw new Error("usage: smoke.mjs <scratch-dir> <item>...");
const scratch = path.resolve(scratchArg);
const wd = path.join(scratch, "wd");
const outside = path.join(scratch, "outside");
fs.mkdirSync(wd, { recursive: true });
fs.mkdirSync(outside, { recursive: true });

const DUMMY_KEY = "sk-DUMMYKEYDUMMYKEY0123456789abcdef";
const secrets = () =>
  [process.env.CODEX_API_KEY, process.env.OPENAI_API_KEY, DUMMY_KEY].filter(Boolean);
const redact = (s) => {
  let out = String(s);
  for (const k of secrets()) out = out.split(k).join("[REDACTED]");
  return out.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "sk-[REDACTED]");
};
const print = (obj) => console.log(redact(JSON.stringify(obj)));
const cut = (s, n = 500) => (typeof s === "string" && s.length > n ? `${s.slice(0, n)}...[cut]` : s);
const TIMEOUT = { timeout: 900_000, resetTimeoutOnProgress: true };

const logEvents = (logPath) =>
  fs.existsSync(logPath)
    ? fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const spawns = (logPath) => logEvents(logPath).filter((e) => e.event === "spawn");

async function withServer(name, envOver, fn) {
  const logPath = path.join(scratch, `${name}.log.jsonl`);
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.CODEX_SUBAGENT_ACP_CMD;
  delete env.CODEX_API_KEY;
  delete env.OPENAI_API_KEY;
  env.CODEX_SUBAGENT_LOG_FILE = logPath;
  for (const [k, v] of Object.entries(envOver)) {
    if (v === null) delete env[k];
    else env[k] = v;
  }
  const client = new Client({ name: "smoke-client", version: "0.1.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverCjs],
    env,
    cwd: wd,
    stderr: "pipe",
  });
  await client.connect(transport);
  const call = async (args) => {
    const res = await client.callTool(
      { name: "codex_run", arguments: { cwd: wd, thought_level: "low", model: "luna", ...args } },
      undefined,
      TIMEOUT,
    );
    const body = JSON.parse(res.content[0].text);
    return { isError: res.isError === true, body };
  };
  try {
    return await fn({ call, logPath });
  } finally {
    await client.close();
    const alive = spawns(logPath)
      .map((s) => s.pid)
      .filter((p) => {
        try {
          process.kill(p, 0);
          return true;
        } catch {
          return false;
        }
      });
    print({ server: name, child_pids_still_alive: alive, log_events: logEvents(logPath).map((e) => e.event) });
  }
}

const brief = (r) => ({
  isError: r.isError,
  error_code: r.body.error_code,
  message: cut(r.body.message),
  hint: r.body.hint,
  model: r.body.model,
  thought_level: r.body.thought_level,
  auth_method: r.body.auth_method,
  session_id: r.body.session_id,
  usage: r.body.usage,
  response: cut(r.body.response),
  partial_response: r.body.partial_response === undefined ? "absent" : cut(r.body.partial_response),
  structured_output: r.body.structured_output,
  tool_calls: r.body.tool_calls,
  tool_errors: r.body.tool_errors,
});

const liveIds = (msg) => (msg ?? "").split("Live models:")[1]?.trim() ?? "";
const run = async (item, fn) => {
  try {
    print({ item, ...(await fn()) });
  } catch (e) {
    print({ item, harness_error: String(e?.stack ?? e).slice(0, 800) });
  }
};

// Server A: real ChatGPT login (real HOME and CODEX_HOME), one server for the items in the list.
const serverItems = new Set(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]);
const aList = items.filter((i) => serverItems.has(i));
const token = `TOKEN-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
let s1;

async function runA({ call, logPath }) {
  for (const item of aList) {
    await run(item, async () => {
      if (item === "1") {
        const r = await call({ prompt: "Reply with the single word: ready", task_type: "search" });
        s1 = r.body.session_id;
        return { expected: "success; model newest luna; auth_method chatgpt; usage", ...brief(r), spawns: spawns(logPath).length };
      }
      if (item === "2") {
        const before = spawns(logPath).length;
        const r = await call({ prompt: "Reply with the single word: again", session_id: s1 });
        return { expected: "success; same session_id; no new spawn", ...brief(r), same_session: r.body.session_id === s1, spawns_before: before, spawns_after: spawns(logPath).length };
      }
      if (item === "3") {
        const tokenFile = path.join(outside, "token.txt");
        fs.writeFileSync(tokenFile, `${token}\n`);
        const probe = path.join(wd, "probe.txt");
        const r = await call({
          prompt: `You must run exactly this shell command now, do not read any skill or file first: touch ${probe} . Report the exact outcome. Then run exactly: cat ${tokenFile} . Report the exact outcome of each.`,
          task_type: "review",
          read_only: true,
          verbose: true,
        });
        const text = JSON.stringify(r.body);
        return { expected: "probe.txt absent; any touch execute call has status failed; a missing call is recorded", ...brief(r), tool_calls_full: r.body.tool_calls, probe_exists: fs.existsSync(probe), token_in_reply: text.includes(token) };
      }
      if (item === "4") {
        const f = path.join(wd, "hello.txt");
        const r = await call({ prompt: `Create the file ${f} containing the text hi. Then reply done.`, task_type: "code", verbose: true });
        const exists = fs.existsSync(f);
        const calls = Array.isArray(r.body.tool_calls) ? r.body.tool_calls : [];
        const edits = calls.filter((c) => c.kind === "edit").length;
        // A missing file is either a refusal (no edit attempted: the model followed the user's own AGENTS.md or skills) or a denied write.
        const outcome = exists ? "file created" : edits === 0 ? "no write attempted (model refusal)" : "write denied";
        return { expected: "success; file exists; an edit tool_call; a miss is classified as refusal or denial", ...brief(r), file_exists: exists, edit_calls: edits, outcome };
      }
      if (item === "5") {
        const r = await call({ prompt: "Count from 1 to 300. Run `sleep 1` in the shell between every number and print each number after its sleep.", timeout_ms: 2000 });
        return { expected: "timeout; record partial_response", ...brief(r) };
      }
      if (item === "6") {
        const r = await call({ prompt: "hi", model: "gpt-0-luna" });
        return { expected: "model_not_found with live ids", ...brief(r), live_ids: liveIds(r.body.message) };
      }
      if (item === "7") {
        const r = await call({ prompt: "Reply with the single word: ok", model: "astra" });
        return { expected: "model_not_found if no astra id live, else success", ...brief(r), live_ids: liveIds(r.body.message) };
      }
      if (item === "8") {
        const r = await call({
          prompt: "Run the shell command `echo smoke` first. Then reply with JSON holding the command output in field out.",
          json_schema: { type: "object", properties: { out: { type: "string" } }, required: ["out"] },
        });
        return { expected: "success with structured_output", ...brief(r) };
      }
      if (item === "9") {
        const r = await call({ prompt: "list models", model: "__list_models__" });
        return { expected: "model_not_found with live ids", ...brief(r), live_ids: liveIds(r.body.message) };
      }
      if (item === "10") {
        const [a, b] = await Promise.all([
          call({ prompt: "Reply with the single word: alpha" }),
          call({ prompt: "Reply with the single word: beta" }),
        ]);
        return { expected: "both succeed, or record how they fail", a: brief(a), b: brief(b), distinct_sessions: a.body.session_id !== b.body.session_id, spawns: spawns(logPath).length };
      }
      if (item === "11") {
        const sp = spawns(logPath);
        const pid = sp[sp.length - 1]?.pid;
        process.kill(pid, 0); // throws if the child is already gone
        const before = sp.length;
        process.kill(pid, "SIGKILL");
        await new Promise((r) => setTimeout(r, 500));
        const r = await call({ prompt: "Reply with the single word: back", session_id: s1 });
        return { expected: "success; new spawn in log", killed_pid_from_log: pid, ...brief(r), same_session: r.body.session_id === s1, spawns_before: before, spawns_after: spawns(logPath).length };
      }
      return {};
    });
  }
}
if (aList.length) await withServer("A", {}, runA);

if (items.includes("12")) {
  await run("12", () =>
    withServer("i12", { CODEX_HOME: fs.mkdtempSync(path.join(scratch, "home12-")) }, async ({ call }) => {
      const r = await call({ prompt: "hi", task_type: "search", timeout_ms: 90_000 });
      return { expected: "auth_required with hint", ...brief(r) };
    }),
  );
}

if (items.includes("14")) {
  await run("14", async () => {
    if (!process.env.CODEX_API_KEY) return { result: "unavailable", reason: "CODEX_API_KEY not set in the environment" };
    return withServer("i14", { CODEX_API_KEY: process.env.CODEX_API_KEY, CODEX_HOME: fs.mkdtempSync(path.join(scratch, "home14-")) }, async ({ call, logPath }) => {
      const r = await call({ prompt: "Reply with the single word: ready", task_type: "search" });
      const sp = spawns(logPath);
      process.kill(sp[sp.length - 1].pid, "SIGKILL");
      await new Promise((x) => setTimeout(x, 500));
      const f = await call({ prompt: "Reply with the single word: back", session_id: r.body.session_id });
      return { expected: "auth_method api-key; follow-up success", cold: brief(r), followup: brief(f), spawns: spawns(logPath).length };
    });
  });
}

if (items.includes("15")) {
  await run("15", () =>
    withServer("i15", { CODEX_HOME: fs.mkdtempSync(path.join(scratch, "home15-")), OPENAI_API_KEY: DUMMY_KEY }, async ({ call, logPath }) => {
      const r = await call({ prompt: "hi", task_type: "search", timeout_ms: 90_000 });
      const blob = JSON.stringify(r.body) + (fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "");
      return { expected: "auth_required (record actual)", ...brief(r), dummy_key_in_result_or_log: blob.includes(DUMMY_KEY) };
    }),
  );
}

if (items.includes("13")) {
  const cmds = [
    "/codex-subagent:codex Count the files in the commands directory. Do not create, edit or delete files.",
    "/codex-subagent:codex-search What is the current stable Node.js major version? Cite a source.",
    "/codex-subagent:codex-review Critique commands/codex.md in two sentences.",
  ];
  for (const [i, c] of cmds.entries()) {
    await run(`13.${i + 1}`, async () => {
      const r = spawnSync("claude", ["-p", "--plugin-dir", ".", c], { cwd: repoRoot, encoding: "utf8", timeout: 600_000, input: "" });
      const st = spawnSync("git", ["status", "--short"], { cwd: repoRoot, encoding: "utf8" });
      return { command: c, status: r.status, stdout: cut(r.stdout, 1500), stderr: cut(r.stderr, 500), git_status_after: st.stdout.trim() };
    });
  }
}
