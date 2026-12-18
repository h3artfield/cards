// The reviewer supplies one row per distinct source and effect. Multiplication,
// aggregation and life arithmetic stay here. No guessed board or default 40.
const kinds = ["combat", "commanderCombat", "noncombat", "loss", "gain"] as const;
type Kind = (typeof kinds)[number];
const value = { type: "integer" };
const label = { type: "string" };
const row = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const schema = row({
  reply: {
    type: "string",
    description:
      "Explain the ruling, choices, corrections and trigger order. Do not repeat the computed ledger. For ambiguity ask a specific question.",
  },
  players: {
    type: "array",
    items: label,
    description: "Seat labels in order, You first, then each opponent separately. Include zero changes.",
  },
  starts: {
    type: "array",
    items: { type: ["integer", "null"] },
    description: "Starting life per player in seat order, null when unstated.",
  },
  scenarios: {
    type: "array",
    items: row({
      title: label,
      resolveFirst: {
        type:"array",items:label,
        description:"For simultaneous triggers YOU control whose order matters, list the trigger groups in desired RESOLUTION order, first to last. Use [] if irrelevant."
      },
      events: {
        type: "array",
        items: row({
          source: { type: "string", description: "Card name or token group, not a running total." },
          kind: { type: "string", enum: kinds },
          each: {
            type: "integer",
            description:
              "Life points per single effect or single attacker hit after applicable bonuses and prevention. Do NOT multiply by count.",
          },
          counts: {
            type: "array",
            items: value,
            description:
              "How many times this event affects each seat. A group of two attackers hitting each of three opponents is [0,2,2,2].",
          },
        }),
      },
    }),
  },
});

const instructions = [
  "Use this schema only for the current life or damage calculation. Reconstruct the latest board from player messages, correcting earlier mistakes. Do not trust numbers or conclusions in earlier assistant answers. Respect changed conditions.",
  "If an essential assumption is missing and no clear conditional calculation is possible, or no ledger is relevant, answer normally in reply and return three empty arrays. Do not invent blockers, totals, life or cards.",
  "For a calculation, give all players including yourself and each opponent separately. Use one scenario per requested alternative, each starting from the same supplied initial totals. Events are the FULL scenario, not changes relative to another scenario.",
  "Use only the attackers the player explicitly declares. Do not add an alternative where idle creatures attack. When two simultaneous triggers create creatures and count attackers on resolution, ordering matters. For maximum power resolve the token creation BEFORE counting attacking creatures. Fill resolveFirst in the order of RESOLUTION. The app will reverse it for stack placement. DO NOT mention top, bottom, above, below, or stack placement in the explanation. Explain what changes if resolution order is reversed.",
  "Cover the requested interval. Unless asked only about triggers, carry unblocked attackers through combat damage and include every affected player's life change. List life gain separately from opponents losing life. Non-damage drains are loss. Never count commander combat again as combat or life loss. Include only damage actually dealt to players after blockers, trample, replacement and prevention. Infect damage does not cause life loss.",
  "Attack triggers resolve DURING combat before combat damage. Do not call this 'before combat'. Count attacks only for declared attackers. Creatures put onto the battlefield attacking can deal combat damage and be counted by resolving effects, but do not trigger 'attacks'. Additional triggers do NOT multiply token stats, damage or trigger recipients. If a trigger says 'it gets', only its own triggering creature gets that bonus, once per resolution. Use the token's printed stats unless a qualifying effect changes them.",
  "For each source supply the final amount for ONE hit in each and separate counts for every seat, including zeros. Group identical tokens. Use separate rows only if amounts or effects differ. Never include subtotals, overlapping seat groups or aggregate rows. Choose legal targets and apply only events before the game ends.",
  "reply is the short rules explanation, with relevant power, creature count and order but no player totals. The app prints the totals and breakdown. Answer corrections directly. Never put rules explanations inside labels.",
].join(" ");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const cleanLabel = (value: unknown): value is string =>
  typeof value === "string" &&
  !!value.trim() &&
  value.length <= 100 &&
  !/[\u0000-\u001f<>]|https?:\/\//i.test(value);
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000;
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
const typeLabel: Record<Kind, string> = {
  combat: "combat",
  commanderCombat: "commander combat",
  noncombat: "noncombat damage",
  loss: "life loss",
  gain: "life gain",
};
const incomplete =
  "I couldn’t reconcile the combat events for each player. Please confirm who attacked whom, the blockers and any effects on damage.";

function render(parsed: unknown): string | undefined {
  if (!isRecord(parsed) || !Array.isArray(parsed.scenarios) || !parsed.scenarios.length) return undefined;
  const { players, starts, scenarios, reply } = parsed;
  if (
    !Array.isArray(players) ||
    players.length < 2 ||
    players.length > 8 ||
    !players.every(cleanLabel) ||
    new Set(players.map((s) => s.trim().toLowerCase())).size !== players.length ||
    !Array.isArray(starts) ||
    starts.length !== players.length ||
    !starts.every((v) => v === null || integer(v)) ||
    scenarios.length > 3 ||
    typeof reply !== "string" ||
    !reply.trim() ||
    /https?:\/\/|[<>]/i.test(reply)
  )
    return incomplete;
  const panels: string[] = [];
  for (const scenario of scenarios) {
    if (
      !isRecord(scenario) ||
      !cleanLabel(scenario.title) ||
      !Array.isArray(scenario.events) ||
      scenario.events.length > 40
    )
      return incomplete;
    const changes = players.map(() => 0);
    const detail: string[] = [];
    if(scenario.resolveFirst!=null){
      const order=scenario.resolveFirst;
      if(!Array.isArray(order)||order.length>12||!order.every(cleanLabel))return incomplete;
      if(order.length>1){
        detail.push("Stack from bottom to top · "+[...order].reverse().join(" → "));
        detail.push("Resolve first to last · "+order.join(" → "));
      }
    }
    const seen = new Set<string>();
    for (const event of scenario.events) {
      if (
        !isRecord(event) ||
        !cleanLabel(event.source) ||
        !kinds.includes(event.kind as Kind) ||
        !integer(event.each) ||
        event.each <= 0 ||
        !Array.isArray(event.counts) ||
        event.counts.length !== players.length ||
        !event.counts.every((n) => integer(n) && n >= 0) ||
        !event.counts.some((n) => n > 0)
      )
        return incomplete;
      const kind = event.kind as Kind;
      const source = event.source.trim();
      const normalizedKind = kind === "commanderCombat" ? "combat" : kind;
      const key = JSON.stringify([source.toLowerCase(), normalizedKind, event.each, event.counts]);
      if (seen.has(key)) return incomplete;
      seen.add(key);
      const byCount = new Map<number, string[]>();
      for (const [i, count] of event.counts.entries()) {
        if (!count) continue;
        changes[i] += count * event.each * (kind === "gain" ? 1 : -1);
        byCount.set(count, [...(byCount.get(count) ?? []), players[i].trim()]);
      }
      for (const [count, seats] of byCount) {
        const amount = signed(count * event.each * (kind === "gain" ? 1 : -1));
        const multiply = count === 1 ? "" : " (" + count + " × " + event.each + ")";
        detail.push(
          "• " +
            source +
            " · " +
            typeLabel[kind] +
            " · " +
            seats.join(", ") +
            " " +
            amount +
            (seats.length > 1 ? " each" : "") +
            multiply,
        );
      }
    }
    const lines = players.map((seat, i) => {
      const before = starts[i],
        change = changes[i];
      const result =
        before == null
          ? change
            ? signed(change) + " life"
            : "unchanged"
          : before + " → " + (before + change);
      return seat.trim() + "  " + result;
    });
    panels.push([scenario.title.trim(), lines.join("   ·   "), ...detail].join("\n"));
  }
  const output = [...panels, reply.trim()].join("\n\n");
  return output.length <= 3600 ? output : incomplete;
}

export function combatLedgerFor(question: string, history: string[]) {
  const combat =
    /\b(?:combat|attacks?|attackers?|attacking|attacked|blocks?|blockers?|blocked|blocking|unblocked|swings?|swinging|trample|lifelink|double strike|first strike)\b/i;
  const totals =
    /\b(?:life|damage|totals?|how much|hit(?:s)?|gain(?:s)?|los(?:e|es|t)|numbers?|lethal|math|hp|drain|end up|through)\b/i;
  const follow =
    /\b(?:instead|what (?:about|if)|how (?:about|does)|again|that|those|still|also|actually|wait|sure|forgot|recount|correction|same|now|missed|change|recalculate)\b/i;
  const recent = history.slice(-4).join(" ");
  const direct = combat.test(question) && totals.test(question);
  const continuation =
    combat.test(recent) && (totals.test(question) || (follow.test(question) && totals.test(recent)));
  if (!direct && !continuation) return;
  return { schema, instructions, render };
}
