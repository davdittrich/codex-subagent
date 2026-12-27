import { spawn } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline";

const stateFile = process.env.FAKE_ACP_STATE_FILE || "";
const methodLog = process.env.FAKE_ACP_METHOD_LOG || "";

const MODELS = [
  "gpt-6.1-sol",
  "gpt-6.1-terra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
];
const MODES = ["read-only", "workspace-write", "agent", "agent-full-access"];
const EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"];
const LUNA_IDS = new Set(["gpt-6-luna", "gpt-5.6-luna"]);
const DEFAULTS = {
  model: "gpt-5.6-sol",
  reasoning_effort: "medium",
  mode: "agent",
  collaboration_mode: "default",
  "fast-mode": "off",
};

function loadPersistedSessions() {
  if (!stateFile) return {};
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch {
    return {};
  }
}

const sessions = new Map(Object.entries(loadPersistedSessions()));
let sessionSeq = sessions.size;
const activePrompts = new Map();
let authed = process.env.FAKE_ACP_NO_LOGIN !== "1" && process.env.FAKE_ACP_NO_LOGIN !== "always";
let apiKeyAuthed = false;

function persist() {
  if (!stateFile) return;
  try {
    fs.writeFileSync(stateFile, JSON.stringify(Object.fromEntries(sessions)), "utf8");
  } catch {
    // ignore
  }
}

function writeMsg(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

const supportedEfforts = (model) => (LUNA_IDS.has(model) ? EFFORTS.slice(0, 5) : EFFORTS);

function buildConfigOptions(s) {
  return [
    // FAKE_ACP_NO_MODE_OPTION=1: the agent reports no "mode" option, so the read-back has no value.
    ...(process.env.FAKE_ACP_NO_MODE_OPTION === "1"
      ? []
      : [{ id: "mode", currentValue: s.mode, options: MODES.map((value) => ({ value })) }]),
    {
      id: "collaboration_mode",
      currentValue: s.collaboration_mode,
      options: ["default", "plan"].map((value) => ({ value })),
    },
    { id: "model", currentValue: s.model, options: MODELS.map((value) => ({ value })) },
    {
      id: "reasoning_effort",
      currentValue: s.reasoning_effort,
      options: supportedEfforts(s.model).map((value) => ({ value })),
    },
    { id: "fast-mode", currentValue: s["fast-mode"], options: ["off", "on"].map((value) => ({ value })) },
  ];
}

let nextInboundReqId = 1;
const pendingInbound = new Map();

function sendInboundRequest(method, params) {
  const id = `srv-${nextInboundReqId++}`;
  return new Promise((resolve, reject) => {
    pendingInbound.set(id, { resolve, reject });
    writeMsg({ jsonrpc: "2.0", id, method, params });
  });
}

const err = (id, code, message, data) =>
  writeMsg({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });

// Setup calls fail until a login exists: a saved login, or authenticate with api-key.
const loggedIn = () =>
  process.env.FAKE_ACP_NO_LOGIN === "always"
    ? false
    : authed || (apiKeyAuthed && process.env.FAKE_ACP_NO_LOGIN === "1");

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  // Response to our inbound request
  if (msg.id !== undefined && !msg.method) {
    const p = pendingInbound.get(msg.id);
    if (p) {
      pendingInbound.delete(msg.id);
      if (msg.error) p.reject(msg.error);
      else p.resolve(msg.result);
    }
    return;
  }

  if (methodLog && typeof msg.method === "string") {
    try {
      fs.appendFileSync(methodLog, `${msg.method}\n`, "utf8");
    } catch {
      // ignore
    }
  }

  // Notification
  if (msg.id === undefined && msg.method === "session/cancel") {
    const sid = msg.params?.sessionId;
    const active = activePrompts.get(sid);
    if (active && !active.hangCancel) {
      active.cancelled = true;
      if (active.timer) clearTimeout(active.timer);
      activePrompts.delete(sid);
      writeMsg({
        jsonrpc: "2.0",
        id: active.rpcId,
        result: { stopReason: "cancelled", usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } },
      });
    }
    return;
  }

  const { id, method, params } = msg;

  if (method === "initialize") {
    if (process.env.FAKE_ACP_INIT_AUTH_ERROR === "1") {
      err(id, -32000, "Authentication required");
      return;
    }
    if (process.env.FAKE_ACP_INIT_INVALID === "1") {
      err(id, -32602, "invalid initialize params");
      return;
    }
    // FAKE_ACP_INIT_DELAY_MS=n: the initialize result arrives n ms after the request.
    const initResult = () =>
      writeMsg({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: Number(process.env.FAKE_ACP_PROTOCOL_VERSION || 1),
          agentCapabilities: { loadSession: true },
          authMethods: [
            { id: "api-key", name: "API Key" },
            { id: "chat-gpt", name: "ChatGPT" },
          ],
        },
      });
    const initDelay = Number(process.env.FAKE_ACP_INIT_DELAY_MS || 0);
    if (initDelay > 0) setTimeout(initResult, initDelay);
    else initResult();
    return;
  }

  if (method === "authenticate") {
    // FAKE_ACP_AUTH_DELAY_MS=n: the result and the key state arrive n ms after the request.
    const delay = Number(process.env.FAKE_ACP_AUTH_DELAY_MS || 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    writeMsg({
      jsonrpc: "2.0",
      method: "_auth/status_update",
      params: { authStatus: { kind: "api_key", label: "OpenAI API key" } },
    });
    if (params?.methodId === "api-key") apiKeyAuthed = true;
    writeMsg({ jsonrpc: "2.0", id, result: {} });
    return;
  }

  // A login sends its status before the setup result (setup.ndjson:4). After authenticate the
  // status already went out and no second one follows (q13-bogus-api-key.ndjson:3-6).
  const sendAuthStatus = () => {
    if (apiKeyAuthed) return;
    writeMsg({
      jsonrpc: "2.0",
      method: "_auth/status_update",
      params: { authStatus: { kind: "account", label: "ChatGPT" } },
    });
  };

  if (method === "session/new") {
    // FAKE_ACP_SETUP_FAIL=1: a -32000 whose text is not "Authentication required".
    if (process.env.FAKE_ACP_SETUP_FAIL === "1") {
      err(id, -32000, "Command failed");
      return;
    }
    if (!loggedIn()) {
      err(id, -32000, "Authentication required");
      return;
    }
    if (process.env.FAKE_ACP_WORKSPACE_REQ === "1") {
      err(id, -32603, "Internal error", { details: "failed to load workspace requirements" });
      return;
    }
    sessionSeq += 1;
    const sessionId = `sess-${process.pid}-${sessionSeq}`;
    const session = { sessionId, cwd: params?.cwd ?? process.cwd(), ...DEFAULTS, turns: 0, cfgCalls: 0 };
    sessions.set(sessionId, session);
    persist();
    sendAuthStatus();
    writeMsg({ jsonrpc: "2.0", id, result: { sessionId, configOptions: buildConfigOptions(session) } });
    return;
  }

  if (method === "session/load") {
    const sid = params?.sessionId;
    const session = sessions.get(sid);
    if (!session) {
      err(id, -32002, `Session ${sid} not found`);
      return;
    }
    if (process.env.FAKE_ACP_LOAD_CRASH === "1") {
      process.stderr.write("Session not found\n");
      process.exit(1);
    }
    if (!loggedIn()) {
      err(id, -32000, "Authentication required");
      return;
    }
    sendAuthStatus();
    // Replayed history must be dropped by the runner; the result then resets the config.
    writeMsg({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: sid,
        update: {
          sessionUpdate: "agent_message_chunk",
          messageId: "replay-1",
          content: { type: "text", text: "REPLAYED_HISTORY_MUST_BE_DROPPED" },
        },
      },
    });
    Object.assign(session, DEFAULTS, { cwd: params?.cwd ?? session.cwd, turns: session.turns ?? 0, cfgCalls: 0 });
    persist();
    writeMsg({ jsonrpc: "2.0", id, result: { configOptions: buildConfigOptions(session) } });
    return;
  }

  if (method === "session/set_config_option") {
    const session = sessions.get(params?.sessionId);
    if (!session) {
      err(id, -32002, "Session not found");
      return;
    }
    session.cfgCalls = (session.cfgCalls ?? 0) + 1;
    const { configId, value } = params ?? {};
    const invalid = () => err(id, -32602, "Invalid params");
    if (configId === "mode") {
      if (!MODES.includes(value)) return invalid();
      if (process.env.FAKE_ACP_IGNORE_MODE !== "1") session.mode = value;
    } else if (configId === "model") {
      if (!MODELS.includes(value) || process.env.FAKE_ACP_REJECT_MODEL === value) return invalid();
      session.model = value;
      if (!supportedEfforts(value).includes(session.reasoning_effort)) {
        session.reasoning_effort = DEFAULTS.reasoning_effort;
      }
    } else if (configId === "reasoning_effort") {
      if (
        !supportedEfforts(session.model).includes(value) ||
        (process.env.FAKE_ACP_REJECT_THOUGHT_FOR_LUNA === "1" && LUNA_IDS.has(session.model))
      ) {
        return invalid();
      }
      session.reasoning_effort = value;
    } else if (configId in DEFAULTS) {
      session[configId] = value;
    } else {
      return invalid();
    }
    persist();
    writeMsg({ jsonrpc: "2.0", id, result: { configOptions: buildConfigOptions(session) } });
    return;
  }

  if (method !== "session/prompt") return;

  const sid = params?.sessionId;
  const session = sessions.get(sid);
  if (!session) {
    err(id, -32002, "Session not found");
    return;
  }
  session.turns += 1;
  persist();

  const promptText = params?.prompt?.[0]?.text ?? "";
  const has = (marker) => promptText.includes(marker);
  const sendUpdate = (update) =>
    writeMsg({ jsonrpc: "2.0", method: "session/update", params: { sessionId: sid, update } });
  const messageId = `msg-${process.pid}-${session.turns}`;
  const chunk = (text, mid = messageId) =>
    sendUpdate({ sessionUpdate: "agent_message_chunk", messageId: mid, content: { type: "text", text } });
  const usage = { inputTokens: 100, outputTokens: 20, totalTokens: 120 };
  const finish = () => {
    const modelUsage = process.env.FAKE_ACP_MODEL_USAGE;
    const quota =
      modelUsage === "none"
        ? undefined
        : { model_usage: [{ model: modelUsage || session.model, token_count: { totalTokens: 120 } }] };
    writeMsg({
      jsonrpc: "2.0",
      id,
      result: { stopReason: "end_turn", usage, ...(quota ? { _meta: { quota } } : {}) },
    });
  };

  if (process.env.FAKE_ACP_BAD_KEY === "1") {
    err(id, -32000, "Authentication required");
    return;
  }
  if (has("[CRASH_NOW]")) process.exit(1);
  if (has("[MALFORMED_JSON]")) {
    process.stdout.write("{not valid json\n");
    return;
  }
  if (has("[OVERFLOW_LINE]")) {
    process.stdout.write(`${JSON.stringify({ big: "a".repeat(4 * 1024 * 1024 + 64) })}\n`);
    return;
  }
  if (has("[OVERFLOW_REPLY]")) {
    for (let i = 0; i < 5; i += 1) chunk("x".repeat(1024 * 1024));
    return;
  }
  if (has("[AUTH_STDERR_ERROR]")) {
    process.stderr.write("RequestError: Authentication required\n");
    err(id, -32000, "Command failed");
    return;
  }
  if (has("[LEAK_KEY]")) {
    const leaked = `${process.env.CODEX_API_KEY ?? ""} sk-PLANTEDKEY0000`;
    process.stderr.write(`${leaked}\n`);
    err(id, -32000, `Command failed: ${leaked}`);
    return;
  }
  // [HOLD_STDIO:n]: a detached grandchild keeps stdout open n ms, so "close" lags the kill.
  const hold = promptText.match(/\[HOLD_STDIO:(\d+)\]/);
  if (hold) {
    spawn(process.execPath, ["-e", `setTimeout(()=>{},${Number(hold[1])})`], {
      detached: true,
      stdio: ["ignore", "inherit", "ignore"],
    }).unref();
  }
  const slowFail = promptText.match(/\[SLOW_FAIL:(\d+)\]/);
  if (slowFail) {
    await new Promise((r) => setTimeout(r, Number(slowFail[1])));
    err(id, -32000, "Command failed");
    return;
  }
  if (has("[QUOTA_ERROR]")) {
    err(id, -32000, "RESOURCE_EXHAUSTED: HTTP 429");
    return;
  }
  if (has("[PROMPT_INVALID_PARAMS]")) {
    err(id, -32602, "bad prompt shape");
    return;
  }
  if (has("[UNEXPECTED_REQ]")) {
    try {
      await sendInboundRequest("custom/unknown_method", {});
    } catch (e) {
      chunk(`unexpected_err=${e.code}`);
    }
  }

  if (has("[NOID_UPDATES]")) {
    sendUpdate({ sessionUpdate: "tool_call", toolCallId: "tc-n1", kind: "read", status: "in_progress" });
    for (let i = 0; i < 3; i += 1) sendUpdate({ sessionUpdate: "tool_call_update", status: "completed" });
  }
  if (has("[NAMED_FAIL_PASTCAP]")) {
    for (let i = 0; i < 1000; i += 1) {
      sendUpdate({ sessionUpdate: "tool_call", toolCallId: `tc-cap-${i}`, kind: "read", status: "completed" });
    }
    sendUpdate({ sessionUpdate: "tool_call", toolCallId: "tc-x", name: "exec_command", status: "in_progress" });
    sendUpdate({ sessionUpdate: "tool_call_update", toolCallId: "tc-x", status: "failed" });
  }

  if (has("[PERM_EXEC]")) {
    sendUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "tc-exec-1",
      kind: "execute",
      title: "Run shell",
      status: "pending",
    });
    const permRes = await sendInboundRequest("session/request_permission", {
      sessionId: sid,
      toolCall: { toolCallId: "tc-exec-1", kind: "execute", title: "Run shell" },
      options: [
        { optionId: "allow", kind: "allow_once" },
        { optionId: "deny", kind: "reject_once" },
      ],
    });
    chunk(`perm=${JSON.stringify(permRes.outcome)}`);
  }

  // [PERM_MCP:<server: tool>]: an MCP approval in codex-acp 2.16.0 shape: a tracked call, then a request without a name.
  const mcp = promptText.match(/\[PERM_MCP:([^\]]+)\]/);
  if (mcp) {
    sendUpdate({ sessionUpdate: "tool_call", toolCallId: "tc-mcp", kind: "execute", title: mcp[1], status: "pending" });
    const permRes = await sendInboundRequest("session/request_permission", {
      sessionId: sid,
      toolCall: { toolCallId: "tc-mcp", kind: "execute", status: "pending" },
      _meta: { is_mcp_tool_approval: true },
      options: [{ optionId: "cancel", kind: "reject_once" }],
    });
    chunk(`perm=${JSON.stringify(permRes.outcome)} `);
  }

  if (has("[TOOL_CALL]")) {
    sendUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "tc-1",
      kind: "read",
      title: "Read src/acp.ts",
      status: "in_progress",
    });
    sendUpdate({ sessionUpdate: "tool_call_update", toolCallId: "tc-1", status: "completed" });
  }

  // [TOOL_FAIL:<n>] emits n failed exec_command calls in the shape codex-acp uses.
  const failMatch = promptText.match(/\[TOOL_FAIL:(\d+)\]/);
  if (failMatch) {
    for (let i = 0; i < Number(failMatch[1]); i += 1) {
      const toolCallId = `tc-fail-${i}`;
      sendUpdate({
        sessionUpdate: "tool_call",
        toolCallId,
        name: "exec_command",
        kind: "execute",
        title: `echo ${i}`,
        status: "in_progress",
      });
      sendUpdate({ sessionUpdate: "tool_call_update", toolCallId, status: "failed", rawOutput: { exit_code: 1 } });
    }
  }

  if (has("[JSON_AFTER_NARRATION]")) {
    chunk("I will check the file.", "msg-narration");
    sendUpdate({ sessionUpdate: "tool_call", toolCallId: "tc-jn", kind: "read", status: "completed" });
    chunk('{"c":"red"}', "msg-json");
    finish();
    return;
  }

  const jsonChunks = has("[JSON_OK]")
    ? ['```json\n{"c":', '"red"}\n```']
    : has("[JSON_BAD]")
      ? ['{"c": 1}']
      : has("[JSON_LEAK]")
        ? [`not json ${process.env.CODEX_API_KEY ?? ""} sk-PLANTEDKEY0000`]
        : null;
  if (jsonChunks) {
    for (const text of jsonChunks) chunk(text);
    finish();
    return;
  }

  if (has("[ENV_DUMP]")) {
    const seen = {
      root: process.env.CLAUDE_PLUGIN_ROOT ?? null,
      data: process.env.CLAUDE_PLUGIN_DATA ?? null,
      marker: process.env.CHILD_ENV_MARKER ?? null,
      path: process.env.PATH ?? null,
      depth: process.env.CODEX_SUBAGENT_DEPTH ?? null,
    };
    chunk(`env=${JSON.stringify(seen)}\n`);
  }

  const slowMatch = promptText.match(/\[SLOW:(\d+)\]/);
  const delayMs = slowMatch ? Number(slowMatch[1]) : 0;
  if (delayMs > 0) {
    if (has("[PARTIAL]")) chunk("partial text");
    sendUpdate({
      sessionUpdate: "usage_update",
      used: 14,
      size: 258400,
      ...(has("[USAGE_IN_UPDATE]") ? { usage: { inputTokens: 1 } } : {}),
    });
    const entry = { rpcId: id, hangCancel: has("[HANG_CANCEL]"), cancelled: false, timer: null };
    entry.timer = setTimeout(() => {
      activePrompts.delete(sid);
      if (entry.cancelled) return;
      chunk(`pid=${process.pid} turn=${session.turns} cwd=${session.cwd}`);
      finish();
    }, delayMs);
    activePrompts.set(sid, entry);
    return;
  }

  chunk(
    `pid=${process.pid} turn=${session.turns} cwd=${session.cwd} cfgcalls=${session.cfgCalls ?? 0} mode=${session.mode} prompt=${promptText}`,
  );
  finish();
});
