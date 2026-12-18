export type MagicNewsCommander = {
  name: string;
  colors: string;
  href: string;
  imageUrl: string | null;
  /** Every face, so a partner pair is not drawn as one commander twice. */
  imageUrls?: string[];
  /** Share of entries that made a top cut. 0.26 means 26%. */
  conversionRate: number;
  topCuts: number;
  entries: number;
  metaShare: number;
};

export type MagicNewsDrop = {
  name: string;
  code: string;
  releasedAt: string;
  kind: string;
};

export type SecretLairDrop = {
  releasedAt: string;
  names: string[];
};

export type StandardSet = {
  name: string;
  rotates: string;
};

/** Which reusable illustration a story uses when it has no fitting card image. */
export type MagicNewsStoryKind =
  | "announcement"
  | "arena"
  | "tournament"
  | "product"
  | "crossover"
  | "store";

export type MagicNewsStory = {
  title: string;
  summary: string;
  bullets: string[];
  source: string;
  sourceUrl: string;
  published: string;
  imageUrl: string | null;
  /** Set when the digest is written. The page does not guess this from the headline. */
  kind?: MagicNewsStoryKind;
};

export type MagicNewsBriefing = {
  dateLabel: string;
  lede: string;
  stories: MagicNewsStory[];
};

/** An unconfirmed claim that still names the page it was read on. */
export type MagicNewsRumor = {
  claim: string;
  detail: string;
  source: string;
  sourceUrl: string;
};

/** A finished poster. The words are drawn by us, not by the image model. */
export type MagicNewsPoster = {
  id: "release" | "secret-lair" | "story";
  imageUrl: string;
  headline: string;
  width: number;
  height: number;
  /** When the release picture was painted. It can sit for a few days. */
  paintedAt?: string;
  /** The sets in that picture. A new set list paints it again. */
  sourceKey?: string;
};

export type WizardsHeadline = {
  title: string;
  sourceUrl: string;
  publishedAt: string;
};

export type WizardsSignalType =
  | "ban" | "unban" | "restriction" | "unrestriction"
  | "game_changer_added" | "game_changer_removed"
  | "reprint" | "rules_update" | "card_news";

/** Facts from a fetched Wizards article. Pricing direction is a hypothesis for manual review. */
export type WizardsSignal = WizardsHeadline & {
  id: string;
  verifiedAt: string;
  effectiveAt?: string;
  type: WizardsSignalType;
  cardName: string;
  oracleId: string;
  format: string;
  fact: string;
  direction: "up" | "down" | "uncertain";
  rationale: string;
  uncertainty: string;
};

export type MagicNewsDigest = {
  /** Internal cron handoff, never serialized into the public digest. */
  wizardsSignals?: WizardsSignal[];
  updatedAt: string;
  briefing: MagicNewsBriefing | null;
  commanders: MagicNewsCommander[];
  commanderWindow: string;
  /** Which EDHTop16 ranking produced `commanders`. Missing on digests stored before the top-cut list. */
  commanderSource?: string;
  releases: MagicNewsDrop[];
  secretLairs: SecretLairDrop[];
  standard: StandardSet[];
  nextRotation: string | null;
  rumors?: MagicNewsRumor[];
  posters?: MagicNewsPoster[];
  errors: string[];
};
