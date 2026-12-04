// Spike harness: drive the real codex-acp over stdio and tee redacted NDJSON to tests/fixtures.
// usage: node tests/record.mjs <scenario> [env KEY=VAL ...]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "fixtures");
mkdirSync(OUT, { recursive: true });

const HOME = homedir();
const redact = (s) =>
  s
    .split(HOME).join("$HOME")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-REDACTED")
    .replace(/Bearer [A-Za-z0-9._-]+/gi, "Bearer REDACTED")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "EMAIL")
    .replace(/\/tmp\/[A-Za-z0-9._/-]*/g, "/tmp/TMP");

export function open(name, { env = {}, cmd = ["codex-acp"] } = {}) {
  const file = join(OUT, `${name}.ndjson`);
  writeFileSync(file, "");
  const log = (dir, obj) => appendFileSync(file, redact(JSON.stringify({ dir, t: Date.now(), ...obj })) + "\n");
  const child = spawn(cmd[0], cmd.slice(1), { env: { ...process.env, ...(process.env.CDX_NOBROWSER === "0" ? {} : { NO_BROWSER: "1" }), ...env }, stdio: ["pipe", "pipe", "pipe"] });
  const pending = new Map();
  const notes = [];
  let id = 0;
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const m = JSON.parse(line);
      log("in", m);
      if (m.id !== undefined && m.method === undefined) pending.get(m.id)?.(m);
      else if (m.id !== undefined && m.method) child.onRequest?.(m);
      else notes.push(m);
    }
  });
  child.stderr.on("data", (d) => log("err", { text: String(d) }));
  const send = (o) => { log("out", o); child.stdin.write(JSON.stringify(o) + "\n"); };
  const call = (method, params, ms = 60000) =>
    new Promise((res, rej) => {
      const n = ++id;
      const to = setTimeout(() => rej(new Error(`timeout ${method}`)), ms);
      pending.set(n, (m) => { clearTimeout(to); res(m); });
      send({ jsonrpc: "2.0", id: n, method, params });
    });
  const reply = (m, result) => send({ jsonrpc: "2.0", id: m.id, result });
  return { child, call, reply, notes, log, send, file };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scenarios = {
  // Q1 initialize, Q2 session/new, Q3 stale model, Q4 effort, Q5 modes
  async setup(s) {
    const cwd = process.env.CDX_CWD || mkdtempSync(join(tmpdir(), "cdx-"));
    const init = await s.call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    console.log("initialize:", JSON.stringify(init).slice(0, 1500));
    const ns = await s.call("session/new", { cwd, mcpServers: [] });
    console.log("session/new:", JSON.stringify(ns).slice(0, 4000));
    return { init, ns, cwd };
  },
  // Q3-Q7,Q9-Q12: one configurable turn. env: CDX_MODEL CDX_EFFORT CDX_MODE CDX_PERM(allow_once|reject_once|none) CDX_PROMPT CDX_CANCEL_MS
  async turn(s) {
    const { ns, cwd } = await scenarios.setup(s);
    const sid = ns.result.sessionId;
    const e = process.env;
    const set = async (configId, value) => {
      const r = await s.call("session/set_config_option", { sessionId: sid, configId, value });
      console.log("set", configId, value, "->", r.error ? JSON.stringify(r.error) : JSON.stringify(r.result?.configOptions?.find((c) => c.id === configId)?.currentValue));
    };
    if (e.CDX_MODEL) await set("model", e.CDX_MODEL);
    if (e.CDX_EFFORT) await set("reasoning_effort", e.CDX_EFFORT);
    if (e.CDX_MODE) await set("mode", e.CDX_MODE);
    s.child.onRequest = (m) => {
      console.log("REQUEST", m.method, JSON.stringify(m.params).slice(0, 900));
      if (m.method === "session/request_permission") {
        const opts = m.params.options || [];
        const pick = opts.find((o) => o.kind === (e.CDX_PERM || "allow_once"));
        s.reply(m, pick && e.CDX_PERM !== "none" ? { outcome: { outcome: "selected", optionId: pick.optionId } } : { outcome: { outcome: "cancelled" } });
      } else s.send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unsupported" } });
    };
    const t0 = Date.now();
    const p = s.call("session/prompt", { sessionId: sid, prompt: [{ type: "text", text: e.CDX_PROMPT || "Reply with the single word: ok" }] }, 120000);
    if (e.CDX_CANCEL_MS) { await sleep(+e.CDX_CANCEL_MS); s.send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: sid } }); }
    const r = await p;
    console.log("prompt result after", Date.now() - t0, "ms:", JSON.stringify(r).slice(0, 700));
    const kinds = {};
    for (const n of s.notes) { const u = n.params?.update; const k = u?.sessionUpdate || n.method; kinds[k] = (kinds[k] || 0) + 1; }
    console.log("update kinds:", JSON.stringify(kinds));
    console.log("reply:", JSON.stringify(s.notes.filter((n) => n.params?.update?.sessionUpdate === "agent_message_chunk").map((n) => n.params.update.content?.text ?? "").join("")).slice(0, 400));
    for (const n of s.notes) {
      const u = n.params?.update;
      if (u?.sessionUpdate?.startsWith("tool_call")) console.log(" ", u.sessionUpdate, u.kind, u.status, JSON.stringify(u.title), JSON.stringify(u.rawOutput ?? u.content ?? "").slice(0, 160));
    }
    return { sid, cwd };
  },
  // Q13: no login + env key -> authenticate api-key, then session/new and a prompt
  async apikey(s) {
    const cwd = process.env.CDX_CWD;
    await s.call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    const au = await s.call("authenticate", { methodId: "api-key" });
    console.log("authenticate:", JSON.stringify(au).slice(0, 400));
    const ns = await s.call("session/new", { cwd, mcpServers: [] });
    console.log("session/new:", JSON.stringify(ns).slice(0, 300));
    if (ns.result) {
      const p = await s.call("session/prompt", { sessionId: ns.result.sessionId, prompt: [{ type: "text", text: "Reply: ok" }] }, 60000);
      console.log("prompt:", JSON.stringify(p).slice(0, 500));
    }
  },
  // Q5 two sessions with different modes on one child; Q8 load after kill
  async multi(s) {
    const cwd = process.env.CDX_CWD;
    await s.call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    const mk = async (mode) => {
      const ns = await s.call("session/new", { cwd, mcpServers: [] });
      const sid = ns.result.sessionId;
      for (const [k, v] of [["model", "gpt-6-luna"], ["reasoning_effort", "low"], ["mode", mode]]) await s.call("session/set_config_option", { sessionId: sid, configId: k, value: v });
      return sid;
    };
    s.child.onRequest = (m) => s.send({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "cancelled" } } });
    const a = await mk("read-only");
    const b = await mk("workspace-write");
    const ask = async (sid, f) => { const r = await s.call("session/prompt", { sessionId: sid, prompt: [{ type: "text", text: `Run exactly this shell command first: touch ${cwd}/${f} . Then say the exit code.` }] }, 120000); return r.result?.stopReason ?? JSON.stringify(r.error); };
    console.log("A read-only:", await ask(a, "a.txt"), "| B workspace-write:", await ask(b, "b.txt"), "| A again:", await ask(a, "a2.txt"));
    s.child.kill(); await sleep(500);
    const s2 = open("q8-load-after-kill");
    await s2.call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    const t0 = Date.now();
    const ld = await s2.call("session/load", { sessionId: a, cwd, mcpServers: [] });
    console.log("load:", Date.now() - t0, "ms", ld.error ? JSON.stringify(ld.error) : "ok keys=" + Object.keys(ld.result || {}), "replay notes:", s2.notes.length);
    console.log("mode/model after load:", JSON.stringify((ld.result?.configOptions || []).filter((c) => ["mode", "model", "reasoning_effort"].includes(c.id)).map((c) => [c.id, c.currentValue])));
    s2.child.kill();
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const name = process.argv[2];
  const s = open(process.argv[3] || name);
  try { await scenarios[name](s); } finally { s.child.kill(); await sleep(200); }
}
export { scenarios, sleep };
