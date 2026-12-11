function cardName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 120) || "this card";
}

/** A sand worm does not stay in the sand. The name is the idea. */
export function nameTurn(name: string): string | null {
  if (/sand\s*-?\s*worms?/i.test(name)) return "Put this creature in the water.";
  return null;
}

/** What we tell the planner, with the printed card name in front of it. */
export function plannerPlan(name: string): string {
  const card = cardName(name);
  return `This card is named "${card}". Look at its art. Write a painting brief for a new illustration of the same creature as a Christmas myth. The idea has to come from the card's name. Read the name as words and turn the place it names: a card called Sandworm goes in the water. Keep the creature recognizable. Describe the light, the color, and the change in its body or magic. One mood. Write the brief as instructions to a painter, in under 90 words, and use the creature's name. Return only those instructions.`;
}

const STANDING =
  "Paint a new Magic card illustration of this same creature as a Christmas myth. The idea has to come from the name. Keep the creature immediately recognizable. Invent one bold idea that could only belong to this animal, and compose the whole painting around that idea. Carry the season in the light, the color, and a change in the creature's own magic or body. Choose one mood and commit to it. Paint a finished illustration with designed shapes, a single focal point, and the richness of oil or gouache. Full-bleed portrait, 3:4, edge to edge. Return only the painting.";

/** The painter always hears the card's name, then the brief written for that picture. */
export function painterPrompt(name: string, planned: string | null): string {
  const card = cardName(name);
  const turn = nameTurn(card);
  const lead = turn ? `The card is named "${card}". ${turn}` : `The card is named "${card}".`;
  return planned ? `${lead} ${planned}` : `${lead} ${STANDING}`;
}

const FRAME = "Full-bleed portrait, 3:4, edge to edge. Return only the painting.";

/** Keep a planner reply that is a real brief, and lock the card frame onto it. */
export function paintingBrief(raw: string): string | null {
  const text = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < 40) return null;
  const clipped = text.length > 700 ? `${text.slice(0, 700).trim()}` : text;
  return `${clipped} ${FRAME}`;
}
