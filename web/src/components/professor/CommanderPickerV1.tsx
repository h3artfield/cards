"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_PROFESSOR_COMMANDER_SORT_V1,
  PROFESSOR_COMMANDER_SORT_OPTIONS_V1,
  sortProfessorCommanderResultsV1,
  type ProfessorCommanderSortIdV1,
} from "@/lib/deck-synthesis/professor-commander-picker-sort-v1";

export type CommanderPickResultV1 = {
  slug: string;
  name: string;
  typeLine?: string;
  printedStats?: string;
  rank?: number;
  colorIdentity?: string[];
};

/**
 * Choosing a commander.
 *
 * Shared by the Professor's setup screen and the by-hand deck flow, because a
 * picker is exactly the kind of thing that gets fixed once and then stays
 * broken in the copy. This one has already been through that: it browses the
 * full commander-eligible catalog rather than the EDHREC popularity list, which
 * is what had been hiding some 2,800 legal commanders, and it sorts A–Z by
 * default so browsing works before you know what you are looking for.
 *
 * The empty query is a deliberate state, not an idle one — clicking the box
 * shows the browse list, since a player who cannot yet name a commander is the
 * one who most needs to see some.
 */
export function CommanderPickerV1({
  slug,
  value,
  onChange,
  inputId = "commander-search",
  placeholder = "Search by name or type…",
}: {
  slug: string;
  value: CommanderPickResultV1 | null;
  onChange: (commander: CommanderPickResultV1 | null) => void;
  inputId?: string;
  placeholder?: string;
}) {
  const searchApi = `/api/store/${slug}/deck-builder/commanders/search`;

  // What the box shows is the typed text if there is any, and the selected
  // commander's name otherwise. Keeping the typing separate from the selection
  // means a commander chosen elsewhere — inferred from a pasted list, say, or
  // restored from an inventory pile — appears here without an effect to copy it
  // across, and without overwriting a search someone is halfway through.
  const [typed, setTyped] = useState<string | null>(null);
  const [response, setResponse] = useState<{key:string; rows:CommanderPickResultV1[]; total?:number; failed?:boolean}>();
  const [sort, setSort] = useState<ProfessorCommanderSortIdV1>(
    DEFAULT_PROFESSOR_COMMANDER_SORT_V1,
  );
  const [listOpen, setListOpen] = useState(false);

  // Adjusting state during render rather than in an effect, which is React's
  // own recommendation for state that has to follow a prop.
  const valueName = value?.name ?? null;
  const [lastValueName, setLastValueName] = useState<string | null>(valueName);
  if (valueName !== lastValueName) {
    setLastValueName(valueName);
    if (valueName) setTyped(null);
  }

  const query = typed ?? valueName ?? "";

  const locked = value !== null && query.trim() === value.name;
  const showResults = !locked && listOpen;
  const term=query.trim();
  const key=term?searchApi+"?"+new URLSearchParams({q:term}):searchApi;

  useEffect(() => {
    if(!showResults)return;
    const controller = new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const res=await fetch(key,{signal:controller.signal});
        if(!res.ok)throw Error();
        const data=await res.json();
        if(!controller.signal.aborted)setResponse({key,rows:data.results??[],total:data.total});
      }catch{
        if(!controller.signal.aborted)setResponse({key,rows:[],failed:true});
      }
    },term?200:0);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[showResults,key,term]);

  const listLoading = response?.key!==key;
  const results=useMemo(()=>response?.key===key?response.rows:[],[key,response]);
  const sorted = useMemo(
    () => sortProfessorCommanderResultsV1(results, sort, query),
    [results, sort, query],
  );

  return (
    <div onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setListOpen(false)}}
      onKeyDown={e=>{if(e.key==="Escape")setListOpen(false)}}>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg text-[var(--mtg-gold)]">
          ⌕
        </span>
        <input
          id={inputId}
          type="search"
          placeholder={placeholder}
          value={query}
          autoComplete="off"
          onFocus={() => setListOpen(true)}
          onClick={() => setListOpen(true)}
          onChange={(e) => {
            setTyped(e.target.value);
            setListOpen(true);
            if (value && e.target.value !== value.name) onChange(null);
          }}
          className="professor-mtg-input w-full py-4 pl-11 pr-4 text-base"
        />
      </div>

      {showResults ? (
        <div className="mt-3">
          {listLoading ? (
            <p className="professor-mtg-muted px-1 py-2 text-xs italic">Loading commanders…</p>
          ) : null}
          {!listLoading && results.length === 0 ? (
            <p className="professor-mtg-muted px-1 py-2 text-xs">
              {response?.failed?"Couldn’t load commanders. Close and reopen the search to retry.":"No paper-eligible commanders found"}
            </p>
          ) : null}

          {sorted.length > 0 ? (
            <div className="mb-2 flex items-center justify-between gap-3 px-1">
              <p className="professor-mtg-muted text-[11px]">
                {response?.total && response.total > sorted.length
                  ? `Showing ${sorted.length} of ${response.total.toLocaleString()} · refine your search`
                  : `${sorted.length} commander${sorted.length === 1 ? "" : "s"}`}
              </p>
              <div className="flex items-center gap-1">
                <span className="professor-mtg-muted text-[11px]">Sort</span>
                {PROFESSOR_COMMANDER_SORT_OPTIONS_V1.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    // Keeps the input focused so the blur handler does not close
                    // the list out from under the click.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setSort(option.id)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      sort === option.id
                        ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
                        : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Tall enough that A–Z browsing reaches across the alphabet by
              scrolling instead of truncating to the leading few letters. */}
          <ul className="max-h-96 space-y-2 overflow-y-auto">
            {sorted.map((c) => {
              const selected = value?.name === c.name;
              return (
                <li key={`${c.slug}-${c.name}`}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange(c);
                      setTyped(null);
                      setListOpen(false);
                    }}
                    className={`professor-mtg-option flex w-full items-center justify-between gap-3 px-4 py-2.5 ${selected ? "professor-mtg-option--selected" : ""}`}
                  >
                    <span className="text-left font-medium">
                      {c.name}
                      {c.typeLine ? (
                        <span className="professor-mtg-muted block text-xs font-normal">
                          {c.typeLine}{c.printedStats ? ` · ${c.printedStats}` : ""}
                        </span>
                      ) : null}
                    </span>
                    {/* Most commanders have no EDHREC row, so "unranked" is a
                        normal state and must not read as an error. */}
                    {typeof c.rank === "number" ? (
                      <span
                        className="shrink-0 text-[11px] tabular-nums text-[var(--mtg-gold)]"
                        title={`EDHREC popularity rank ${c.rank}`}
                      >
                        #{c.rank}
                      </span>
                    ) : (
                      <span
                        className="professor-mtg-muted shrink-0 text-[11px] opacity-60"
                        title="No EDHREC popularity data for this commander"
                      >
                        unranked
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : value ? null : (
        <p className="professor-mtg-muted mt-3 text-xs">
          Browse paper commanders or try <code>t:vehicle</code> or <code>t:spacecraft</code>.
        </p>
      )}
    </div>
  );
}
