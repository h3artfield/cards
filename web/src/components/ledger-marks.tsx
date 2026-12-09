import type { ReactNode } from "react";

/** Placeholder line drawings for the Lodge ledger. The finished set replaces these. */

type MarkProps = { className?: string };

function Svg({ className, children }: MarkProps & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

export function LanternMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M32 6v6M24 12h16" />
      <path d="M22 18h20l4 22H18l4-22z" />
      <path d="M26 18c2 8 10 8 12 0" />
      <path d="M20 40h24l-2 8H22l-2-8z" />
      <path d="M28 48h8M32 48v6" />
    </Svg>
  );
}

export function LodgeMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M10 30 L32 12 L54 30" />
      <path d="M16 28v24h32V28" />
      <path d="M28 52V36h8v16" />
      <path d="M40 22h6v6" />
    </Svg>
  );
}

export function StoriesMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M32 8c-2 8-8 10-8 18a8 8 0 0 0 16 0c0-8-6-10-8-18z" />
      <path d="M24 44h16M28 50h8" />
    </Svg>
  );
}

export function CommandersMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M18 50l20-36M46 50L26 14" />
      <path d="M14 50h12M38 50h12" />
    </Svg>
  );
}

export function ReleasesMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M12 24l20-10 20 10-20 10-20-10z" />
      <path d="M12 24v16l20 10 20-10V24" />
      <path d="M32 34v16" />
    </Svg>
  );
}

export function LairMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <rect x="14" y="14" width="36" height="36" />
      <rect x="22" y="22" width="20" height="20" />
    </Svg>
  );
}

export function MagpieMark({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M10 36c10-2 16-10 18-20 6 8 14 12 22 10-8 4-12 12-10 20-8-4-18-6-30-10z" />
      <path d="M28 28l6 4" />
    </Svg>
  );
}

export function AnnouncementArt({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M14 28h8l16-8v24l-16-8h-8z" />
      <path d="M22 36v10M42 24c4 4 4 12 0 16" />
    </Svg>
  );
}

export function ArenaArt({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <rect x="8" y="14" width="48" height="32" rx="2" />
      <path d="M24 22h10v16H24z" />
      <path d="M28 54h8" />
    </Svg>
  );
}

export function TournamentArt({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M22 14h20v14a10 10 0 0 1-20 0V14z" />
      <path d="M22 20H14a8 8 0 0 0 8 10M42 20h8a8 8 0 0 1-8 10" />
      <path d="M32 38v8M24 52h16" />
    </Svg>
  );
}

export function ProductArt({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M12 28l20-8 20 8v20l-20 8-20-8V28z" />
      <path d="M12 28l20 8 20-8M32 36v20" />
    </Svg>
  );
}

export function CrossoverArt({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M32 8v48" />
      <path d="M32 16h16l-4 8 4 8H32" />
      <path d="M32 20H16l4 8-4 8h16" />
    </Svg>
  );
}

export function StoreArt({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M8 30 L32 10 L56 30" />
      <path d="M14 28v26h36V28" />
      <path d="M28 54V36h8v18" />
      <path d="M44 16h8v8h-4" />
      <path d="M46 16v-4" />
    </Svg>
  );
}

export function BellOutline({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M32 12a12 12 0 0 0-12 14v8l-4 6h32l-4-6v-8A12 12 0 0 0 32 12z" />
      <path d="M28 46a4 4 0 0 0 8 0" />
    </Svg>
  );
}

export function BellTick({ className }: MarkProps) {
  return (
    <Svg className={className}>
      <path d="M32 12a12 12 0 0 0-12 14v8l-4 6h32l-4-6v-8A12 12 0 0 0 32 12z" fill="currentColor" stroke="none" />
      <path d="M24 32l6 6 12-14" stroke="#2B1C10" strokeWidth="2.6" />
    </Svg>
  );
}

const KIND_ART = {
  announcement: AnnouncementArt,
  arena: ArenaArt,
  tournament: TournamentArt,
  product: ProductArt,
  crossover: CrossoverArt,
  store: StoreArt,
} as const;

export function KindArt({ kind, className }: { kind: keyof typeof KIND_ART; className?: string }) {
  const Art = KIND_ART[kind];
  return <Art className={className} />;
}
