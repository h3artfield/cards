/** The first matching front-face type is the label. Filters also include
 * secondary types and the other face. Never read subtypes as card types. */
export const BINDER_TYPES = [
  "Commander",
  "Creature",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
  "Planeswalker",
  "Land",
  "Battle",
  "Token",
  "Kindred",
  "Emblem",
  "Dungeon",
  "Plane",
  "Phenomenon",
  "Scheme",
  "Vanguard",
  "Conspiracy",
  "Other",
  "Unknown",
] as const;
export type BinderType = (typeof BINDER_TYPES)[number];
export type BinderTypeInfo = { typeLine?: string; canBeCommander?: boolean };

const priority = [
  "Token",
  "Emblem",
  ...BINDER_TYPES.filter((type) => !["Commander", "Token", "Emblem", "Other", "Unknown"].includes(type)),
] as const;

function faceTypes(face: string) {
  const head = face.split(/\s*[—–]\s*|\s+-\s+/, 1)[0];
  return new Set(
    head
      .toLowerCase()
      .replace(/\btribal\b/g, "kindred")
      .split(/\s+/),
  );
}

export function binderTypes({ typeLine, canBeCommander }: BinderTypeInfo): BinderType[] {
  const line = typeLine?.trim();
  const result = new Set<BinderType>();
  if (canBeCommander) result.add("Commander");
  if (line) {
    for (const face of line.split("//")) {
      const words = faceTypes(face.trim());
      for (const type of priority) {
        if (words.has(type.toLowerCase())) result.add(type);
      }
    }
  }
  return result.size ? [...result] : [line ? "Other" : "Unknown"];
}

export function matchesBinderType(info: BinderTypeInfo, selected?: readonly string[]) {
  if (!selected?.length) return true;
  const all = binderTypes(info);
  return selected.some((type) => all.some((t) => t.toLowerCase() === type.toLowerCase()));
}

export function compareBinderType(a: BinderType, b: BinderType) {
  return BINDER_TYPES.indexOf(a) - BINDER_TYPES.indexOf(b);
}
