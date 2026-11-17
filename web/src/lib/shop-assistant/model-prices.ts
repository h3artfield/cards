/**
 * What each model costs, for counting spend against the store's monthly cap.
 *
 * THIS TABLE SHIPS EMPTY ON PURPOSE. A model with no entry here cannot be
 * used by the assistant: it refuses, with a plain message, rather than run
 * uncounted. An entry is added only from the provider's own pricing page,
 * confirmed by the owner against his billing page, with the date it was
 * checked.
 */
export type ModelPrice = {
  /** US dollars per million input tokens. Cached input is counted at this full price. */
  inputPerMillion: number;
  /** US dollars per million output tokens. Reasoning tokens are output. */
  outputPerMillion: number;
  /** The day the price was checked, YYYY-MM-DD. */
  checked: string;
};

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5, checked: "2026-11-16" },
};

export function priceFor(model: string, table: Record<string, ModelPrice> = MODEL_PRICES): ModelPrice | null {
  const price = table[model.trim()];
  if (!price) return null;
  const ok =
    Number.isFinite(price.inputPerMillion) &&
    Number.isFinite(price.outputPerMillion) &&
    price.inputPerMillion > 0 &&
    price.outputPerMillion > 0;
  return ok ? price : null;
}

export type TokenUsage = { inputTokens: number; outputTokens: number };

/** Cost in millionths of a dollar, rounded up so the count never runs low. */
export function costMicroDollars(price: ModelPrice, usage: TokenUsage): number {
  const input = Math.max(0, usage.inputTokens) * price.inputPerMillion;
  const output = Math.max(0, usage.outputTokens) * price.outputPerMillion;
  return Math.ceil(input + output);
}

export const DEFAULT_MONTHLY_CAP_USD = 100;

/** The store-wide monthly cap, in millionths of a dollar. */
export function monthlyCapMicro(): number {
  const raw = Number.parseFloat(process.env.STAFF_AGENT_MONTHLY_CAP_USD ?? "");
  const dollars = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MONTHLY_CAP_USD;
  return Math.round(dollars * 1_000_000);
}
