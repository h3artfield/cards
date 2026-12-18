"use client";

import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { CommanderPickerV1, type CommanderPickResultV1 } from "@/components/professor/CommanderPickerV1";
import { CustomerDeckNavV1 } from "@/components/professor/CustomerDeckNavV1";
import { ProfessorDeckBracketPanel } from "@/components/professor/ProfessorDeckBracketPanel";
import { ProfessorMtgPageShell } from "@/components/professor/ProfessorMtgPageShell";
import { RequireCustomerForDeckBuild } from "@/components/store-inventory/RequireCustomerForDeckBuild";
import { bracketImport } from "@/lib/professor-deck-editor/bracket-import";
import type { EditableDeckV1 } from "@/lib/professor-deck-editor/types-v1";

function CheckDeck({ slug, deckId }: { slug: string; deckId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [chosen, pick] = useState<CommanderPickResultV1 | null>(null);
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [submitted, submit] = useState(false);
  const [exhibition, declare] = useState(false);
  const [saved, setSaved] = useState<EditableDeckV1 | null>(null);
  const list = useMemo(() => bracketImport(text, chosen?.name), [text, chosen]);
  const path = "/s/" + encodeURIComponent(slug) + "/decks";
  const endpoint = "/api/store/" + encodeURIComponent(slug) + "/professor/deck-editor";
  useEffect(() => {
    if (!deckId) return;
    const controller = new AbortController();
    fetch(endpoint + "?deckId=" + encodeURIComponent(deckId), { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.deck) throw new Error();
        if (!controller.signal.aborted) setSaved(data.deck);
      }).catch(() => {
        if (!controller.signal.aborted) warn("Could not open this deck. Check the selected store and account.");
      });
    return () => controller.abort();
  }, [deckId, endpoint]);

  async function save() {
    if (busy || list.error) return;
    wait(true);
    warn("");
    try {
      const res = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commanderName: list.commander, decklist: list.decklist }),
      });
      const body = await res.json();
      if (!res.ok || !body.deck?.deckId) throw new Error(body.error || "Could not save the list.");
      router.push(path + "/" + encodeURIComponent(body.deck.deckId) + "?workshop=1");
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not save the list.");
      wait(false);
    }
  }
  const commander = saved?.commander.name || list.commander;
  const partner = saved?.partner?.name || list.partner;
  const result = submitted || !!saved;
  return (
    <ProfessorMtgPageShell>
      <div className="brx-page">
        <CustomerDeckNavV1 slug={slug} hideMark />
        <div className="brx-heading"><small>Commander · The Professor</small>
          <h1>{result ? saved?.deckName || [commander, partner].filter(Boolean).join(" & ") : "Check bracket"}</h1>
          {!result && !deckId && <p>See where your deck fits and which cards shaped the call. Check a text list before saving it.</p>}
        </div>
        {error && <p role="alert" className="brx-note">{error}</p>}
        {deckId && !saved && !error && <p role="status">Opening your deck…</p>}
        {!deckId && !submitted && (
          <form className="brx-form" onSubmit={(event) => {
            event.preventDefault();
            warn(list.error);
            if (!list.error) submit(true);
          }}>
            <div className="brx-row">
              <label htmlFor="check-text">Deck list</label>
              <label className="brx-file">Upload text file
                <input type="file" accept=".txt,.dek,.dec,text/plain" disabled={busy}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    wait(true);
                    try {
                      if (f.size > 100000) throw new Error();
                      const raw = await f.text();
                      if (!raw.trim() || raw.includes("\0") || raw.trim().startsWith("<")) throw new Error();
                      pick(null);
                      setText(raw);
                      warn("");
                    } catch {
                      warn("Choose a plain text export up to 100 KB.");
                    } finally { wait(false); }
                  }} />
              </label>
            </div>
            <textarea id="check-text" spellCheck={false} rows={7} maxLength={100000} disabled={busy}
              value={text} placeholder={"Commander\n1 Fynn, the Fangbearer\n\nDeck\n1 Sol Ring\n1 Command Tower"}
              onChange={(e) => { setText(e.target.value); warn(""); }} />
            <p>One card per line. Include quantities for basic lands. Sideboards and maybeboards are excluded.</p>
            {list.fromList ? <p>Commander · <strong>{commander}</strong> · from your list</p> : <>
              <label htmlFor="check-leader">Commander</label>
              <CommanderPickerV1 slug={slug} inputId="check-leader" value={chosen}
                onChange={(next) => { pick(next); warn(""); }} />
            </>}
            {partner && <p>Partner · {partner}</p>}
            <label className="brx-declare"><input type="checkbox" checked={exhibition} onChange={(e) => declare(e.target.checked)} />
              I built for theme first and want to check Exhibition (B1).</label>
            <div className="brx-row">
              <p aria-live="polite">{list.count} / 100 cards · {list.count === 100 ? "Full count" : "Partial lists get a provisional result"}</p>
              <button type="submit" className="brx-action" disabled={busy}>Check bracket →</button>
            </div>
            <div className="brx-import">
              <span>Save a linked deck and check it</span>
              <Link href={path + "/import-moxfield?check=1"}>Moxfield ↗</Link>
              <Link href={path + "/import-deckcheck?check=1"}>DeckCheck ↗</Link>
            </div>
          </form>
        )}
        {result && (
          <>
            <ProfessorDeckBracketPanel stamp={saved?{query:"deckId="+encodeURIComponent(saved.deckId),revision:saved.revision}:undefined} storeSlug={slug} commanderName={commander} partnerName={partner}
              declared={exhibition ? 1 : undefined} requestedBracket={saved?.bracket}
              cards={saved ? saved.cards.filter((c) => c.board === "mainboard").map(({ name, copies }) => ({ name, copies })) : list.cards} />
            <div className="brx-row brx-bottom">
              {saved ? <Link className="brx-action" href={path + "/" + encodeURIComponent(deckId) + "?workshop=1"}>Open workshop →</Link> :
                <>
                  <button disabled={busy} onClick={() => { submit(false); warn(""); }}>← Edit list</button>
                  <button className="brx-action" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save and open workshop →"}</button>
                </>}
            </div>
          </>
        )}
        <div className="brx-row brx-bottom">
          <Link href={path}>← My decks</Link>
          {deckId && <Link href={path + "/check-bracket"}>Check another list</Link>}
        </div>
      </div>
    </ProfessorMtgPageShell>
  );
}

function Entry() {
  const { slug } = useParams<{ slug: string }>();
  const deckId = useSearchParams().get("deckId") || "";
  const path = "/s/" + encodeURIComponent(slug) + "/decks/check-bracket" + (deckId ? "?deckId=" + encodeURIComponent(deckId) : "");
  return <RequireCustomerForDeckBuild slug={slug} returnPath={path}>
    <CheckDeck key={path} slug={slug} deckId={deckId} />
  </RequireCustomerForDeckBuild>;
}

export default function BracketCheckPage() {
  return <Suspense fallback={<p>Opening bracket check…</p>}><Entry /></Suspense>;
}
