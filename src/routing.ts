import path from "node:path";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";

export type TaskType = "search" | "review" | "code";
// Any string: the live reasoning_effort list of the model decides (resolveThoughtLevel).
export type ThoughtLevel = string;

export type ErrorCode =
  | "invalid_request"
  | "codex_missing"
  | "auth_required"
  | "model_not_found"
  | "session_busy"
  | "quota_exhausted"
  | "timeout"
  | "protocol_error"
  | "schema_mismatch";

export interface ValidatedRequest {
  prompt: string;
  sessionId?: string;
  taskTypeExplicit?: TaskType;
  effectiveTaskTypeDefault: TaskType;
  model?: string;
  thoughtLevel?: ThoughtLevel;
  cwdExplicit?: string;
  cwdNormalized: string;
  verbose: boolean;
  readOnly?: boolean;
  timeoutMs?: number;
  digest: boolean;
  skills?: string[];
  json?: {
    schema: Record<string, unknown>;
    validate: (input: unknown) => { valid: boolean; errorMessage?: string };
  };
}

export interface ToolCallSummary {
  kind?: string;
  title?: string;
  status?: string;
}

export interface ToolError {
  tool: string;
  error: string;
  count: number;
}

export interface CodexRunSuccess {
  session_id: string;
  model: string;
  thought_level: string | null;
  auth_method: AuthMethod;
  response: string;
  tool_calls_count: number;
  tool_calls?: ToolCallSummary[];
  tool_errors?: ToolError[];
  warnings?: string[];
  structured_output?: unknown;
  usage: Record<string, unknown> | null;
  duration_ms: number;
  stop_reason: string;
}

export interface CodexRunError {
  error_code: ErrorCode;
  message: string;
  hint: string;
  session_id: string | null;
  usage: Record<string, unknown> | null;
  duration_ms: number;
  partial_response?: string;
  tool_calls?: ToolCallSummary[];
  tool_errors?: ToolError[];
  warnings?: string[];
}

export const ERROR_HINTS: Record<ErrorCode, string> = {
  invalid_request: "Fix the named parameter or omit session_id.",
  codex_missing: "Install codex-acp and ensure it is on PATH.",
  auth_required:
    "Run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY alone is not used.",
  model_not_found: "Pass luna, terra, sol, astra, or a live model ID.",
  session_busy: "Wait for the active turn or omit session_id.",
  quota_exhausted: "Wait for quota reset or lower thought_level.",
  timeout: "Increase timeout_ms or narrow the prompt scope; partial_response holds the reply so far.",
  protocol_error: "Check CODEX_SUBAGENT_LOG_FILE and codex-acp --version.",
  schema_mismatch: "Follow up with session_id asking for JSON only.",
};

const DIGEST_CONTRACT =
  "\n\n---\nOUTPUT CONTRACT (digest): Return ONLY a compressed digest — key findings, decisions, and file:line references. Do NOT echo file contents or restate the input. Omit preamble and narration.\n";

const SKILL_NAME = /^[A-Za-z0-9_.:-]{1,100}$/;

// One or more names, separated by spaces or commas, also as typed (/name, $name).
export function parseSkills(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).filter(Boolean).map((name) => name.replace(/^[/$]/, "")))];
}

export function resolveSkills(
  requested: string[] | undefined,
  envReviewSkill: string | undefined,
  effectiveTaskType: TaskType | null,
): string[] {
  // A bad name in the setting stays in the list, so that it is reported as not found.
  return requested ?? (effectiveTaskType === "review" ? parseSkills(envReviewSkill ?? "") : []);
}

export function appendSkillContract(prompt: string, skills: string[]): string {
  if (!skills.length) return prompt;
  const names = skills.map((skill) => `\`${skill}\``).join(", ");
  return (
    prompt +
    `\n\n---\nSKILL: Follow these installed skills of yours for this task, in this order: ${names}. Before any work, read the SKILL.md of each and any file it points to; resolve relative paths against that skill's directory. If you lack any of them, reply SKILL_NOT_FOUND with every missing name and stop.`
  );
}

export function appendOutputContract(
  prompt: string,
  digest: boolean,
  jsonSchema?: Record<string, unknown>,
): string {
  let out = digest ? prompt + DIGEST_CONTRACT : prompt;
  if (jsonSchema) {
    out +=
      "\n\n---\nOUTPUT CONTRACT (json): Return ONLY one JSON value that validates against this JSON Schema. No prose, no code fence.\n" +
      JSON.stringify(jsonSchema);
  }
  return out;
}

// The final agent message: the last messageId group. A chunk without a messageId joins the current group.
export function finalMessageText(chunks: { messageId?: string; text: string }[]): string {
  let currentId: string | undefined;
  let group = "";
  for (const c of chunks) {
    if (c.messageId !== undefined) {
      // Id-less chunks before the first id belong to that first message.
      if (currentId !== undefined && c.messageId !== currentId) group = "";
      currentId = c.messageId;
    }
    group += c.text;
  }
  return group;
}

export function parseJsonReply(text: string): unknown | undefined {
  const t = text.trim().replace(/^```json\s*\n?([\s\S]*?)\n?```$/, "$1");
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

export function checkJsonReply(
  text: string,
  validate: NonNullable<ValidatedRequest["json"]>["validate"],
): { ok: true; value: unknown } | { ok: false; message: string } {
  const value = parseJsonReply(text);
  const check = value === undefined ? undefined : validate(value);
  if (check?.valid) return { ok: true, value };
  return {
    ok: false,
    message: `${check ? check.errorMessage : "reply is not JSON"}; reply starts: ${text.slice(0, 200)}`,
  };
}

const MAX_TIMEOUT_MS = 2_147_483_647;

const TIERS: readonly string[] = ["luna", "terra", "sol", "astra"];
const DEFAULT_TIER = "luna";

const DEFAULT_THOUGHT: Record<TaskType, ThoughtLevel> = {
  search: "medium",
  review: "high",
  code: "medium",
};
const VALID_TASK_TYPES = new Set<string>(Object.keys(DEFAULT_THOUGHT));

const RE_UNAUTHENTICATED = /\bAuthentication required\b/i;
const RE_WORKSPACE_REQUIREMENTS = /failed to load workspace requirements/i;
const RE_QUOTA_EXHAUSTED = /\bHTTP\s*429\b|\bquota exceeded\b/i;
const RE_NOT_FOUND = /\bnot found\b|\bunknown session\b/i;

function invalidError(message: string): { ok: false; error: CodexRunError } {
  return {
    ok: false,
    error: {
      error_code: "invalid_request",
      message,
      hint: ERROR_HINTS.invalid_request,
      session_id: null,
      usage: null,
      duration_ms: 0,
    },
  };
}

export function validateRequest(
  raw: unknown,
): { ok: true; value: ValidatedRequest } | { ok: false; error: CodexRunError } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return invalidError("Request arguments must be an object.");
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.prompt !== "string" || obj.prompt.trim().length === 0) {
    return invalidError("prompt must be a non-empty string.");
  }

  let sessionId: string | undefined;
  if (obj.session_id !== undefined) {
    if (
      typeof obj.session_id !== "string" ||
      obj.session_id.trim().length === 0
    ) {
      return invalidError("session_id must be a non-empty string when set.");
    }
    sessionId = obj.session_id;
  }

  let taskTypeExplicit: TaskType | undefined;
  if (obj.task_type !== undefined) {
    if (
      typeof obj.task_type !== "string" ||
      !VALID_TASK_TYPES.has(obj.task_type)
    ) {
      return invalidError("task_type must be one of: search, review, code.");
    }
    taskTypeExplicit = obj.task_type as TaskType;
  }

  let model: string | undefined;
  if (obj.model !== undefined) {
    if (typeof obj.model !== "string" || obj.model.trim().length === 0) {
      return invalidError("model must be a non-empty string when set.");
    }
    model = obj.model.trim();
  }

  let thoughtLevel: ThoughtLevel | undefined;
  if (obj.thought_level !== undefined) {
    if (typeof obj.thought_level !== "string" || obj.thought_level.trim().length === 0) {
      return invalidError("thought_level must be a non-empty string when set.");
    }
    if (obj.thought_level === "ultra") {
      return invalidError(
        "thought_level ultra is not supported: Codex uses it for automatic task delegation.",
      );
    }
    thoughtLevel = obj.thought_level;
  }

  let cwdExplicit: string | undefined;
  if (obj.cwd !== undefined) {
    if (
      typeof obj.cwd !== "string" ||
      obj.cwd.trim().length === 0 ||
      !path.isAbsolute(obj.cwd)
    ) {
      return invalidError("cwd must be a non-empty absolute path when set.");
    }
    cwdExplicit = path.resolve(obj.cwd);
  }

  if (obj.verbose !== undefined && typeof obj.verbose !== "boolean") {
    return invalidError("verbose must be a boolean when set.");
  }
  // deny_exec is accepted and ignored: read_only is the only sandbox switch.
  if (obj.deny_exec !== undefined && typeof obj.deny_exec !== "boolean") {
    return invalidError("deny_exec must be a boolean when set.");
  }
  if (obj.read_only !== undefined && typeof obj.read_only !== "boolean") {
    return invalidError("read_only must be a boolean when set.");
  }
  if (obj.digest !== undefined && typeof obj.digest !== "boolean") {
    return invalidError("digest must be a boolean when set.");
  }
  const skills = typeof obj.skill === "string" ? parseSkills(obj.skill) : undefined;
  if (obj.skill !== undefined && !(skills?.length && skills.every((name) => SKILL_NAME.test(name)))) {
    return invalidError("skill must hold one or more names of [A-Za-z0-9_.:-], 1-100 characters each, when set.");
  }

  let json: ValidatedRequest["json"];
  if (obj.json_schema !== undefined) {
    if (
      typeof obj.json_schema !== "object" ||
      obj.json_schema === null ||
      Array.isArray(obj.json_schema)
    ) {
      return invalidError("json_schema must be an object when set.");
    }
    const schema = obj.json_schema as Record<string, unknown>;
    try {
      json = { schema, validate: new AjvJsonSchemaValidator().getValidator(schema) };
    } catch (e) {
      return invalidError(
        `json_schema is not a valid JSON Schema: ${(e as Error).message}`,
      );
    }
  }

  let timeoutMs: number | undefined;
  if (obj.timeout_ms !== undefined) {
    if (
      typeof obj.timeout_ms !== "number" ||
      !Number.isInteger(obj.timeout_ms) ||
      obj.timeout_ms < 1 ||
      obj.timeout_ms > MAX_TIMEOUT_MS
    ) {
      return invalidError(
        `timeout_ms must be an integer between 1 and ${MAX_TIMEOUT_MS}.`,
      );
    }
    timeoutMs = obj.timeout_ms;
  }

  return {
    ok: true,
    value: {
      prompt: obj.prompt,
      sessionId,
      taskTypeExplicit,
      effectiveTaskTypeDefault: taskTypeExplicit ?? "code",
      model,
      thoughtLevel,
      cwdExplicit,
      cwdNormalized: cwdExplicit ?? path.resolve(process.cwd()),
      verbose: obj.verbose ?? false,
      readOnly: obj.read_only,
      timeoutMs,
      digest: obj.digest ?? false,
      skills,
      json,
    },
  };
}

export function parseAcpCmd(
  raw: string | undefined,
): { ok: true; cmd: string[] } | { ok: false; message: string } {
  if (raw === undefined || raw.trim().length === 0) {
    return { ok: true, cmd: ["codex-acp"] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      message: "CODEX_SUBAGENT_ACP_CMD must be a valid JSON string array.",
    };
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    !parsed.every((item) => typeof item === "string" && item.trim().length > 0)
  ) {
    return {
      ok: false,
      message:
        "CODEX_SUBAGENT_ACP_CMD must be a non-empty JSON array of non-empty strings.",
    };
  }
  return { ok: true, cmd: parsed };
}

// codex-acp marks a failed command as status "failed" with the exit code in rawOutput.exit_code.
// `knownTool` is the name an earlier update of the same call carried.
export function toolFailure(
  update: Record<string, unknown>,
  knownTool?: string,
): { tool: string; error: string } | null {
  if (update.status !== "failed") return null;
  const raw = update.rawOutput as { exit_code?: unknown } | null | undefined;
  const error =
    typeof raw?.exit_code === "number" ? `failed with exit code ${raw.exit_code}` : "failed";
  const tool =
    typeof update.name === "string"
      ? update.name
      : (knownTool ?? (typeof update.kind === "string" ? update.kind : "tool"));
  return { tool, error };
}

export function summarizeToolErrors(
  failures: Iterable<{ tool: string; error: string }>,
): ToolError[] {
  const byKey = new Map<string, ToolError>();
  for (const f of failures) {
    const key = `${f.tool}\0${f.error}`;
    const seen = byKey.get(key);
    if (seen) seen.count += 1;
    else byKey.set(key, { tool: f.tool, error: f.error, count: 1 });
  }
  return [...byKey.values()];
}

export type TurnReport = Pick<CodexRunSuccess, "tool_calls" | "tool_errors" | "warnings">;

// A refused permission request is otherwise invisible: Codex sees a user cancel and the turn can end normally.
// Names come from the agent, so they are redacted and capped.
export function refusalWarning(names: readonly string[]): string {
  const shown = names.slice(0, 10).map((n) => redactSecrets(n).slice(0, 100)).join(", ");
  const more = names.length > 10 ? ` +${names.length - 10} more` : "";
  return `Refused a permission request for: ${shown}${more}. Codex may have skipped that call.`;
}

/** Per-turn report shared by the success result and the schema_mismatch error. */
export function turnReport(
  turn: {
    toolCalls: Iterable<ToolCallSummary>;
    toolErrors: Iterable<{ tool: string; error: string }>;
    refused?: Iterable<string>;
  },
  verbose: boolean,
): TurnReport {
  const report: TurnReport = {};
  if (verbose) report.tool_calls = Array.from(turn.toolCalls);
  const toolErrors = summarizeToolErrors(turn.toolErrors);
  if (toolErrors.length > 0) report.tool_errors = toolErrors;
  const refused = Array.from(turn.refused ?? []);
  if (refused.length > 0) report.warnings = [refusalWarning(refused)];
  return report;
}

export function parseCancelGraceMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim().length === 0) return 5000;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 5000;
  return Math.floor(n);
}

// Version of a model id such as gpt-6.1-sol: the first dotted number, as numeric parts.
function modelVersion(id: string): number[] {
  return (id.match(/\d+(?:\.\d+)*/)?.[0] ?? "0").split(".").map(Number);
}

function newerFirst(a: string, b: string): number {
  const va = modelVersion(a);
  const vb = modelVersion(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] ?? 0) - (va[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function resolveModel(opts: {
  requestedModel?: string;
  liveModels: readonly string[];
}): { ok: true; model: string } | { ok: false; error_code: "model_not_found"; message: string } {
  const live = opts.liveModels;
  const notFound = (message: string) => ({
    ok: false as const,
    error_code: "model_not_found" as const,
    message: `${message} Live models: ${live.length > 0 ? live.join(", ") : "none"}.`,
  });

  const requested = opts.requestedModel ?? DEFAULT_TIER;
  if (TIERS.includes(requested)) {
    const newest = live
      .filter((id) => id.split("-").includes(requested))
      .sort(newerFirst)[0];
    return newest
      ? { ok: true, model: newest }
      : notFound(`Model tier "${requested}" has no live model.`);
  }
  return live.includes(requested)
    ? { ok: true, model: requested }
    : notFound(`Model "${requested}" was not found in live models.`);
}

export type ThoughtMode = "turn1" | "cached_followup" | "cold_load";

export function resolveThoughtLevel(opts: {
  mode: ThoughtMode;
  requestedThoughtLevel?: ThoughtLevel;
  taskType: TaskType | null;
  sessionThoughtLevel: string | null;
  liveCurrentThoughtLevel: string | null;
  supportedThoughtLevels: readonly string[] | null;
}):
  | { ok: true; thoughtLevel: string | null }
  | { ok: false; error_code: "invalid_request"; message: string } {
  const supported = opts.supportedThoughtLevels;
  const supportedSet = supported ? new Set(supported) : null;

  if (opts.requestedThoughtLevel !== undefined) {
    if (!supportedSet || !supportedSet.has(opts.requestedThoughtLevel)) {
      return {
        ok: false,
        error_code: "invalid_request",
        message: `thought_level "${opts.requestedThoughtLevel}" is not supported by the active model. Live values: ${supported && supported.length > 0 ? supported.join(", ") : "none"}.`,
      };
    }
    return { ok: true, thoughtLevel: opts.requestedThoughtLevel };
  }

  if (!supportedSet || supportedSet.size === 0) {
    return { ok: true, thoughtLevel: null };
  }

  const taskDefault = opts.taskType ? DEFAULT_THOUGHT[opts.taskType] : null;

  let candidates: Array<string | null>;
  if (opts.mode === "turn1") {
    candidates = [taskDefault, opts.liveCurrentThoughtLevel];
  } else if (opts.mode === "cached_followup") {
    candidates = [
      opts.sessionThoughtLevel,
      taskDefault,
      opts.liveCurrentThoughtLevel,
    ];
  } else {
    // cold_load
    candidates =
      opts.taskType === null
        ? [opts.liveCurrentThoughtLevel]
        : [taskDefault, opts.liveCurrentThoughtLevel];
  }

  for (const candidate of candidates) {
    if (candidate !== null && supportedSet.has(candidate)) {
      return { ok: true, thoughtLevel: candidate };
    }
  }

  return { ok: true, thoughtLevel: null };
}

export function buildTurn1Prompt(prompt: string, effectiveTaskType: TaskType): string {
  const conciseHint =
    effectiveTaskType === "search"
      ? "Return concise findings unless the prompt asks for full output."
      : "Return concise findings with file:line references unless the prompt asks for full output.";

  let nextPrompt = prompt;
  if (effectiveTaskType === "search" && !/\bweb[ _]search\b/i.test(prompt)) {
    nextPrompt = `Use your web search tool to verify current facts and include source URLs.\n\n${nextPrompt}`;
  }
  return `${nextPrompt}\n\n${conciseHint}`;
}

// Plugin config (userConfig, exported as CODEX_SUBAGENT_CFG_<NAME>) beats CODEX_SUBAGENT_<NAME>.
// Some clients pass ${user_config.x} through unexpanded: that counts as unset.
export function readSetting(
  name: string,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const cfg = env[`CODEX_SUBAGENT_CFG_${name}`]?.trim();
  if (cfg && cfg !== "inherit" && !cfg.startsWith("${user_config.")) return cfg;
  return env[`CODEX_SUBAGENT_${name}`];
}

export type SessionMode = "read-only" | "workspace-write";

// The mode table of docs/designs/codex-subagent.md, "Session mode": the first matching rule wins.
// session/load resets the agent's mode, so a cold load (no stored mode) falls back to read-only.
export function sessionMode(a: {
  readOnly?: boolean;
  taskTypeExplicit?: TaskType;
  storedMode: SessionMode | null;
  coldLoad: boolean;
}): SessionMode {
  if (a.readOnly !== undefined) return a.readOnly ? "read-only" : "workspace-write";
  if (a.taskTypeExplicit !== undefined) {
    return a.taskTypeExplicit === "search" ? "read-only" : "workspace-write";
  }
  if (a.storedMode !== null) return a.storedMode;
  return a.coldLoad ? "read-only" : "workspace-write";
}

// Both variables are redacted; only CODEX_API_KEY is used to authenticate.
const KEY_ENVS = ["CODEX_API_KEY", "OPENAI_API_KEY"] as const;

export const hasApiKey = (env: Record<string, string | undefined> = process.env): boolean =>
  (env.CODEX_API_KEY ?? "") !== "";

export type AuthMethod = "chatgpt" | "api-key" | "unknown";

// params.authStatus.kind of _auth/status_update: account (saved login) or api_key.
export function authMethod(kind: unknown): AuthMethod {
  return kind === "account" ? "chatgpt" : kind === "api_key" ? "api-key" : "unknown";
}

export const isAuthRequired = (text: string): boolean => RE_UNAUTHENTICATED.test(text);

// Remove the exact key values from the environment and any sk- token.
export function redactSecrets(
  text: string,
  env: Record<string, string | undefined> = process.env,
): string {
  let out = text;
  for (const k of KEY_ENVS) {
    const v = env[k];
    if (v) out = out.split(v).join("[redacted]");
  }
  return out.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "[redacted]");
}

export interface RpcErrorShape {
  code?: number;
  message?: string;
  data?: unknown;
}

export function classifyError(
  rpcError: RpcErrorShape | null,
  stderrSlice: string,
  phase: "initialize" | "session_setup" | "session_load" | "prompt",
): { error_code: ErrorCode; message: string; evictSession: boolean } {
  const rpcMsg = rpcError?.message ?? "";
  const rpcCode = rpcError?.code;
  const done = (error_code: ErrorCode, message: string, evictSession = false) => ({
    error_code,
    message: redactSecrets(message),
    evictSession,
  });

  const data = rpcError?.data;
  const details =
    data && typeof data === "object" ? (data as { details?: unknown }).details : undefined;
  if (
    rpcCode === -32603 &&
    RE_WORKSPACE_REQUIREMENTS.test(`${rpcMsg} ${typeof details === "string" ? details : ""}`)
  ) {
    return done(
      "auth_required",
      "codex-acp failed to load workspace requirements; the saved login is expired or invalid.",
    );
  }

  for (const text of [rpcMsg, stderrSlice]) {
    if (!text) continue;
    if (isAuthRequired(text)) {
      return done("auth_required", rpcMsg || "codex-acp is not authenticated.");
    }
    if (RE_QUOTA_EXHAUSTED.test(text)) {
      return done("quota_exhausted", rpcMsg || "Quota exhausted.");
    }
  }

  // 3. Narrow -32602 and -32002 / not-found
  if (rpcCode === -32602 && (phase === "session_setup" || phase === "session_load")) {
    return done("invalid_request", rpcMsg || "Invalid session parameter.");
  }

  if (
    phase === "session_load" &&
    (rpcCode === -32002 || RE_NOT_FOUND.test(rpcMsg))
  ) {
    return done("invalid_request", rpcMsg || "Session not found.", true);
  }

  const tail = stderrSlice.trim();
  const base = rpcMsg || `ACP error during ${phase}.`;
  return done("protocol_error", tail ? `${base} (stderr: ${tail})` : base);
}
