export const QUEST_ART = "/quest-board/v4";

const LOOK: Record<string, { icon: string; paper: string; fill: string }> = {
  pokemon: { icon: "icon-pokemon", paper: "paper-rose", fill: "#dba3ac" },
  magic: { icon: "icon-magic", paper: "paper-amber", fill: "#e1b984" },
  standard: { icon: "icon-magic", paper: "paper-amber", fill: "#e1b984" },
  commander: { icon: "icon-commander", paper: "paper-blue", fill: "#aecbdf" },
  prerelease: { icon: "icon-special", paper: "paper-lavender", fill: "#c9aedc" },
  set_release: { icon: "icon-special", paper: "paper-lavender", fill: "#c9aedc" },
  lorcana: { icon: "icon-lorcana", paper: "paper-lavender", fill: "#c9aedc" },
  warhammer: { icon: "icon-flesh", paper: "paper-sage", fill: "#bed1a5" },
  riftbound: { icon: "icon-riftbound", paper: "paper-teal", fill: "#a9cebf" },
  "flesh-and-blood": { icon: "icon-flesh", paper: "paper-rose", fill: "#dba3ac" },
  other: { icon: "icon-other", paper: "paper-lavender", fill: "#c9aedc" },
};

const FALLBACK = { icon: "icon-other", paper: "paper-neutral", fill: "#dac4a0" };

/** Category id to the V4 paper and emblem. Unknown ids stay on the neutral notice. */
export function questArt(categoryId: string): { icon: string; paper: string; fill: string } {
  const row = LOOK[categoryId] ?? FALLBACK;
  return {
    icon: `${QUEST_ART}/${row.icon}.png`,
    paper: `${QUEST_ART}/${row.paper}.png`,
    fill: row.fill,
  };
}
