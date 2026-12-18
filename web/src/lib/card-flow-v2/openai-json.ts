import { trackApiCall } from "../processing/api-call-tracker";
import { extractChatCompletionUsage } from "../deck-synthesis/professor-model-telemetry-v4-15-1-v1";

export type VisionMessageContent =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail: "high" | "low" } };

export function requireOpenAiApiKey(): string {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required for Card Flow V2 evidence agents.",
    );
  }
  return apiKey;
}

function supportsReasoningEffortNone(model: string): boolean {
  return /^(gpt-5|gpt-6)/i.test(model.trim());
}

export async function callOpenAiJsonWithUsage<T>(
  system: string,
  userContent: VisionMessageContent[],
  options?: { model?: string; maxTokens?: number; reasoningEffort?: 'low' | 'medium' | 'high'; temperature?: number; schema?:Record<string,unknown> },
): Promise<{ parsed: T; usage: ReturnType<typeof extractChatCompletionUsage> }> {
  const apiKey = requireOpenAiApiKey();
  trackApiCall("openai");
  const model =
    options?.model ??
    process.env.OPENAI_VISION_MODEL ??
    process.env.OPENAI_CATEGORY_CLASSIFIER_MODEL ??
    "gpt-5.4-mini";

  const requestBody: Record<string, unknown> = {
    model,
    response_format: options?.schema ? {type:"json_schema",json_schema:{name:"professor_plan",strict:true,schema:options.schema}} : { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: userContent },
    ],
  };

  if (supportsReasoningEffortNone(model)) {
    requestBody.reasoning_effort = options?.reasoningEffort ?? "none";
    requestBody.max_completion_tokens = options?.maxTokens ?? 1200;
  } else {
    requestBody.max_tokens = options?.maxTokens ?? 1200;
    requestBody.temperature = options?.temperature ?? 0.2;
  }

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(
      parseInt(process.env.OPENAI_REQUEST_TIMEOUT_MS ?? "60000", 10),
    ),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`OpenAI request failed: ${err}`);
  }

  const data = await response.json();
  if (options?.schema && data.choices?.[0]?.finish_reason === "length")
    throw new Error("OpenAI completion reached its token limit");
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned empty content");
  return { parsed: JSON.parse(content) as T, usage: extractChatCompletionUsage(data) };
}

export async function callOpenAiJson<T>(
  system: string,
  userContent: VisionMessageContent[],
  options?: { model?: string; maxTokens?: number; reasoningEffort?: 'low' | 'medium'; temperature?: number },
): Promise<T> {
  const { parsed } = await callOpenAiJsonWithUsage<T>(system, userContent, options);
  return parsed;
}
