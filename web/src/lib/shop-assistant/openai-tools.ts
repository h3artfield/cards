import { requireOpenAiApiKey } from "../card-flow-v2/openai-json";
import { trackApiCall } from "../processing/api-call-tracker";

/**
 * One Chat Completions call that may ask for tools. This file only talks to
 * OpenAI; what the tools are, and whether a result may be sent back, is
 * decided in `agent.ts`.
 */

export type AgentToolDefinition = {
  name: string;
  description: string;
  /** JSON Schema for the arguments. */
  parameters: Record<string, unknown>;
};

export type AgentToolCall = { id: string; name: string; arguments: string };

export type AgentMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls?: AgentToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export type AgentModelRequest = {
  system: string;
  messages: AgentMessage[];
  tools: AgentToolDefinition[];
  /** "none" makes the model answer in words; the tools stay defined. Default "auto". */
  toolChoice?: "auto" | "none";
  /** Ask for a JSON object as the reply. Only for calls made with no tools. */
  json?: boolean;
  /** When given, the reply is streamed and each piece of text is passed here as it arrives. */
  onText?: (delta: string) => void;
  signal?: AbortSignal;
};

export type AgentModelReply = {
  text: string | null;
  toolCalls: AgentToolCall[];
  /** Tokens the provider says this call used. Output includes reasoning tokens. */
  usage?: { inputTokens: number; outputTokens: number };
};

export type AgentModel = (request: AgentModelRequest) => Promise<AgentModelReply>;

/** Same split the JSON helper makes: these models take no temperature. */
function isReasoningModel(model: string): boolean {
  return /^(gpt-5|gpt-6)/i.test(model.trim());
}

function toWire(message: AgentMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  }
  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      })),
    };
  }
  return { role: message.role, content: message.content ?? "" };
}

export function readToolReply(data: unknown): AgentModelReply {
  const message = (data as { choices?: Array<{ message?: Record<string, unknown> }> } | null)
    ?.choices?.[0]?.message;
  if (!message) throw new Error("OpenAI returned no message");
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const toolCalls: AgentToolCall[] = [];
  for (const raw of rawCalls) {
    const call = raw as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    if (typeof call.id !== "string" || typeof call.function?.name !== "string") continue;
    toolCalls.push({
      id: call.id,
      name: call.function.name,
      arguments: typeof call.function.arguments === "string" ? call.function.arguments : "{}",
    });
  }
  const text = typeof message.content === "string" && message.content.trim() ? message.content : null;
  return { text, toolCalls };
}

/** `prompt_tokens` and `completion_tokens` from a Chat Completions response; completion includes reasoning. */
export function readUsage(data: unknown): { inputTokens: number; outputTokens: number } | null {
  const usage = (data as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage || typeof usage !== "object") return null;
  const input = usage.prompt_tokens ?? usage.input_tokens;
  const output = usage.completion_tokens ?? usage.output_tokens;
  if (typeof input !== "number" || typeof output !== "number" || !Number.isFinite(input) || !Number.isFinite(output)) return null;
  return { inputTokens: Math.max(0, input), outputTokens: Math.max(0, output) };
}

/** A response body as lines of text. */
async function* decodeLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop() ?? "";
    for (const line of lines) yield line;
  }
  if (rest) yield rest;
}

/**
 * Reads a streamed Chat Completions reply: `data: {…}` lines, each carrying a
 * piece of text or a piece of a tool call, then a usage chunk, then
 * `data: [DONE]`. Tool calls arrive in fragments keyed by `index` and are put
 * back together here. Lines that are not valid chunks are skipped.
 */
/** A model call the provider refused. `code` is the provider's own short code ("insufficient_quota"), or "". */
export class ModelCallError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`OpenAI request failed with status ${status}`);
    this.name = "ModelCallError";
  }
}

/** The account behind the model has no credit left. Trying again will not help; only the owner can fix it. */
export function isOutOfCredit(error: unknown): boolean {
  return error instanceof ModelCallError && /^(insufficient_quota|credit_balance_exhausted|billing_hard_limit_reached)$/.test(error.code);
}

/**
 * Only `error.code` and `error.type` from an error body, and only when they
 * look like a code (lower-case words joined by underscores). Anything else is "".
 */
export async function readErrorCode(response: { json(): Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown; type?: unknown } } | null;
    const looksLikeCode = (value: unknown): value is string => typeof value === "string" && /^[a-z][a-z0-9_]{1,48}$/.test(value);
    const { code, type } = body?.error ?? {};
    // Either field can say it: OpenAI has used code "credit_balance_exhausted" with type "insufficient_quota".
    if (looksLikeCode(type) && type === "insufficient_quota") return type;
    return looksLikeCode(code) ? code : looksLikeCode(type) ? type : "";
  } catch {
    return "";
  }
}

export async function readChatStream(
  lines: AsyncIterable<string>,
  onText: (delta: string) => void,
): Promise<AgentModelReply> {
  let text = "";
  const calls = new Map<number, AgentToolCall>();
  let usage: AgentModelReply["usage"];
  let complete = false;
  for await (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload) continue;
    if (payload === "[DONE]") {
      complete = true;
      break;
    }
    let chunk: unknown;
    try {
      chunk = JSON.parse(payload);
    } catch {
      continue;
    }
    usage = readUsage(chunk) ?? usage;
    const delta = (chunk as { choices?: Array<{ delta?: Record<string, unknown> }> }).choices?.[0]?.delta;
    if (!delta) continue;
    if (typeof delta.content === "string" && delta.content) {
      text += delta.content;
      onText(delta.content);
    }
    for (const raw of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const part = raw as { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } };
      const index = typeof part.index === "number" ? part.index : 0;
      const call = calls.get(index) ?? { id: "", name: "", arguments: "" };
      if (typeof part.id === "string") call.id = part.id;
      if (typeof part.function?.name === "string") call.name += part.function.name;
      if (typeof part.function?.arguments === "string") call.arguments += part.function.arguments;
      calls.set(index, call);
    }
  }
  // A connection cut part way must not pass for a finished reply: half a
  // sentence, or half a tool call's arguments, would be acted on as if whole.
  if (!complete) throw new Error("model stream ended early");
  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, call]) => ({ ...call, arguments: call.arguments || "{}" }))
    .filter((call) => call.id && call.name);
  return { text: text.trim() ? text : null, toolCalls, usage };
}

export function createOpenAiAgentModel(options: {
  model: string;
  maxTokens?: number;
  timeoutMs?: number;
}): AgentModel {
  return async ({ system, messages, tools, toolChoice, json, onText, signal }) => {
    const apiKey = requireOpenAiApiKey();
    trackApiCall("openai");

    const body: Record<string, unknown> = {
      model: options.model,
      messages: [{ role: "system", content: system }, ...messages.map(toWire)],
    };
    if (tools.length) {
      body.tools = tools.map((tool) => ({
        type: "function",
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      }));
      body.tool_choice = toolChoice ?? "auto";
    }
    if (json && !tools.length) body.response_format = { type: "json_object" };
    if (isReasoningModel(options.model)) {
      body.reasoning_effort = "none";
      body.max_completion_tokens = options.maxTokens ?? 900;
    } else {
      body.max_tokens = options.maxTokens ?? 900;
      body.temperature = 0.2;
    }

    if (onText) {
      body.stream = true;
      body.stream_options = { include_usage: true };
    }
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 20_000);
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      // The status, and the provider's own short error code. Never the message: it can echo the prompt back.
      throw new ModelCallError(response.status, await readErrorCode(response));
    }
    if (onText && response.body) {
      const streamed = await readChatStream(decodeLines(response.body), onText);
      return {
        text: streamed.text,
        toolCalls: streamed.toolCalls,
        usage: streamed.usage ?? {
          inputTokens: Math.ceil(JSON.stringify(body).length / 3),
          outputTokens: Math.ceil(JSON.stringify(streamed).length / 3),
        },
      };
    }
    const data: unknown = await response.json();
    const reply = readToolReply(data);
    // The provider's own count. If it is ever missing, estimate high from the
    // text sizes, so a call is never counted as free.
    const usage =
      readUsage(data) ??
      ({
        inputTokens: Math.ceil(JSON.stringify(body).length / 3),
        outputTokens: Math.ceil(JSON.stringify(reply).length / 3),
      } as const);
    return { ...reply, usage };
  };
}
