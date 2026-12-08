export type MagicNewsCommander = {
  name: string;
  colors: string;
  href: string;
  imageUrl: string | null;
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

export type MagicNewsStory = {
  title: string;
  summary: string;
  bullets: string[];
  source: string;
  sourceUrl: string;
  published: string;
  imageUrl: string | null;
};

export type MagicNewsBriefing = {
  dateLabel: string;
  lede: string;
  stories: MagicNewsStory[];
};

export type MagicNewsDigest = {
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
  errors: string[];
};
