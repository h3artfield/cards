"use client";
import { BuildAround } from "./BuildAround";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {PlayerDraft} from "./PlayerDraft";
import { useState } from "react";
import { CommanderPickerV1 } from "./CommanderPickerV1";
import type { CommanderPickResultV1 } from "./CommanderPickerV1";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import "./new-deck.css";
import { ProfessorMtgPageShell } from "./ProfessorMtgPageShell";

/**
 * The fork in the road: have the Professor build a deck, or build one yourself.
 *
 * Until now the only way into the deck editor was to finish a Professor build,
 * which made "I already know what I want to play" an unsupported case. Both
 * paths land in the same editor and produce the same kind of deck; the
 * difference is only who chooses the 99.
 *
 * A pasted list is offered alongside the commander rather than as a separate
 * mode. The commander must still be chosen first — pasting alone is not enough
 * to start, so colour identity and the command zone are never left ambiguous.
 */
export function NewDeckApp({ slug }: { slug: string }) {
  const router = useRouter();

  const [commander, setCommander] = useState<CommanderPickResultV1 | null>(null);
  const [deckName, setDeckName] = useState("");
  const [mode,setMode] = useState<(typeof paths)[number][0]>("manual");
  const [question, ask] = useState("");
  const [decklist, setDecklist] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pasted = mode==="import"||mode==="manual"?decklist.trim():"";
  const canStart = Boolean(commander) || Boolean(pasted);

  async function start() {
    if (!canStart || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/professor/deck-editor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commanderName: commander?.name,
          deckName: deckName.trim() || undefined,
          decklist: pasted || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        deck?: { deckId: string };
        error?: string;
      } | null;

      if (!res.ok || !data?.deck) {
        setError(data?.error ?? "We could not start that deck. Please try again.");
        return;
      }
      if (pasted && question.trim())
        try {
          sessionStorage.setItem("deck-question:" + slug + ":" + data.deck.deckId, question.trim());
        } catch {}
      router.push(
        `/s/${encodeURIComponent(slug)}/decks/${encodeURIComponent(data.deck.deckId)}${pasted ? "?workshop=1" : ""}`,
      );
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const root = "/s/" + encodeURIComponent(slug);
  const importing = mode === "import";
  return (
    <ProfessorMtgPageShell>
      <div className="nd-wrap">
        <CustomerStoreNavV1 slug={slug} active="collection" />
        <main className="nd-main">
          <Link className="nd-back" href={root + "/decks"}><span aria-hidden>←</span> My decks</Link>
          <header className="nd-head">
            <h1>Start a deck</h1>
            <Link className="nd-utility" href={root + "/decks/check-bracket"}>
              <Mark kind="shield" />Check bracket
            </Link>
          </header>
          {mode!=="cards" && <PlayerDraft slug={slug} kind="start" disabled={busy} draft={{commander,deckName,decklist,question,mode}}
            resume={d=>{
              setCommander(d.commander);setDeckName(d.deckName);setDecklist(d.decklist);
              ask(d.question);setMode(d.mode);setError(null);
            }}/> }

          <div className="nd-layout">
            <div className="nd-choices" role="group" aria-label="How to start">
              {paths.map(([key,title,detail])=>(
                <button type="button" key={key} disabled={busy} aria-pressed={mode===key}
                  aria-controls="deck-start-form" onClick={()=>{
                    if(mode!==key&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
                      document.getElementById("deck-start-form")?.animate?.(
                        [{opacity:.65,translate:"0 5px"},{opacity:1,translate:"0 0"}],{duration:185,easing:"ease-out"});
                    setMode(key);setError(null);
                  }}>
                  <Mark kind={key} />
                  <span><strong>{title}</strong><small>{detail}</small></span>
                </button>
              ))}
            </div>
            <section className="nd-panel" data-path={mode} id="deck-start-form" aria-label={paths.find(p=>p[0]===mode)?.[1]}>
              <div hidden={mode!=="cards"}>
                <h2>Pick your core cards</h2>
                <p>Start with a favorite or a combo. The Professor can suggest commanders that fit.</p>
                <BuildAround slug={slug} inline />
              </div>
              {mode==="professor"&&<>
                <h2>Build with the Professor</h2>
                <p>Choose your commander, bracket and playstyle. The Professor builds the full 100 and explains how the deck wins.</p>
                <ul className="nd-includes">
                  <li>Card choices and key interactions</li>
                  <li>Mana curve and opening hands</li>
                  <li>Deck report and bracket check</li>
                </ul>
                <Link className="nd-go" href={root+"/inventory/professor"}>Set up my build <span aria-hidden>→</span></Link>
              </>}
              <div hidden={mode!=="manual"&&!importing}>
                <h2>{importing?"Bring in a deck list":"Choose a commander"}</h2>
                <p>{importing?"Select who leads the deck, then paste or upload your list.":"Start with your commander, or paste a list. If the list already names the commander, that card leads the deck and is not added twice."}</p>
                <div className="nd-field">
                  <label htmlFor="new-deck-commander">Commander</label>
                  <div className="nd-search">
                    <CommanderPickerV1 slug={slug} value={commander} inputId="new-deck-commander"
                      placeholder="Search or browse commanders"
                      onChange={picked=>{setCommander(picked);setError(null)}} />
                  </div>
                </div>
                <div className="nd-field">
                  <label htmlFor="new-deck-name">Deck name <span>Optional</span></label>
                  <input id="new-deck-name" type="text" value={deckName} maxLength={120}
                    placeholder={commander?.name || "Defaults to your commander’s name"}
                    onChange={e=>setDeckName(e.target.value)} />
                </div>
                {(importing||mode==="manual")&&<>
                  <div className="nd-field">
                    <label htmlFor="new-deck-paste">Deck list <span>{mode==="manual"?"Optional":""}</span></label>
                    <input type="file" aria-label="Upload deck list" accept=".txt,.dec,.dek,text/plain"
                      onChange={async e=>{
                        const f=e.target.files?.[0];
                        if(!f)return;
                        if(f.size>100000){setError("Upload a text list smaller than 100 KB.");return}
                        try{
                          const list=await f.text();
                          if(list.includes("\0")||list.trim().startsWith("<"))throw Error();
                          setDecklist(list);
                          setError(null);
                        }catch{setError("Choose a plain text export with one card per line.")}
                      }} />
                    <textarea id="new-deck-paste" value={decklist} rows={5} spellCheck={false}
                      placeholder={"1 Sol Ring\n1 Arcane Signet\n1 Command Tower"}
                      onChange={e=>setDecklist(e.target.value)} />
                  </div>
                  {importing&&<div className="nd-field">
                    <label htmlFor="deck-question">Ask the Professor <span>Optional</span></label>
                    <input id="deck-question" type="text" placeholder="How can I improve my opening turns?"
                      maxLength={1500} value={question} onChange={e=>ask(e.target.value)} />
                    <small>You can review and send your question in the workshop.</small>
                  </div>}
                </>}
                {error&&<p role="alert">{error}</p>}
                <button type="button" className="nd-go" disabled={busy} onClick={()=>{
                  if(!commander&&!pasted){document.getElementById("new-deck-commander")?.focus();return}
                  if(importing&&!pasted){document.getElementById("new-deck-paste")?.focus();return}
                  void start();
                }}>
                  {busy?"Starting…":!commander&&!pasted?"Find a commander":importing&&!pasted?"Paste a deck list":pasted?"Save and open workshop":"Create deck"} <span aria-hidden>→</span>
                </button>
                {importing&&<p className="nd-import">Import from <Link href={root+"/decks/import-moxfield"}>Moxfield</Link> or <Link href={root+"/decks/import-deckcheck"}>DeckCheck</Link></p>}
              </div>
            </section>
          </div>
        </main>
      </div>
    </ProfessorMtgPageShell>
  );
}

const paths=[
  ["manual","Build it myself","Pick a commander, or paste a list."],
  ["professor","Use the Professor","Get a complete 100-card deck."],
  ["cards","Build around cards","Choose your must-have cards first."],
  ["import","Import a deck","Upload, paste or tune an existing list."],
] as const;
const symbols={
  manual:"M4 5h10a2 2 0 0 1 2 2v13H4z M8 2h10a2 2 0 0 1 2 2v12 M7 13h6 M10 10v6",
  professor:"M10 4c0 5-3 8-8 8 5 0 8 3 8 8 0-5 3-8 8-8-5 0-8-3-8-8Z M19 2v5 M16.5 4.5h5 M19 17v4 M17 19h4",
  cards:"M8 8h8v13H8z M6 17 2 6l7-3 1 3 M18 17l4-11-7-3-1 3",
  import:"M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5",
  shield:"M12 2 3 6v5q1 7 9 11 8-4 9-11V6z M8 12l3 3 5-6",
};
function Mark({kind}:{kind:keyof typeof symbols}){
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={symbols[kind]}/></svg>
}
