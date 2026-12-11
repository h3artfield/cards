function cardName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 120) || "this card";
}

/** What we ask the planner. It looks at the card and answers with a painting brief. */
export function plannerPlan(name: string): string {
  const card = cardName(name);
  return `This card is named "${card}". Look at the picture. How would you turn this image into a Christmas theme that is creative and funny, while staying true to the card's identity? Keep the creature recognizable as this card. Write the answer as painting instructions: one joke or idea that already belongs to this picture, the light, the color, and what changes. Under 90 words. Return only those instructions.`;
}

const STANDING =
  "Paint a new illustration of this same card as a creative, funny Christmas theme. Stay true to the card's identity and keep the creature recognizable. Invent one joke or idea that already belongs to this picture, and compose the painting around it. Carry the season in the light and the color. Choose one mood and commit to it. Paint a finished illustration with designed shapes, a single focal point, and the richness of oil or gouache. Full-bleed portrait, 3:4, edge to edge. Return only the painting.";

/** The painter hears the card's name, then the brief written for that picture. */
export function painterPrompt(name: string, planned: string | null): string {
  const card = cardName(name);
  const lead = `The card is named "${card}". Stay true to that identity.`;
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
