import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  validateRequest,
  parseAcpCmd,
  parseCancelGraceMs,
  resolveModel,
  resolveThoughtLevel,
  buildTurn1Prompt,
  classifyError,
  redactSecrets,
  hasApiKey,
  ERROR_HINTS,
  appendOutputContract,
  appendSkillContract,
  readSetting,
  resolveSkills,
  parseSkills,
  parseJsonReply,
  checkJsonReply,
  sessionMode,
} from "../src/routing.js";
import * as routing from "../src/routing.js";

// Model ids of the login list in tests/fixtures/setup.ndjson:5 and of the API-key list in
// tests/fixtures/q13-bogus-api-key.ndjson:7.
const LOGIN_LIVE = [
  "gpt-6.1-sol",
  "gpt-6.1-terra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
];
const API_KEY_LIVE = [
  "gpt-6.1-sol",
  "gpt-6-astra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
  "gpt-5.5",
];

const readJson = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const inRepo = (rel: string) => fileURLToPath(new URL(`../${rel}`, import.meta.url));

describe("release version", () => {
  it("keeps every manifest in step with package.json", () => {
    const { version } = readJson("../package.json");
    const lock = readJson("../package-lock.json");
    assert.equal(lock.version, version);
    assert.equal(lock.packages[""].version, version);
    assert.equal(readJson("../.claude-plugin/plugin.json").version, version);
    assert.equal(readJson("../.antigravity-plugin/plugin.json").version, version);
  });
});

describe("manifest server paths", () => {
  it("points mcp_config.json at the built server", () => {
    const server = readJson("../mcp_config.json").mcpServers["codex-subagent"];
    const args = server.args as string[];
    assert.equal(args[0], "${PLUGIN_ROOT}/dist/server.cjs");
    assert.ok(existsSync(args[0]!.replace("${PLUGIN_ROOT}/", inRepo(""))));
  });

  it("registers the built server from the pi extension", async () => {
    const { pi } = readJson("../package.json");
    const extension = await import(new URL(`../${pi.extensions[0]}`, import.meta.url).href);
    const registered: [string, { args: string[] }][] = [];
    extension.default({
      registerMcpServer: (name: string, config: { args: string[] }) => registered.push([name, config]),
    });
    assert.equal(registered[0]![0], "codex-subagent");
    assert.equal(registered[0]![1].args[0], inRepo("dist/server.cjs"));
  });
});

describe("readSetting", () => {
  it("lets a non-empty plugin config value override the environment variable", () => {
    const env = { CODEX_SUBAGENT_CFG_LOG_FILE: " /c.log ", CODEX_SUBAGENT_LOG_FILE: "/e.log" };
    assert.equal(readSetting("LOG_FILE", env), "/c.log");
    assert.equal(readSetting("LOG_FILE", { CODEX_SUBAGENT_LOG_FILE: "/e.log" }), "/e.log");
    assert.equal(
      readSetting("LOG_FILE", { CODEX_SUBAGENT_CFG_LOG_FILE: "  ", CODEX_SUBAGENT_LOG_FILE: "/e.log" }),
      "/e.log",
    );
    assert.equal(readSetting("LOG_FILE", {}), undefined);
  });
});

describe("skill pointer", () => {
  it("resolves an explicit skill first, then the env default for review only", () => {
    assert.deepEqual(resolveSkills(["a:b"], "x:y", "review"), ["a:b"]);
    assert.deepEqual(resolveSkills(undefined, "x:y z", "review"), ["x:y", "z"]);
    assert.deepEqual(resolveSkills(undefined, "x:y", "search"), []);
    assert.deepEqual(resolveSkills(undefined, undefined, "review"), []);
    assert.deepEqual(resolveSkills(undefined, "  ", "review"), []);
    assert.deepEqual(resolveSkills(undefined, "a b@c", "review"), ["a", "b@c"]);
  });

  it("reads one or more names in order, as a user of any host types them", () => {
    assert.deepEqual(parseSkills("a:b-c_d.e"), ["a:b-c_d.e"]);
    assert.deepEqual(parseSkills(" /kaizen, $good-code\nx:y kaizen "), ["kaizen", "good-code", "x:y"]);
  });

  it("appends one read-the-skills instruction that names the skills in order", () => {
    const out = appendSkillContract("p", ["x:first", "second"]);
    assert.ok(out.startsWith("p\n\n---\nSKILL: "));
    assert.ok(out.includes("`x:first`, `second`"));
    assert.ok(out.includes("SKILL_NOT_FOUND"));
    assert.equal(appendSkillContract("p", []), "p");
  });

  it("rejects a skill name with unsafe characters", () => {
    for (const skill of ["a b`c", "a`b", "", " , ", "/", "x".repeat(101), 5]) {
      const r = validateRequest({ prompt: "p", skill });
      assert.equal(r.ok, false, String(skill));
    }
    const r = validateRequest({ prompt: "p", skill: "a b" });
    assert.deepEqual(r.ok && r.value.skills, ["a", "b"]);
  });
});

describe("appendOutputContract", () => {
  it("leaves the prompt unchanged with neither option", () => {
    assert.equal(appendOutputContract("p", false), "p");
  });

  it("appends the digest contract once, last", () => {
    const out = appendOutputContract("p", true);
    assert.ok(out.startsWith("p\n\n---\nOUTPUT CONTRACT (digest)"));
    assert.equal(out.split("OUTPUT CONTRACT (digest)").length - 1, 1);
    assert.ok(!out.includes("OUTPUT CONTRACT (json)"));
  });

  it("appends the json contract after the digest contract", () => {
    const schema = { type: "object" };
    const json = appendOutputContract("p", false, schema);
    assert.ok(json.startsWith("p\n\n---\nOUTPUT CONTRACT (json)"));
    assert.ok(json.endsWith("\n" + JSON.stringify(schema)));
    assert.ok(!json.includes("OUTPUT CONTRACT (digest)"));
    const both = appendOutputContract("p", true, schema);
    assert.ok(both.indexOf("OUTPUT CONTRACT (digest)") < both.indexOf("OUTPUT CONTRACT (json)"));
    assert.ok(both.endsWith("\n" + JSON.stringify(schema)));
  });
});

describe("parseJsonReply", () => {
  it("parses bare and fenced JSON", () => {
    assert.deepEqual(parseJsonReply('{"c":"red"}'), { c: "red" });
    assert.deepEqual(parseJsonReply('```json\n{"c":"red"}\n```\n'), { c: "red" });
  });

  it("returns undefined for prose, even prose that contains JSON", () => {
    assert.equal(parseJsonReply("no json here"), undefined);
    assert.equal(parseJsonReply("{broken"), undefined);
    assert.equal(parseJsonReply('Here: {"c":"red"} done'), undefined);
    assert.equal(parseJsonReply("see [1,2] ok"), undefined);
  });
});

describe("checkJsonReply", () => {
  const r = validateRequest({
    prompt: "p",
    json_schema: { type: "object", properties: { c: { type: "string" } }, required: ["c"] },
  });
  const validate = r.ok ? r.value.json!.validate : () => ({ valid: false });

  it("returns the parsed value when the reply validates", () => {
    assert.deepEqual(checkJsonReply('```json\n{"c":"red"}\n```', validate), {
      ok: true,
      value: { c: "red" },
    });
  });

  it("explains a non-JSON reply and quotes its start", () => {
    const c = checkJsonReply("x".repeat(300), validate);
    assert.equal(c.ok, false);
    if (!c.ok) assert.equal(c.message, `reply is not JSON; reply starts: ${"x".repeat(200)}`);
  });

  it("reports the validator message for JSON that breaks the schema", () => {
    const c = checkJsonReply('{"c": 1}', validate);
    assert.equal(c.ok, false);
    if (!c.ok) assert.match(c.message, /; reply starts: \{"c": 1\}$/);
  });
});

describe("finalMessageText", () => {
  it("selects the last agent message for json_schema", () => {
    const finalMessageText = (routing as Record<string, unknown>).finalMessageText as (
      chunks: { messageId?: string; text: string }[],
    ) => string;
    assert.equal(
      finalMessageText([
        { messageId: "a", text: "I will " },
        { messageId: "a", text: "look." },
        { messageId: "b", text: '{"c":' },
        { messageId: "b", text: '"red"}' },
      ]),
      '{"c":"red"}',
    );
    // no ids: one group; an id-less chunk joins the current group
    assert.equal(finalMessageText([{ text: "x" }, { text: "y" }]), "xy");
    assert.equal(finalMessageText([{ messageId: "a", text: "x" }, { text: "y" }]), "xy");
    // id-less chunks before the first id belong to that first message
    assert.equal(finalMessageText([{ text: "{" }, { messageId: "a", text: "}" }]), "{}");
    assert.equal(finalMessageText([]), "");
  });
});

describe("validateRequest digest and json_schema", () => {
  it("accepts digest boolean and rejects other types", () => {
    const ok = validateRequest({ prompt: "p", digest: true });
    assert.equal(ok.ok && ok.value.digest, true);
    const bad = validateRequest({ prompt: "p", digest: "yes" });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.error.error_code, "invalid_request");
  });

  it("rejects non-object and uncompilable json_schema", () => {
    for (const json_schema of ["x", [1], null]) {
      const r = validateRequest({ prompt: "p", json_schema });
      assert.equal(r.ok, false);
    }
    const r = validateRequest({ prompt: "p", json_schema: { $ref: "#/nope" } });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error.message, /^json_schema is not a valid JSON Schema: /);
  });
});

describe("validateRequest", () => {
  it("accepts minimal valid request with defaults", () => {
    const res = validateRequest({ prompt: "Review this" });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.prompt, "Review this");
      assert.equal(res.value.taskTypeExplicit, undefined);
      assert.equal(res.value.readOnly, undefined);
      assert.equal(res.value.effectiveTaskTypeDefault, "code");
      assert.equal(res.value.verbose, false);
      assert.equal(res.value.cwdNormalized, path.resolve(process.cwd()));
    }
  });

  it("rejects blank prompt with invalid_request", () => {
    const res = validateRequest({ prompt: "   \n  " });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error.error_code, "invalid_request");
      assert.equal(res.error.session_id, null);
      assert.equal(res.error.hint, ERROR_HINTS.invalid_request);
    }
  });

  it("rejects invalid task_type", () => {
    const res = validateRequest({ prompt: "hi", task_type: "plan" });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error.error_code, "invalid_request");
    }
  });

  it("rejects blank session_id or model", () => {
    const r1 = validateRequest({ prompt: "hi", session_id: "  " });
    assert.equal(r1.ok, false);
    const r2 = validateRequest({ prompt: "hi", model: "" });
    assert.equal(r2.ok, false);
  });

  it("rejects relative or blank cwd and normalizes absolute cwd", () => {
    const r1 = validateRequest({ prompt: "hi", cwd: "relative/dir" });
    assert.equal(r1.ok, false);
    const r2 = validateRequest({ prompt: "hi", cwd: "   " });
    assert.equal(r2.ok, false);

    const abs = path.resolve("/tmp/foo/../bar");
    const r3 = validateRequest({ prompt: "hi", cwd: "/tmp/foo/../bar" });
    assert.equal(r3.ok, true);
    if (r3.ok) {
      assert.equal(r3.value.cwdNormalized, abs);
      assert.equal(r3.value.cwdExplicit, abs);
    }
  });

  it("rejects invalid thought_level", () => {
    const msg = (thought_level: unknown) => {
      const r = validateRequest({ prompt: "hi", thought_level });
      assert.equal(r.ok, false);
      return r.ok ? "" : r.error.message;
    };
    assert.equal(
      msg("ultra"),
      "thought_level ultra is not supported: Codex uses it for automatic task delegation.",
    );
    for (const bad of ["", "   ", 5, null]) {
      assert.equal(msg(bad), "thought_level must be a non-empty string when set.");
    }
    for (const word of ["xhigh", "minimal"]) {
      const r = validateRequest({ prompt: "hi", thought_level: word });
      assert.equal(r.ok, true, word);
      if (r.ok) assert.equal(r.value.thoughtLevel, word);
    }
  });

  it("reads read_only and rejects a non-boolean", () => {
    for (const v of [true, false]) {
      const r = validateRequest({ prompt: "hi", read_only: v });
      assert.equal(r.ok, true);
      if (r.ok) assert.equal(r.value.readOnly, v);
    }
    for (const bad of ["true", 1, 0, null, {}]) {
      const r = validateRequest({ prompt: "hi", read_only: bad });
      assert.equal(r.ok, false, String(bad));
      if (!r.ok) {
        assert.equal(r.error.error_code, "invalid_request");
        assert.equal(r.error.message, "read_only must be a boolean when set.");
      }
    }
  });

  it("rejects timeout_ms outside 1..2_147_483_647 or non-integer", () => {
    for (const bad of [0, -5, 1.5, 2_147_483_648, Number.NaN, Infinity]) {
      const res = validateRequest({ prompt: "hi", timeout_ms: bad });
      assert.equal(res.ok, false, `expected ${String(bad)} to fail`);
    }
    const ok = validateRequest({ prompt: "hi", timeout_ms: 2_147_483_647 });
    assert.equal(ok.ok, true);
  });
});

describe("parseAcpCmd and parseCancelGraceMs", () => {
  it("returns default command when unset or whitespace-only", () => {
    assert.deepEqual(parseAcpCmd(undefined), { ok: true, cmd: ["codex-acp"] });
    assert.deepEqual(parseAcpCmd("   \t "), { ok: true, cmd: ["codex-acp"] });
  });

  it("parses valid JSON string array", () => {
    assert.deepEqual(parseAcpCmd('["node", "/tmp/fake-acp.mjs"]'), {
      ok: true,
      cmd: ["node", "/tmp/fake-acp.mjs"],
    });
  });

  it("rejects malformed or non-string-array CODEX_SUBAGENT_ACP_CMD", () => {
    for (const bad of ["codex-acp", "[]", "[123]", '["  "]', '{"a":1}']) {
      const res = parseAcpCmd(bad);
      assert.equal(res.ok, false, `expected ${bad} to fail`);
    }
  });

  it("parses cancel grace ms with 5000 fallback", () => {
    assert.equal(parseCancelGraceMs(undefined), 5000);
    assert.equal(parseCancelGraceMs(""), 5000);
    assert.equal(parseCancelGraceMs("0"), 5000);
    assert.equal(parseCancelGraceMs("-100"), 5000);
    assert.equal(parseCancelGraceMs("abc"), 5000);
    assert.equal(parseCancelGraceMs("200"), 200);
  });
});

describe("resolveModel", () => {
  it("resolves each tier to its newest live id on the login list", () => {
    const pick = (requestedModel?: string) => resolveModel({ requestedModel, liveModels: LOGIN_LIVE });
    assert.deepEqual(pick("luna"), { ok: true, model: "gpt-6-luna" });
    assert.deepEqual(pick("terra"), { ok: true, model: "gpt-6.1-terra" });
    assert.deepEqual(pick("sol"), { ok: true, model: "gpt-6.1-sol" });
    assert.deepEqual(pick(undefined), { ok: true, model: "gpt-6-luna" });
    assert.deepEqual(pick("gpt-5.6-luna"), { ok: true, model: "gpt-5.6-luna" });
  });

  it("rejects a tier without a live model, and an unknown id, with model_not_found", () => {
    const want = `Live models: ${LOGIN_LIVE.join(", ")}.`;
    for (const requestedModel of ["astra", "hydrogen", "gpt-99-unknown"]) {
      const r = resolveModel({ requestedModel, liveModels: LOGIN_LIVE });
      assert.equal(r.ok, false, requestedModel);
      if (!r.ok) {
        assert.equal(r.error_code, "model_not_found");
        assert.ok(r.message.endsWith(want), r.message);
      }
    }
  });

  it("names none when zero models are live", () => {
    const r = resolveModel({ requestedModel: undefined, liveModels: [] });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error_code, "model_not_found");
      assert.ok(r.message.endsWith("Live models: none."), r.message);
    }
  });

  it("resolves tiers on the API-key list; gpt-5.5 only by exact id", () => {
    const pick = (requestedModel: string) => resolveModel({ requestedModel, liveModels: API_KEY_LIVE });
    assert.deepEqual(pick("astra"), { ok: true, model: "gpt-6-astra" });
    assert.deepEqual(pick("terra"), { ok: true, model: "gpt-5.6-terra" });
    assert.deepEqual(pick("gpt-5.5"), { ok: true, model: "gpt-5.5" });
    for (const tier of ["luna", "sol", "terra", "astra"]) {
      const r = pick(tier);
      assert.ok(!r.ok || r.model !== "gpt-5.5", tier);
    }
  });
});

describe("resolveThoughtLevel", () => {
  it("returns null when model has no thought_level support and none was requested", () => {
    const res = resolveThoughtLevel({
      mode: "turn1",
      requestedThoughtLevel: undefined,
      taskType: "review",
      sessionThoughtLevel: null,
      liveCurrentThoughtLevel: null,
      supportedThoughtLevels: null,
    });
    assert.deepEqual(res, { ok: true, thoughtLevel: null });
  });

  it("rejects explicit thought_level when unsupported by active model", () => {
    const r1 = resolveThoughtLevel({
      mode: "turn1",
      requestedThoughtLevel: "high",
      taskType: "review",
      sessionThoughtLevel: null,
      liveCurrentThoughtLevel: null,
      supportedThoughtLevels: null,
    });
    assert.equal(r1.ok, false);
    if (!r1.ok) {
      assert.equal(r1.error_code, "invalid_request");
      assert.equal(
        r1.message,
        'thought_level "high" is not supported by the active model. Live values: none.',
      );
    }

    const r2 = resolveThoughtLevel({
      mode: "turn1",
      requestedThoughtLevel: "xhigh",
      taskType: "review",
      sessionThoughtLevel: null,
      liveCurrentThoughtLevel: "high",
      supportedThoughtLevels: ["low", "medium", "high"],
    });
    assert.equal(r2.ok, false);
    if (!r2.ok) {
      assert.equal(r2.error_code, "invalid_request");
      assert.equal(
        r2.message,
        'thought_level "xhigh" is not supported by the active model. Live values: low, medium, high.',
      );
    }
  });

  it("uses Turn-1, cached follow-up, and cold-load fallback precedence", () => {
    const levels = ["low", "medium", "high"];
    // Turn 1: [taskTypeDefault, liveCurrent]
    assert.deepEqual(
      resolveThoughtLevel({
        mode: "turn1",
        requestedThoughtLevel: undefined,
        taskType: "search",
        sessionThoughtLevel: null,
        liveCurrentThoughtLevel: "high",
        supportedThoughtLevels: levels,
      }),
      { ok: true, thoughtLevel: "medium" },
    );

    // Cached follow-up: [sessionThoughtLevel, taskTypeDefault, liveCurrent]
    assert.deepEqual(
      resolveThoughtLevel({
        mode: "cached_followup",
        requestedThoughtLevel: undefined,
        taskType: "review",
        sessionThoughtLevel: "low",
        liveCurrentThoughtLevel: "high",
        supportedThoughtLevels: levels,
      }),
      { ok: true, thoughtLevel: "low" },
    );

    // Cold load with task_type omitted: [liveCurrent]
    assert.deepEqual(
      resolveThoughtLevel({
        mode: "cold_load",
        requestedThoughtLevel: undefined,
        taskType: null,
        sessionThoughtLevel: null,
        liveCurrentThoughtLevel: "low",
        supportedThoughtLevels: levels,
      }),
      { ok: true, thoughtLevel: "low" },
    );

    // Cold load with task_type supplied: [taskTypeDefault, liveCurrent]
    assert.deepEqual(
      resolveThoughtLevel({
        mode: "cold_load",
        requestedThoughtLevel: undefined,
        taskType: "review",
        sessionThoughtLevel: null,
        liveCurrentThoughtLevel: "low",
        supportedThoughtLevels: levels,
      }),
      { ok: true, thoughtLevel: "high" },
    );
  });
});

describe("buildTurn1Prompt", () => {
  it("prepends the web search hint to a search prompt", () => {
    assert.equal(
      buildTurn1Prompt("Find latest docs", "search"),
      "Use your web search tool to verify current facts and include source URLs.\n\nFind latest docs\n\nReturn concise findings unless the prompt asks for full output.",
    );
  });

  it("does not duplicate the web search hint when the prompt mentions web search", () => {
    for (const prompt of ["Use web search on Node 20", "Use web_search on Node 20"]) {
      assert.equal(
        buildTurn1Prompt(prompt, "search"),
        `${prompt}\n\nReturn concise findings unless the prompt asks for full output.`,
      );
    }
  });

  it("appends the file:line concise hint for code and review", () => {
    for (const taskType of ["review", "code"] as const) {
      assert.equal(
        buildTurn1Prompt("Audit src/acp.ts", taskType),
        "Audit src/acp.ts\n\nReturn concise findings with file:line references unless the prompt asks for full output.",
      );
    }
  });
});

describe("redactSecrets", () => {
  it("removes the CODEX_API_KEY value and any sk- token", () => {
    const out = redactSecrets("key=abc123XYZ tok=sk-PLANTEDKEY0000 end", { CODEX_API_KEY: "abc123XYZ" });
    assert.equal(out, "key=[redacted] tok=[redacted] end");
  });
});

describe("API key variables", () => {
  it("hasApiKey reads CODEX_API_KEY only", () => {
    assert.equal(hasApiKey({ CODEX_API_KEY: "k" }), true);
    assert.equal(hasApiKey({ OPENAI_API_KEY: "k" }), false);
    assert.equal(hasApiKey({ CODEX_API_KEY: "" }), false);
  });

  it("redactSecrets keeps both variables", () => {
    const env = { CODEX_API_KEY: "codexvalue", OPENAI_API_KEY: "openaivalue" };
    assert.equal(redactSecrets("a codexvalue b openaivalue c", env), "a [redacted] b [redacted] c");
  });

  it("names codex login and CODEX_API_KEY in the auth_required hint", () => {
    assert.equal(
      ERROR_HINTS.auth_required,
      "Run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY alone is not used.",
    );
  });
});

describe("authMethod", () => {
  it("maps authStatus.kind to auth_method", () => {
    for (const [kind, want] of [
      ["account", "chatgpt"],
      ["api_key", "api-key"],
      ["other", "unknown"],
      ["", "unknown"],
      [undefined, "unknown"],
      [null, "unknown"],
      [5, "unknown"],
    ] as const) {
      assert.equal(routing.authMethod(kind), want, String(kind));
    }
  });
});

describe("sessionMode", () => {
  const RO = "read-only";
  const WW = "workspace-write";
  // Each row sets every lower-priority input to the opposite answer, so only that row can pass.
  const rows: Array<[string, Parameters<typeof sessionMode>[0], string]> = [
    ["read_only true", { readOnly: true, taskTypeExplicit: "code", storedMode: WW, coldLoad: false }, RO],
    ["read_only false", { readOnly: false, taskTypeExplicit: "search", storedMode: RO, coldLoad: true }, WW],
    ["task_type search", { taskTypeExplicit: "search", storedMode: WW, coldLoad: false }, RO],
    ["task_type review", { taskTypeExplicit: "review", storedMode: RO, coldLoad: true }, WW],
    ["task_type code", { taskTypeExplicit: "code", storedMode: RO, coldLoad: true }, WW],
    ["stored read-only", { storedMode: RO, coldLoad: false }, RO],
    ["stored workspace-write", { storedMode: WW, coldLoad: false }, WW],
    ["cold load", { storedMode: null, coldLoad: true }, RO],
    ["new session default", { storedMode: null, coldLoad: false }, WW],
  ];

  it("picks the session mode by the mode table", () => {
    for (const [name, input, want] of rows) {
      assert.equal(sessionMode(input), want, name);
    }
  });
});

describe("classifyError", () => {
  it("maps Authentication required in the message or stderr to auth_required", () => {
    const viaMessage = classifyError({ code: -32000, message: "Authentication required" }, "", "prompt");
    assert.equal(viaMessage.error_code, "auth_required");
    const viaStderr = classifyError(
      { code: -32000, message: "Command failed" },
      "RequestError: Authentication required",
      "prompt",
    );
    assert.equal(viaStderr.error_code, "auth_required");
  });

  it("maps -32000 with other text to protocol_error", () => {
    const r = classifyError({ code: -32000, message: "Command failed" }, "", "prompt");
    assert.equal(r.error_code, "protocol_error");
  });

  it("maps -32603 workspace requirements to auth_required", () => {
    const r = classifyError(
      { code: -32603, message: "Internal error", data: { details: "failed to load workspace requirements" } },
      "",
      "session_setup",
    );
    assert.equal(r.error_code, "auth_required");
  });

  it("maps quota text, -32602 at setup vs prompt, and -32002 at load", () => {
    const quota = classifyError(null, "Error: RESOURCE_EXHAUSTED HTTP 429", "prompt");
    assert.equal(quota.error_code, "quota_exhausted");

    const setupInvalid = classifyError({ code: -32602, message: "bad param" }, "", "session_setup");
    assert.equal(setupInvalid.error_code, "invalid_request");

    const promptProtocol = classifyError({ code: -32602, message: "bad param" }, "", "prompt");
    assert.equal(promptProtocol.error_code, "protocol_error");

    const notFound = classifyError({ code: -32002, message: "Session not found" }, "", "session_load");
    assert.equal(notFound.error_code, "invalid_request");
    assert.equal(notFound.evictSession, true);

    // -32002 alone, without not-found wording, also evicts.
    const gone = classifyError({ code: -32002, message: "Resource gone" }, "", "session_load");
    assert.equal(gone.error_code, "invalid_request");
    assert.equal(gone.evictSession, true);
  });

  it("does not evict on stderr-only not-found text (child crash during session_load)", () => {
    const crash = classifyError(null, "Session x not found", "session_load");
    assert.equal(crash.error_code, "protocol_error");
    assert.equal(crash.evictSession, false);
  });
});
