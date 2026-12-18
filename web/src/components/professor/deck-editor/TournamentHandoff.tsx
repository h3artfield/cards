"use client";
import { DeckTournament } from "../TopDeckEntry";
import { tournamentList } from "@/lib/professor-deck-editor/topdeck-export";
import type { Piece } from "@/lib/professor-deck-editor/workshop";

export function TournamentHandoff({
  slug,
  cards,
  ready,
  bracket,
  back,
}: {
  slug: string;
  cards: Piece[];
  ready: boolean;
  bracket: number | null;
  back: () => void;
}) {
  return (
    <section style={{ maxWidth: 490, margin: "18px auto" }}>
      <button className="pw-chip" type="button" onClick={back} style={{ marginBottom: 10 }}>
        ← Bracket
      </button>
      <DeckTournament slug={slug} prepared={{ list: ready ? tournamentList(cards) : null, bracket }} />
    </section>
  );
}
