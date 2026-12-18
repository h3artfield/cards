export const intents = ["buy", "sell", "score", "improve", "matchup", "map", "ask"] as const;
export type DeckIntent = (typeof intents)[number];
export function deckIntent(text: string, model?: unknown): DeckIntent {
  const t = text.toLowerCase().replace(/[’]/g, "'").trim();
  if (
    /\b(?:don't|do not|never|avoid|without|not looking to|no more)\b.{0,20}\b(?:sell|buy|order|trade|purchase)\w*/.test(
      t,
    )
  )
    return "ask";
  if(/how many|how much damage/.test(t)&&/tremors|purphoros|instigator|roastmaster/.test(t))return "ask";
  const buy = /\b(?:buy|purchase|shop for|order|add to cart)\b/.test(t);
  const sell = /\b(?:sell|trade in|trade-in|cash out|buyback)\b/.test(t);
  if (buy && sell) return "ask";
  if (
    /^((please|can i|i want to) )?(sell|trade in|buy|purchase)( it| this| my deck| the deck| this deck| the missing cards)?[.!?]*$/.test(
      t,
    )
  )
    return sell ? "sell" : "buy";
  if (typeof model === "string" && intents.some((i) => model === i) && model !== "ask")
    return model as DeckIntent;
  if (/\b(matchups?|against|pod|opponent|win condition|how (do|can) i win)\b/.test(t)) return "matchup";
  if (/\b(map|visualize|walk me through|animation|replay)\b/.test(t)) return "map";
  if (/\b(improve|tune|upgrade|optimi[sz]e|sharpen|make .*better|strengthen)\b/.test(t)) return "improve";
  if (/\b(score|rate|grade|evaluate|assess|review)\b/.test(t)) return "score";
  if (sell) return "sell";
  if (buy) return "buy";
  return "ask";
}
