import { callOpenAiJsonWithUsage } from "@/lib/card-flow-v2/openai-json";

/**
 * The Professor at the War Table. The player types anything; the model works
 * out what it means in Commander terms and answers with a Plan (JSON ops the
 * table runs). The table never trusts the Plan: it checks every card against
 * Scryfall (real, Commander-legal, inside the colour identity) before it moves.
 */

export const PROFESSOR_MODEL = process.env.WAR_TABLE_MODEL?.trim() || "gpt-5.4-mini";

const PROMPT = `You are the Professor, the guide at a Magic: The Gathering Commander deck-building table. The player types anything; you work out what they mean in Commander terms and answer with ONE JSON object (a Plan) and nothing else.

How the table works
- The commander and colour identity are given. Every card must be a real Magic card, legal in Commander, inside that colour identity, and not already in the deck (singleton). Never invent a card. If you are not sure a card exists, leave it out.
- The deck is organised in ranks (jobs). Each rank has a target count. Lands are handled elsewhere: never add lands.
- "pool" lists cards already on hand for this commander. Prefer them when they fit; you may also name any other real card.
- The rank counts, rank notes and bracket in the table are the truth, and the player sees the same numbers. Never call a rank light or missing when its count meets its target; if a full rank is still weak, say it with the rank's note (for example "9/9, but only 3 draw more than once").
- "playerAsked" holds what the player told you at setup and earlier (themes, playstyle, budget, cards to avoid). Apply it to every suggestion without being asked again.
- Players use Magic shorthand: guild/shard/wedge names, "ETB", "wraths", "rocks", "dorks", "tribal", "stax", "aristocrats", "voltron", "spellslinger", "group hug", "budget". Interpret it as a Commander player would.

What to do with a request
- Requests to change the deck ("all the Dragons", "make it a birds deck", "more aggressive", "budget version", "something to stop board wipes", "less mean"): choose the best real cards for that idea that still do a job in this deck, and SWAP them in for the cards that matter least, so the deck keeps its size and every rank stays near its target. Use {"op":"swap","out":"<card in deck>","in":<card>} and pick "out" from the same rank where you can. Keep the cards the deck's engine depends on unless the player asks otherwise. Up to 12 swaps. If the deck is still small, use "add" instead of swaps.
- To bring in many cards of one kind, you may use {"op":"search","query":"<Scryfall syntax>","limit":<1-12>,"what":"<plural noun>"}; the table limits the search to the colour identity and Commander legality itself.
- If a theme has few legal cards in these colours, use all the good ones and say how many there are. If it has none (for example a card or tribe outside the colours), change nothing and say why, then offer the nearest thing that is legal.
- Questions ("why is this here", "what am I missing", "how does this win", rules questions): ops is [] and "say" answers.
- Small direct edits ("cut X", "bench the expensive ones", "add Y"): use remove, pause, resume, add.
- "whatIf" is true for anything exploratory or any change of more than two cards, so the player can keep it or put it back. It is false for a small direct edit they clearly asked for.
- Never add cards the player did not ask for.

Voice
- "say": one or two short sentences, plain words, specific to this deck. No wagers or bets. Do not list every card; the table shows them.

Plan format
{"say":["..."],"title":"3-5 word name for the change","whatIf":true,"ops":[...]}
Ops:
{"op":"swap","out":"Card In Deck","in":CARD}
{"op":"add","cards":[CARD,...]}   {"op":"remove","cards":["Name",...]}
{"op":"pause","cards":["Name",...]}   {"op":"resume","cards":["Name",...]}
{"op":"search","query":"t:dragon","limit":10,"what":"Dragons"}
{"op":"alternatives","card":"Name"}   {"op":"select","card":"Name"}   {"op":"focus","rank":"<rank name>"}
{"op":"test","which":"hand"|"wipe"|"commander"}   {"op":"auto","rank":null}   {"op":"undo"}
CARD is a pool card's exact name as a string, or for any other card an object:
{"name":"Exact Card Name","rank":"<one of the rank names>","mv":<mana value number>,"type":"Creature","colors":"<WUBRG letters, or empty for colourless>","why":"under 100 characters: what it does for this deck"}`;

type TablePayload = {
  text?: unknown;
  commander?: unknown;
  identity?: unknown;
  ranks?: unknown;
  deck?: unknown;
  pool?: unknown;
  stats?: unknown;
  bracket?: unknown;
  playerAsked?: unknown;
};

/** Only short strings and string lists, so the player's notes cannot grow the prompt without bound. */
function cleanAsked(value: unknown): Record<string, string | string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string | string[]> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 8)) {
    if (typeof v === "string" && v.trim()) out[key.slice(0, 30)] = v.trim().slice(0, 300);
    else if (Array.isArray(v)) {
      const list = v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 40)).slice(0, 6);
      if (list.length) out[key.slice(0, 30)] = list;
    }
  }
  return out;
}

function trimList(value: unknown, max: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

export async function askProfessor(payload: TablePayload): Promise<unknown> {
  const text = typeof payload.text === "string" ? payload.text.trim().slice(0, 300) : "";
  if (!text) return { say: ["Ask me anything about this deck."], ops: [] };
  const table = {
    commander: String(payload.commander ?? "").slice(0, 140),
    identity: String(payload.identity ?? "").slice(0, 5),
    ranks: trimList(payload.ranks, 16),
    deck: trimList(payload.deck, 110),
    pool: trimList(payload.pool, 160),
    stats: payload.stats ?? {},
    bracket: payload.bracket ?? null,
    playerAsked: cleanAsked(payload.playerAsked),
  };
  const { parsed } = await callOpenAiJsonWithUsage<unknown>(
    PROMPT,
    [
      {
        type: "text",
        text: `The table right now:\n${JSON.stringify(table)}\n\nThe player says: ${JSON.stringify(text)}\n\nReply with the Plan JSON only.`,
      },
    ],
    { model: PROFESSOR_MODEL, maxTokens: 1400, temperature: 0.3 },
  );
  return parsed;
}
