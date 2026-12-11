/** What we tell the planner. It looks at the card and writes the painter's brief. */
export const CHRISTMAS_PLAN =
  "Look at this Magic card art. Write a painting brief for a new illustration of the same creature as a Christmas myth. Invent one bold idea that could only belong to this animal, taken from what is already in the picture. Describe the light, the color, and the change in the creature's own body or magic. One mood. Write the brief as instructions to a painter, in under 90 words. Return only those instructions.";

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
