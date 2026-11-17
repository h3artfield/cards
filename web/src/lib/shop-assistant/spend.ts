import { costMicroDollars, monthlyCapMicro, priceFor, type ModelPrice, type TokenUsage } from "./model-prices";
import type { AgentModel } from "./openai-tools";
import type { UsageStore } from "./usage-store";

/**
 * Money. Every model call the assistant makes is priced from the table in
 * `model-prices.ts` and added to the store's month. A model that is not in
 * the table is never called.
 */

export type SpendGate =
  | { ok: true; price: ModelPrice; spentMicro: number; capMicro: number }
  | { ok: false; reason: "no_price" | "cap_reached"; spentMicro: number; capMicro: number };

/** May this store make a call on this model right now? Checked before each turn. */
export async function checkSpend(input: {
  store: UsageStore;
  storeId: string;
  month: string;
  model: string;
  prices?: Record<string, ModelPrice>;
  capMicro?: number;
}): Promise<SpendGate> {
  const capMicro = input.capMicro ?? monthlyCapMicro();
  const spentMicro = await input.store.monthSpentMicro(input.storeId, input.month);
  const price = priceFor(input.model, input.prices);
  if (!price) return { ok: false, reason: "no_price", spentMicro, capMicro };
  if (spentMicro >= capMicro) return { ok: false, reason: "cap_reached", spentMicro, capMicro };
  return { ok: true, price, spentMicro, capMicro };
}

export type Meter = {
  /** The same model, with every call's tokens counted. */
  model: AgentModel;
  /** Add tokens from a call made some other way (the search box's chooser). */
  add(usage: TokenUsage): void;
  totalMicro(): number;
  calls(): number;
};

/**
 * Wraps a model so each call's usage is priced as it returns. A call that
 * fails after sending is not counted (the provider reports no usage for it).
 */
export function meter(model: AgentModel, price: ModelPrice): Meter {
  let micro = 0;
  let calls = 0;
  const add = (usage: TokenUsage) => {
    micro += costMicroDollars(price, usage);
    calls += 1;
  };
  return {
    model: async (request) => {
      const reply = await model(request);
      add(reply.usage ?? { inputTokens: 0, outputTokens: 0 });
      return reply;
    },
    add,
    totalMicro: () => micro,
    calls: () => calls,
  };
}

/** "$12.34" from millionths of a dollar. */
export function microToDollars(micro: number): string {
  return `$${(micro / 1_000_000).toFixed(2)}`;
}

/** The first day of the month after `month` ("2026-11" → "2026-12-01"). */
export function capResetsOn(month: string): string {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  const next = new Date(Date.UTC(year, mon, 1));
  return next.toISOString().slice(0, 10);
}
