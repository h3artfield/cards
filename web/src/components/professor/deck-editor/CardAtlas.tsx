"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { OracleExplain } from "../OracleExplain";
import { deckMapHref, type DeckLink } from "@/lib/semantic-visualization/deck-links";
import { cloudLabel } from "@/lib/semantic-visualization/card-clouds";
import {
  deckDots,
  difference,
  districtLabels,
  fitCard,
  readAtlas,
  readPair,
  compareNeighbors,
} from "@/lib/semantic-visualization/atlas-compare";
import type { AtlasPoint, NearData, CardInfo } from "@/lib/semantic-visualization/atlas-types";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import type { Story } from "@/lib/semantic-visualization/compositions";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import { AtlasCanvas } from "./AtlasCanvas";
import "./card-atlas.css";
type Shared = { slug: string; cards: Piece[]; images?: Record<string, string> };
function Face({ name, images, slug }: { slug: string; name: string; images?: Record<string, string> }) {
  return (
    <span className="ca-face">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt=""
        loading="lazy"
        src={images?.[name] || scryfallNamedImageUrl(name)}
        referrerPolicy="no-referrer"
        onError={(e) => {
          e.currentTarget.hidden = true;
        }}
      />
      <OracleExplain slug={slug} name={name} image />
    </span>
  );
}
export function ReportPlay({
  images,
  story,
  trace,
  slug,
}: {
  slug: string;
  images?: Shared["images"];
  story?: Story;
  trace: () => void;
}) {
  if (!story)
    return (
      <section className="ca-summary">
        <h3>Test a starting hand</h3>
        <p>No complete sequence has been identified yet. Find a key card and check its support.</p>
        <button type="button" onClick={trace}>
          Explore the card map →
        </button>
      </section>
    );
  return (
    <section className="ca-summary">
      <small>{story.source} · One play to test</small>
      <h3>{story.title}</h3>
      <div className="ca-lineup">
        {story.names.map((n) => (
          <span key={n}>
            <Face slug={slug} name={n} images={images} />
            {n}
          </span>
        ))}
      </div>
      {story.steps.slice(0, 2).map((s, i) => (
        <p key={i}>{s}</p>
      ))}
      <p>
        <b>What changes the outcome? </b>
        {story.caveat}
      </p>
      <button type="button" onClick={trace}>
        Follow this play on the map →
      </button>
    </section>
  );
}
type Props = Shared & {
  focus: Piece;
  colors: string[];
  links: DeckLink[];
  plays: ReactNode;
  mode: string;
  setMode: (m: string) => void;
  choose: (name: string) => void;
  locked: string[];
  pin: (s: string) => void;
  compare: (a: string, b: string) => void;
  canEdit: boolean;
  owned?: Set<string>;
  replace: (n: string) => void;
};
type Atlas = ReturnType<typeof readAtlas>;
function useResource<T, D = unknown>(url: string, read: (d: D) => T, body?: string) {
  const [state, save] = useState<{ url: string; data?: T }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, {
      signal: controller.signal,
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body } : {}),
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = read((await r.json()) as D);
        if (!controller.signal.aborted) save({ url, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) save({ url });
      });
    return () => controller.abort();
  }, [url, read, attempt, body]);
  return {
    data: state?.url === url ? state.data : undefined,
    failed: state?.url === url && !state.data,
    retry: () => {
      save(undefined);
      retry((i) => i + 1);
    },
  };
}
const readNear = (data: NearData) => data;
const readStock = (reply: { inStockNames: string[] }) => new Set(reply.inStockNames);
const modes = ["Catalog", "Neighbors", "Play lines"];
export function CardAtlas(props: Props) {
  const { mode, setMode, slug, cards } = props;
  const base = "/api/store/" + encodeURIComponent(slug) + "/semantic-map/atlas";
  const atlas = useResource(base, readAtlas);
  return (
    <section className="ca" aria-label="Card atlas">
      <header>
        <div>
          <small>Card atlas</small>
          <h3>
            {mode === "Catalog"
              ? "Your deck in the catalog"
              : mode === "Neighbors"
                ? "What plays a similar role?"
                : "How the cards work together"}
          </h3>
        </div>
        <div className="ca-tabs">
          {modes.map((m) => (
            <button key={m} type="button" aria-pressed={m === mode} onClick={() => setMode(m)}>
              {m}
            </button>
          ))}
        </div>
      </header>
      {mode === "Play lines" ? (
        props.plays
      ) : atlas.data ? (
        <Explorer {...props} atlas={atlas.data} base={base} />
      ) : atlas.failed ? (
        <div role="status">
          The catalog projection is unavailable. Your deck’s play lines still work.{" "}
          <button onClick={atlas.retry}>Retry</button>
        </div>
      ) : (
        <p role="status">Loading catalog positions…</p>
      )}
      <footer>
        <details>
          <summary>How to read the map</summary>
          <p>
            One point per mapped card name. The 3D catalog compresses thousands of rules and mechanic
            features, so apparent overlaps can be misleading. Gold marks your deck. Labels count your cards
            with the same main role inside one cluster, excluding duplicate copies.
          </p>
          <p>
            Neighbors are ranked by cosine distance in the original feature space. The Neighbors view rescales
            the distance from the center using the normalized vectors. Other distances are approximate. A
            similar ability can have an entirely different trigger. Shared partners count cards that appear in
            both sets of inferred links. Their roles can change. Check the text before changing your deck.
          </p>
        </details>
        <button type="button" onClick={() => window.location.assign(deckMapHref(slug, cards))}>
          Advanced map ↗
        </button>
      </footer>
    </section>
  );
}
function useTrials(cards: Piece[], selected?: Piece, near?: NearData) {
  return useMemo(() => {
    if (!selected || !near || selected.isCommander || selected.quantity !== 1) return null;
    return compareNeighbors(
      cards,
      selected,
      near.cards.filter((n) => n.text && !cards.some((c) => c.oracleId === n.id || c.name === n.name)),
    );
  }, [cards, selected, near]);
}
function Explorer({
  slug,
  cards,
  colors,
  images,
  atlas,
  base,
  focus,
  links,
  mode,
  setMode,
  choose,
  locked,
  pin,
  compare,
  canEdit,
  owned,
  replace,
}: Props & { atlas: Atlas; base: string }) {
  const [external, look] = useState<AtlasPoint>();
  const [inspect, mark] = useState("");
  const [query, search] = useState("");
  const [filter, show] = useState("All");
  const [side, view] = useState("Similar");
  const [hover, light] = useState("");
  const included = useMemo(() => deckDots(atlas, cards), [atlas, cards]);
  const labels = useMemo(() => districtLabels(atlas.byId, included), [atlas, included]);
  const anchor = external ?? atlas.byId.get(focus.oracleId) ?? atlas.byName.get(focus.name.toLowerCase());
  const selected = anchor ? included.get(anchor.id) : undefined;
  const detail = useResource(anchor ? base + "?focus=" + encodeURIComponent(anchor.id) : "", readNear);
  const near = detail.data;
  const c = near?.center;
  const shelf = useResource(
    filter === "In stock" && near
      ? "/api/store/" + encodeURIComponent(slug) + "/professor/brew/inventory-match?focus=" + near.center.id
      : "",
    readStock,
    near ? JSON.stringify({ cardNames: near.cards.map((n) => n.name) }) : undefined,
  );
  const inStock = shelf.data;
  const fits = (id: string) =>
    fitCard(
      near!.cards.find((r) => r.id === id)!,
      colors,
      included.has(id),
    );
  const eligible = near?.cards.filter((n) => fits(n.id) === "Within colors") ?? [];
  const rows = (near?.cards ?? []).filter(
    (n) =>
      filter === "All" ||
      (filter === "Owned"
        ? owned?.has(n.id)
        : filter === "In stock"
          ? inStock?.has(n.name)
          : filter === "In colors"
            ? eligible.includes(n)
            : included.has(n.id)),
  );
  const match = rows.find((n) => n.id === inspect) ?? rows[0];

  const simulated =
    !!selected &&
    !selected.isCommander &&
    selected.quantity === 1 &&
    !!match?.text &&
    !!match &&
    eligible.includes(match);
  const trials = useTrials(cards, selected, near);
  const trial = simulated ? trials?.get(match.id) : undefined;
  const overlap = eligible
    .filter((n) => !!trials?.get(n.id)?.kept.length)
    .sort((a, b) => trials!.get(b.id)!.kept.length - trials!.get(a.id)!.kept.length)[0];
  const tied = links
    .filter((l) => selected && (l.from === selected.name || l.to === selected.name))
    .sort((a, b) => b.strength - a.strength);
  const local = mode === "Neighbors";
  const allowed = filter === "All" ? undefined : rows.map((n) => n.id).join(",");
  const inGroup = Array.from(included.keys()).filter((id) => atlas.byId.get(id)?.cluster === anchor?.cluster);
  const peers = inGroup.filter((id) => id !== anchor?.id);
  const alternatives = near?.cards.filter((n) => included.has(n.id));
  const searchResults = query.trim()
    ? atlas.points
        .filter((p) => p.name.toLowerCase().includes(query.toLowerCase().trim()))
        .sort(
          (a, b) => Number(included.has(b.id)) - Number(included.has(a.id)) || a.name.length - b.name.length,
        )
        .slice(0, 10)
    : [];
  function pick(p: AtlasPoint) {
    const card = included.get(p.id);
    if (card) {
      look(undefined);
      choose(card.name);
    } else look(p);
    search("");
    mark("");
    show("All");
    view("Similar");
    light("");
  }
  function pickDeck(name: string) {
    const card = cards.find((c) => c.name === name);
    const p = card && (atlas.byId.get(card.oracleId) || atlas.byName.get(name.toLowerCase()));
    if (p) pick(p);
    else {
      look(undefined);
      choose(name);
    }
  }
  function rules(r: CardInfo) {
    return r.text ? (
      <OracleExplain slug={slug} name={r.name} oracleId={r.id} text={r.text} />
    ) : (
      <OracleExplain slug={slug} name={r.name} oracleId={r.id} />
    );
  }
  return (
    <>
      <div className="ca-find">
        <select
          value={selected?.name ?? ""}
          onChange={(e) => pickDeck(e.target.value)}
          aria-label="Choose a card from your deck"
        >
          <option value="" disabled>
            Focus a deck card
          </option>
          {[...cards]
            .sort((a, b) => Number(b.isCommander) - Number(a.isCommander) || a.name.localeCompare(b.name))
            .map((card) => (
              <option key={card.key} value={card.name}>
                {card.isCommander ? "★ " : ""}
                {card.name}
              </option>
            ))}
        </select>
        <div>
          <input
            type="search"
            placeholder="Find any card…"
            aria-label="Search the catalog"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") search("");
              if (e.key === "Enter" && searchResults.length) pick(searchResults[0]);
            }}
          />
          {query.trim() && (
            <div className="ca-suggest">
              {searchResults.length ? (
                searchResults.map((p) => (
                  <button type="button" key={p.id} onClick={() => pick(p)}>
                    {p.name} {included.has(p.id) ? "· In deck" : ""}
                  </button>
                ))
              ) : (
                <p>No mapped match</p>
              )}
            </div>
          )}
        </div>
        <span>
          {included.size}/{cards.length} deck names mapped
        </span>
      </div>
      {!anchor ? (
        <p>This card isn’t mapped. Choose another card or open Play lines.</p>
      ) : (
        <div className="ca-grid">
          <div className="ca-scene">
            <div className="ca-key">
              <span>● Deck</span>
              <span>● Neighbors</span>
              <span>◎ Focus</span>
              <b>
                {local && near?.cards.some((n) => n.offset)
                  ? (allowed === undefined ? "" : rows.length + " / ") + near.cards.length + " neighbors"
                  : atlas.points.length.toLocaleString("en-US") + " cards"}
              </b>
            </div>
            <AtlasCanvas
              key={mode}
              allowed={allowed}
              points={atlas.points}
              deck={included}
              focus={anchor}
              near={near}
              local={local}
              labels={labels}
              highlight={hover || match?.id || ""}
              onSelect={(p) => {
                if (local && p.id !== anchor.id) {
                  if (!rows.find((n) => n.id === p.id)) show("All");
                  mark(p.id);
                  view("Similar");
                } else pick(p);
              }}
            />
            <div className="ca-note">
              <small>{local ? "Local projection" : "Deck position"} · Drag to rotate</small>
              {!local && <span className="ca-caption">Labels count deck names in each cluster</span>}
              {local ? (
                <p>
                  {near?.stress != null
                    ? "Distances from the focus preserve similarity order. Screen angles distort distances. Use the list for exact rankings."
                    : "Showing the catalog until local coordinates are available."}
                </p>
              ) : (
                <p>
                  {peers.length ? (
                    <>
                      {peers.length} other deck {peers.length === 1 ? "card shares" : "cards share"} this
                      cluster, including{" "}
                      {peers
                        .slice(0, 2)
                        .map((id) => included.get(id)?.name)
                        .join(" and ")}
                      .{" "}
                    </>
                  ) : (
                    "No other deck card shares this cluster. "
                  )}
                  {alternatives && (
                    <>
                      {alternatives.length} of the {near?.cards.length} nearest matches are in your list.
                    </>
                  )}
                </p>
              )}
            </div>
            <div className="ca-lists">
              <div className="ca-tabs">
                <button type="button" aria-pressed={side === "Similar"} onClick={() => view("Similar")}>
                  Similar cards
                </button>
                <button
                  type="button"
                  aria-pressed={side === "Linked"}
                  disabled={!selected}
                  onClick={() => view("Linked")}
                >
                  Deck links · {tied.length}
                </button>
              </div>
              {side === "Similar" && (
                <select
                  aria-label="Filter similar cards"
                  value={filter}
                  onChange={(e) => {
                    show(e.target.value);
                    mark("");
                  }}
                >
                  {["All", "In colors", "In deck", "Owned", "In stock"].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              )}
            </div>
            {side === "Linked" ? (
              <div className="ca-links">
                {tied.length ? (
                  tied.map((l) => {
                    const out = l.from === selected?.name,
                      n = out ? l.to : l.from;
                    return (
                      <button type="button" key={l.from + l.to} onClick={() => pickDeck(n)}>
                        <small>{out ? "Enables →" : "← Enabled by"}</small>
                        <b>{n}</b>
                        <span>{l.reason}</span>
                      </button>
                    );
                  })
                ) : (
                  <p>
                    No direct interaction identified. Mana, protection and removal often help without
                    triggering another card.
                  </p>
                )}
              </div>
            ) : (
              <div className="ca-matches">
                {rows.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onMouseEnter={() => light(n.id)}
                    onMouseLeave={() => light("")}
                    aria-pressed={n.id === match?.id}
                    onClick={() => mark(n.id)}
                  >
                    <b>{n.name}</b>
                    <span>
                      {fits(n.id)}
                      {owned?.has(n.id) ? " · Owned" : ""}
                    </span>
                    <i>{n.distance == null ? "" : n.distance.toFixed(3)}</i>
                  </button>
                ))}
                {!rows.length && (
                  <p>
                    {filter === "In stock" && near && !inStock
                      ? shelf.failed
                        ? "Couldn’t verify shop inventory."
                        : "Checking shop inventory…"
                      : filter === "Owned" && !owned
                        ? "Binder unavailable."
                        : near
                          ? "No matches in this filter."
                          : detail.failed
                            ? "Couldn’t load neighbors."
                            : "Reading nearest matches…"}
                  </p>
                )}
              </div>
            )}
            {side === "Similar" && (
              <small>
                Cosine distance · smaller means more similar. In colors excludes cards already in the list.
              </small>
            )}
          </div>
          <aside className="ca-info" aria-live="polite">
            <div className="ca-ident">
              <Face slug={slug} name={anchor.name} images={images} />
              <div>
                <small>
                  {selected
                    ? selected.isCommander
                      ? "Your commander"
                      : cloudLabel(selected)
                    : "Catalog card"}
                </small>
                <h4>{anchor.name}</h4>
                <span>
                  {c?.cost} {c?.type}
                </span>
              </div>
            </div>
            {c && rules(c)}
            {detail.failed && (
              <button type="button" onClick={detail.retry}>
                Retry comparison
              </button>
            )}
            {selected && !selected.isCommander && (
              <div className="ca-buttons">
                {canEdit && !locked.includes(selected.name) && selected.quantity === 1 && (
                  <button type="button" onClick={() => replace(selected.name)}>
                    Find replacements
                  </button>
                )}
                <button type="button" onClick={() => pin(selected.name)}>
                  {locked.includes(selected.name) ? "Unpin" : "Keep this card"}
                </button>
              </div>
            )}
            {match && c && (
              <>
                <div className="ca-ident ca-peer">
                  <Face slug={slug} name={match.name} images={images} />
                  <div>
                    <small>{fits(match.id)}</small>
                    <h4>{match.name}</h4>
                    <span>
                      {match.cost} {match.type}
                    </span>
                  </div>
                </div>
                <p>
                  <b>{readPair(c, match)}</b>
                </p>
                {difference(c, match) && (
                  <p>
                    <b>What changes?</b> {difference(c, match)}
                  </p>
                )}
                {rules(match)}
                {trial && (
                  <p>
                    {trial.lost.length > 0 && !trial.kept.length && !trial.gained.length && (
                      <strong className="ca-loss">
                        This swap loses every detected link for {selected?.name}.
                      </strong>
                    )}
                    <b>Inferred partners</b> {trial.kept.length} shared · {trial.gained.length} gained ·{" "}
                    {trial.lost.length} lost
                    {trial.kept.length > 0 && (
                      <span className="ca-gain">Also linked to {trial.kept.slice(0, 3).join(", ")}</span>
                    )}
                    {trial.gained.length > 0 && (
                      <span className="ca-gain">+ {trial.gained.slice(0, 3).join(", ")}</span>
                    )}
                    {trial.lost.length > 0 && (
                      <span className="ca-loss">− {trial.lost.slice(0, 3).join(", ")}</span>
                    )}
                  </p>
                )}
                {overlap &&
                  overlap.id !== match.id &&
                  trial &&
                  trials!.get(overlap.id)!.kept.length > trial.kept.length && (
                    <button
                      className="ca-better"
                      type="button"
                      onClick={() => {
                        show("In colors");
                        mark(overlap.id);
                        view("Similar");
                      }}
                    >
                      Compare {overlap.name} · shares {trials!.get(overlap.id)!.kept.length} partners
                    </button>
                  )}
                <div className="ca-buttons">
                  <button
                    type="button"
                    onClick={() => {
                      const next = atlas.byId.get(match.id);
                      if (next) pick(next);
                      setMode("Neighbors");
                    }}
                  >
                    Explore this card ↗
                  </button>
                  {trial && selected && (
                    <button
                      type="button"
                      disabled={!canEdit || locked.includes(selected.name)}
                      onClick={() => compare(match.name, selected.name)}
                    >
                      Preview swap
                    </button>
                  )}
                </div>
              </>
            )}
            {!selected && (
              <button type="button" onClick={() => pickDeck(focus.name)}>
                Back to {focus.name}
              </button>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
