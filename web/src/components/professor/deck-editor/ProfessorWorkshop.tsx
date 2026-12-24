"use client";
import { ProfessorEvents } from "@/components/professor/ProfessorEvents";
import { ShelfCartReview } from "@/components/professor/ShelfCartReview";
import { deckDialogue } from "@/lib/professor-deck-editor/conversation-memory";
import { ResultActions, useResultMemory } from "@/components/professor/ResultActions";
import { estimateDisplay, resultAction } from "@/lib/professor-deck-editor/result-memory";
import { ArtworkResults } from "@/components/professor/ArtworkResults";
import {groupWorkshopActions,planWorkshopEdits,editActionLabel,type WorkshopAction} from "@/lib/professor-deck-editor/workshop-actions";
import {useDeckWorkspace} from "./useDeckWorkspace";
import {useCoachPlan,CoachPanel} from "./CoachPlan"
import {TournamentHandoff} from "./TournamentHandoff"
import {experimentRequest} from "@/lib/professor-deck-editor/experiments"
import {Experiments,useStyle} from "./Experiments";
import { describeHand, drawQuestion, type PracticeHand } from "@/lib/professor-deck-editor/hand-mentor";
import {ReportWatch} from "./ReportWatch";
import { BracketChange } from "./BracketChange";
import { DeckReadout, TuningGoal } from "./DeckReadout";
import { summarizeBracket } from "./bracket-summary";
import { useBracketCheck, BracketCheckResult } from "../ProfessorDeckBracketPanel";
import { NextAction, type Shop } from "./NextAction";
import { PodReport } from "./PodReport";
import { deckIntent, type DeckIntent } from "@/lib/professor-deck-editor/deck-intent";
import { useCallback, useMemo, useState, useEffect, useRef } from "react";
import { BRACKET_NAMES } from "@/lib/bracket-policy/december-2026";
import {
  diagnose,
  recoveryAdvice,
  planChanges,
  tunePackage,
  jobs,
  jobsOf,
  chance,
  changeOps,
  type Target,
  type Piece,
  type Evidence,
  type Goal,
  type Plan,
} from "@/lib/professor-deck-editor/workshop";
import { CardAtlas, ReportPlay } from "./CardAtlas";
import { choicePrinting as coachPrinting } from "@/lib/professor-deck-editor/fit-coach";
import { resolvePrinting } from "@/lib/professor-deck-editor/coach-fit-evidence";
import { deckCardKeyV1, deckColorIdentityV1, deckLibrarySizeV1, mainboardLibraryCountV1 } from "@/lib/professor-deck-editor/types-v1";
import { useCart } from "@/hooks/useCart";
import { OracleExplain } from "../OracleExplain";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { DeckEditorState } from "./useDeckEditor";
import "./workshop.css";
import {CommanderFog} from "./CommanderFog";
import { CommanderChoice } from "./CommanderChoice";
import type { ThemeChoice, ThemeConflict } from "@/lib/professor-deck-editor/retheme";
import { ThemePreview, type Proposal, type Arrival, ExchangeHand, swapFilm } from "./ThemePreview";
import { choiceEvidence } from "@/lib/professor-deck-editor/coach-search";
import { commanderReply, readTheme, type Redesign } from "@/lib/professor-deck-editor/retheme";
import { Ink } from "./Ink";
import { livePieces } from "./visual-library";
import { previewExchange } from "@/lib/professor-deck-editor/workshop";
import { isBasicLandNameV1 } from "@/lib/professor-deck-editor/types-v1";
import type {DiscussionCard} from "@/lib/professor-deck-editor/discussion-cards";
import {leaderExchange} from "@/lib/professor-deck-editor/leader-exchange";
import {DiscussionCards} from "./DiscussionCards";
import { ManaChange } from "./ManaChange";
import { manaRepair } from "@/lib/professor-deck-editor/mana-repair";
import { ManaTuning } from "./ManaTuning";
import { VisualDeck, type DeckTools } from "./VisualDeck";
import { DeckLoading } from "./DeckLoading";
import { MorphingManaPips } from "./ManaPipMark";
import { cautionFor, relevantNews, officialNews, type Bulletin } from "@/lib/professor-deck-editor/bulletins";
import { stories, discoveries } from "@/lib/semantic-visualization/route-finder";
import { TableNotes } from "./TableNotes";
import { Rematch } from "./Rematch";
import { WorkshopNetwork } from "./WorkshopNetwork";

import { recentPurchases, creditMessage, pickupInstructions } from "@/lib/professor-deck-editor/customer-tools";
import { inspectRows, toolLabel, type Tool } from "@/lib/professor-deck-editor/assistant-tools";
import { PilotNotes } from "./PilotNotes";
import { DeckDiscovery } from "./DeckDiscovery";
import {useFitPrints} from "./useFitPrints";

import {fitCoachEvidence,choicePrinting} from "@/lib/professor-deck-editor/fit-coach";
import { deckFit, fitLens, prospectiveFit, themesFor, type Brief } from "@/lib/professor-deck-editor/deck-fit";
import { normalizeCardName, collectionCardQuantity } from "@/lib/collection/owned-index";
import { ProfessorReading, useSavedReview } from "./ProfessorReading";

import { useWorkshopHistory } from "./useWorkshopHistory";
const tabs = ["Deck", "Report", "Matchups", "Table fit", "Card map", "Tune", "Draw odds", "Updates"] as const;
const unanalyzedTabs = ["Deck", "Analyze", "Table fit", "Tune"] as const;
const goals: Goal[] = ["Balance", "Bracket", "Connections", ...jobs];
type Tab = (typeof tabs)[number] | "Experiments" | "TopDeck" | "Analyze";
const IDENTITY_WASH: Record<string, string> = {
  W: "rgba(212, 164, 48, 0.58)",
  U: "rgba(36, 108, 186, 0.52)",
  B: "rgba(0, 0, 0, 0.88)",
  R: "rgba(196, 58, 46, 0.52)",
  G: "rgba(36, 132, 72, 0.52)",
};
function identityWashes(colors: string[]) {
  if (!colors.length) {
    return [
      "rgba(78, 90, 112, 0.22)",
      "rgba(52, 62, 80, 0.18)",
      "rgba(30, 36, 48, 0.24)",
      "transparent",
      "transparent",
    ];
  }
  const washes = colors.map((color) => IDENTITY_WASH[color] ?? "rgba(78, 90, 112, 0.28)");
  while (washes.length < 5) washes.push("transparent");
  return washes.slice(0, 5);
}
function tabLabel(tab: Tab) {
  return tab === "Table fit" ? "Bracket" : tab;
}
import { useDeckBridge } from "./DeckBridge";
type Message = { modelText?:string;
  nextCheck?:{goal:Goal;lane:string|null};
  sources?: { url: string; label: string }[];
  forCommander?: string;
  role: "user" | "assistant";
  content: string;
  mode?: string;
};
type Props = { tools?: DeckTools; shop?: Shop; slug: string; editor: DeckEditorState };
const pct = (p: number | null) => (p == null ? "—" : p + "%");
const money = (n: number) => "$" + n.toFixed(2);
type StockOffer = {
  name: string;
  oracleId: string;
  land: boolean;
  price: number;
  setName: string;
  setCode?: string;
  collectorNumber?: string;
  finish?: string;
  inventoryItemId: string;
  maxQuantity: number;
  onlineQty: number;
  note: string;
};
function wantsStoreAdds(question: string) {
  const text = question.toLowerCase();
  if (/\bbinder\b/.test(text)) return false;
  return (
    /\b(?:in stock|the store has|store has|shop has)\b/.test(text) &&
    /\b(?:add|find|suggest|recommend)\b/.test(text) &&
    /\b(?:good|fit|work|strengthen|commander|this deck)\b/.test(text)
  );
}
const STOCK_ASK = "Want me to add those to your deck?";
function wantsAddThose(question: string) {
  const text = question.trim().replace(/[.!]+$/, "");
  if (/^(?:yes|yeah|yep|yup|sure|please|ok(?:ay)?|do it|go ahead)$/i.test(text)) return true;
  return /^(?:ok(?:ay)?|yes|yeah|yep|sure|please)?[, ]*(?:please )?add (?:them|those|these|the cards|that list)(?: to(?: the| my)? deck)?$/i.test(
    text,
  );
}
function ProfessorThinking({ detail }: { detail?: string }) {
  return (
    <p className="rt-working pw-thinking" role="status">
      <MorphingManaPips />
      <span>
        Professor thinking
        {detail ? <small>{detail}</small> : null}
      </span>
    </p>
  );
}
const targetList = [1, 2, 3, 4, 5] as const;

function Art({ card }: { card: Piece }) {
  return (
    <span className="pw-art">
      <span>{card.name}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt=""
        loading="lazy"
        src={scryfallNamedImageUrl(card.name)}
        onError={(e) => {
          e.currentTarget.hidden = true;
        }}
      />
    </span>
  );
}

export function ProfessorWorkshop({ slug, editor, shop, tools }: Props) {
  const [data, load] = useState<Evidence | null>(null);
  const [error, fail] = useState("");
  const [retry, again] = useState(0);
  const deck = editor.payload!.deck;
  const endpoint =
    "/api/store/" +
    encodeURIComponent(slug) +
    "/professor/deck-editor/workshop?deckId=" +
    encodeURIComponent(deck.deckId);
  const revision = deck.revision;
  const initial = useMemo<Evidence>(
    () => ({ cards: livePieces(deck), pool: [], pairs: null, revision: -1 }),
    [deck],
  );
  useEffect(() => {
    if (editor.saving || data?.revision === revision) return;
    const ctrl = new AbortController();
    fetch(endpoint, { signal: ctrl.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok || body.revision !== revision)
          throw Error(body.error || "This list changed in another window. Refresh the editor.");
        if (!ctrl.signal.aborted) {
          load(body);
          fail("");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) fail(e.message);
      });
    return () => ctrl.abort();
  }, [endpoint, revision, data?.revision, editor.saving, retry]);
  return (
    <>
    <CommanderFog deck={deck} evidence={data}/>
    <section className="pw" aria-label="Professor workshop">
      <div>
        {error && data?.revision !== revision && (
          <p className="pw-note" role="alert">
            {error}{" "}
            <button
              onClick={() => {
                fail("");
                again(retry + 1);
                editor.reload();
              }}
            >
              Reload
            </button>
          </p>
        )}
        <Session key={JSON.stringify([slug,deck.customerId,deck.deckId])} {...{ tools, shop, slug, editor, data: data ?? initial, endpoint, refreshEvidence:load, loaded: !!data, error }} />
      </div>
    </section>
    </>
  );
}

function Session({
  loaded,
  error,
  tools,
  shop,
  slug,
  editor,
  data: raw,
  endpoint,
  refreshEvidence,
}: Props & { refreshEvidence:(data:Evidence)=>void; data: Evidence; loaded: boolean; error: string; endpoint: string }) {
  const cart = useCart(slug);
  // One snapshot per deck revision. Never let a later “yes” add an offer
  // fetched for a previous deck state or a different account.
  const [stockPreview, setStockPreview] = useState<{revision:number;cards:StockOffer[]}>();
  const [feed, setFeed] = useState<{ rows: Bulletin[]; latest: string | null }>(() => ({
    rows: officialNews([]),
    latest: null,
  }));
  useEffect(() => {
    const abort = new AbortController();
    const refresh = async () => {
      if (document.hidden || abort.signal.aborted) return;
      try {
        const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/updates", {
          signal: abort.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const fresh = await res.json();
        if (!abort.signal.aborted && Array.isArray(fresh.rows)) setFeed(fresh);
      } catch {
        /* Keep the last verified notices when offline. */
      }
    };
    void refresh();
    const timer = setInterval(refresh, 300000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      abort.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [slug]);
  const data = useMemo(
    () => ({ ...raw, pool: raw.pool.filter((c) => !cautionFor(feed.rows, c.name)) }),
    [raw, feed],
  );
  const notices = relevantNews(
    feed.rows,
    data.cards.map((c) => c.name),
  );
  const alerts = (
    editor.payload!.deck.revision === data.revision ? data.cards : livePieces(editor.payload!.deck)
  ).filter((c) => cautionFor(feed.rows, c.name));

  const { deck, legality } = editor.payload!;
  const stockCards=stockPreview?.revision===deck.revision?stockPreview.cards:[];
  const awaitingAnalysis = deck.buildId == null && deck.professorReview?.status !== "complete";
  const visibleTabs = awaitingAnalysis ? unanalyzedTabs : tabs;
  const [analysisStarting, setAnalysisStarting] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  async function runAnalysis() {
    setAnalysisStarting(true);
    setAnalysisError("");
    try {
      const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/deck-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deckId: deck.deckId, revision: deck.revision }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(body?.error || "Could not start the analysis");
      editor.reload();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : "Could not start the analysis");
    } finally {
      setAnalysisStarting(false);
    }
  }
  useEffect(() => {
    if (deck.professorReview?.status !== "running") return;
    const timer = window.setInterval(() => editor.reload(), 2500);
    return () => window.clearInterval(timer);
  }, [deck.professorReview?.status, editor]);
  const stale = !loaded || editor.saving || deck.revision !== data.revision;
  const [requestedTab, view] = useState<Tab>("Deck");
  const tab:Tab=awaitingAnalysis
    ? unanalyzedTabs.some(t=>t===requestedTab)?requestedTab:"Deck"
    : requestedTab==="Analyze"?"Deck":requestedTab;
  const assessment=useSavedReview(deck,slug,tab==="Report"||tab==="Matchups");
  useEffect(() => {
    const page = document.querySelector(".professor-mtg-page");
    if (!(page instanceof HTMLElement)) return;
    const [first, second, third, fourth, fifth] = identityWashes(deckColorIdentityV1(deck));
    page.style.setProperty("--deck-ci-1", first);
    page.style.setProperty("--deck-ci-2", second);
    page.style.setProperty("--deck-ci-3", third);
    page.style.setProperty("--deck-ci-4", fourth);
    page.style.setProperty("--deck-ci-5", fifth);
    return () => {
      page.style.removeProperty("--deck-ci-1");
      page.style.removeProperty("--deck-ci-2");
      page.style.removeProperty("--deck-ci-3");
      page.style.removeProperty("--deck-ci-4");
      page.style.removeProperty("--deck-ci-5");
    };
  }, [deck]);

  const [mapMode, setMapMode] = useState("Catalog");
  const bridge = useDeckBridge(slug, editor, data.cards, tools?.store);
  const navRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLInputElement>(null);
  const jump = () => requestAnimationFrame(() => navRef.current?.scrollIntoView({ block: "start" }));
  const check = useBracketCheck({
    stamp: (tab==="Table fit"||tab==="TopDeck")&&!stale&&legality.commanderLegal&&!alerts.length?{query:"deckId="+encodeURIComponent(deck.deckId),revision:deck.revision}:undefined,
    storeSlug: slug,
    commanderName: deck.commander.name,
    partnerName: deck.partner?.name,
    cards: deck.cards.filter((c) => c.board === "mainboard").map((c) => ({ name: c.name, copies: c.copies })),
  });
  const rating = summarizeBracket({
    count: check.count,
    current: !editor.saving,
    legal: legality.commanderLegal,
    alert: !!alerts.length,
    failed: !!check.reply?.error,
    ...check.reply?.result,
  });
  const [goalOverride, aim] = useState<Target | null>(null);
  const target = goalOverride ?? deck.fitBrief?.table ?? targetList.find((t) => t === deck.bracket) ?? rating.number ?? 3;
  function showEvidence() {
    view("Table fit");
    jump();
  }

  const [goal, prioritize] = useState<Goal>("Balance");
  const [localLocks, lock] = useState<string[]>(() =>
    deck.cards.filter((c) => c.markerIds.includes("build-around")).map((c) => c.name),
  );

  const [cut, pick] = useState("");
  const [selection, setSelection] = useState("");
  const [route, activate] = useState(0),
    [stageIndex, setStage] = useState(0);
  function select(n: string) {
    activate(-1);
    setSelection(n);
  }
  const [pending, preview] = useState<{
    plan: Plan;
    rev: number;
    pairs: string[][] | null;
    owned?: Piece[];
  } | null>(null);
  const [summary, saveSummary] = useState({ rev: data.revision, value: "" });
  const historySummary = summary.rev === data.revision ? summary.value : "";
  const recap = useCallback((value: string) => saveSummary({ rev: data.revision, value }), [data.revision]);
  const resultsMemory = useResultMemory(slug);
  const deckMemory = useResultMemory(slug,deck.deckId);
  const conversationReady=resultsMemory.ready&&deckMemory.ready;
  // Only fresh answers on this mounted deck may render tools. Shared turns are
  // read-only context, never a substitute for the live draft or transcript.
  const [thread, updateThread] = useState<Message[]>([]);
  const resetSeen = useRef(resultsMemory.resetKey);
  const deckResetSeen=useRef(deckMemory.resetKey);
  const requestInFlight = useRef<AbortController | null>(null);
  function say(messages: Message[]) {
    if (resetSeen.current === resultsMemory.resetKey) updateThread(messages);
  }
  const scopeId=JSON.stringify([slug,deck.customerId,deck.deckId])
  const workspace=useDeckWorkspace(slug,deck,resultsMemory.scope,editor.applyOps);
  const pinsReady=workspace.ready || !deck.customerId;
  const preference=deck.fitBrief??null;
  const protectedIds=workspace.values.pins;
  const locked=useMemo(()=>{
    if(!protectedIds || protectedIds.until<=Date.now())return localLocks;
    const ids=new Set(protectedIds.ids);
    return [...new Set([...localLocks,...deck.cards.filter(c=>c.board==="mainboard"&&c.oracleId&&ids.has(c.oracleId)).map(c=>c.name)])];
  },[localLocks,protectedIds,deck.cards]);
  function changePreference(next:Brief|null){
    const applied=editor.applyOps([{op:"setFitBrief",brief:next}],{
      undo:[{op:"setFitBrief",brief:preference}],message:next?"Fit Check theme saved.":"Theme cleared."
    });
    if(applied&&next?.table)aim(null);
    return applied;
  }
  function protectNames(names:string[]){
    const ids=deck.cards.filter(c=>c.board==="mainboard"&&names.includes(c.name)).flatMap(c=>c.oracleId?[c.oracleId]:[]);
    const until=Date.now()+30*86400000;
    const saved=workspace.put("pins",old=>({ids:[...new Set([...(old&&old.until>Date.now()?old.ids:[]),...ids])],until}));
    if(ids.length!==names.length)lock(current=>[...new Set([...current,...names])]);
    return saved&&ids.length===names.length;
  }
  function togglePin(name:string){
    if(!locked.includes(name)){protectNames([name]);return}
    lock(current=>current.filter(n=>n!==name));
    const id=deck.cards.find(c=>c.name===name)?.oracleId;
    if(id&&protectedIds?.ids.includes(id))workspace.put("pins",{...protectedIds,ids:protectedIds.ids.filter(i=>i!==id)});
    const {style,plan}=workspace.values;
    if(style?.locked.includes(name))workspace.put("style",{...style,locked:style.locked.filter(n=>n!==name)});
    if(plan?.locks.includes(name))workspace.put("plan",{...plan,locks:plan.locks.filter(n=>n!==name)});
  }
 const style=useStyle(scopeId,workspace,p=>{prioritize(p.goal);lock(current=>[...new Set([...current,...p.locked.filter(name=>deck.cards.some(c=>c.name===name))])])})
 const [budgetRequest,limitTrials]=useState(0)
 function experiment(){view("Experiments");jump()}
 const [text, type] = useState("");
  const [task, dispatch] = useState<{ intent: DeckIntent; question: string; rev: number } | null>(null);
  useEffect(() => {
    try {
      const key = "deck-question:" + slug + ":" + deck.deckId;
      const draft = sessionStorage.getItem(key);
      if (draft) {
        const id = requestAnimationFrame(() => {
          type(draft);
          sessionStorage.removeItem(key);
        });
        return () => cancelAnimationFrame(id);
      }
    } catch {}
  }, [slug, deck.deckId]);
  const [waiting, busy] = useState(false);
  const [note, tell] = useState("");
  const backTo = useWorkshopHistory(
    JSON.stringify([tab, goal, cut, goalOverride, pending?.plan.add.name, pending?.plan.out?.name]),
    {tab,goal,cut,goalOverride,pending,revision:deck.revision},
    tab==="Table fit"?"Bracket":tab==="Tune"?"Tune · "+goal:tab,
    prev=>{
      view(prev.tab);prioritize(prev.goal);pick(prev.cut);aim(prev.goalOverride);
      preview(prev.revision===deck.revision?prev.pending:null);
      pack(null);tell("");jump();
    },
  );
  const [custom, enter] = useState("");
  const handRef = useRef<(() => Piece[]) | null>(null);
  const readHand = useRef<(() => PracticeHand | null) | null>(null);
  const drawContext = useRef<{ revision: number; prompt: string } | null>(null);
  function handSummary() {
    const hand = readHand.current?.();
    if (!hand || hand.revision !== deck.revision) return "";
    return "Visible practice hand " + (hand.kept ? "(kept)" : "(deciding)") + " — " +
      hand.held.map((c, i) => c.name + (hand.bottom.includes(i) ? " (marked to bottom)" : "")).join(", ") +
      ". Mulligans taken " + hand.mulligans + ". ";
  }
  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pending) stageRef.current?.scrollIntoView({ block: "nearest" });
  }, [pending]);

  const d = useMemo(() => diagnose(data.cards, target, data.pairs), [data, target]);
  const size = d.n + data.cards.filter((c) => c.isCommander).length;
  const full = size === 100;
  const options = data.cards.filter((c) => !c.isCommander && (c.quantity === 1 || isBasicLandNameV1(c.name)) && !locked.includes(c.name));
  const focus = options.some((c) => c.name === cut) ? cut : "";
  const inputs = useMemo(() => ({ data, goal, target, locked, focus }), [data, goal, target, locked, focus]);
  const [savedBundle, setBundle] = useState<{
    inputs: typeof inputs;
    changes: ReturnType<typeof tunePackage>;
  } | null>(null);
  const bundle = savedBundle?.inputs === inputs ? savedBundle.changes : null;
  function pack(changes: ReturnType<typeof tunePackage>) {
    setBundle(changes ? { inputs, changes } : null);
  }
  const plans = useMemo(
    () => planChanges(data, target, goal, locked, focus),
    [data, target, goal, locked, focus],
  );
  const plan = pending?.rev === data.revision && !stale ? pending.plan : null;
  const after = useMemo(
    () =>
      plan
        ? diagnose(previewExchange(data.cards,plan), target, pending!.pairs)
        : null,
    [plan, data, target, pending],
  );
  const routes = useMemo(
    () =>
      stories(
        data.cards,
        d.links,
        data.pairs,
        data.cards.filter((c) => c.isCommander).map((c) => c.name),
        data.archive,
      ),
    [data, d.links],
  );
  const highlighted = routes[route]?.names[stageIndex] ?? routes[route]?.names[0] ?? selection;
  const chosen = data.cards.find((c) => c.name === highlighted) ?? data.cards[0];
  const linkedPlans = useMemo(
    () => planChanges(data, target, "Connections", locked, ""),
    [data, target, locked],
  );
  const mapPlans = useMemo(() => {
    const choices = [
      ...linkedPlans,
      ...(!focus && goal === "Balance" ? plans : planChanges(data, target, "Balance", locked, "")),
    ];
    return choices.filter((p, i) => choices.findIndex((c) => c.add.name === p.add.name) === i);
  }, [linkedPlans, data, focus, goal, plans, locked, target]);
  const inferred=useMemo(()=>themesFor(data.cards),[data.cards]);
  const fitIntent=preference??deck.fitSuggestion??inferred.initial;
  const printLookup=useFitPrints(slug,deck,data.cards,fitIntent,tools?.images,data.pool);
  const fitPrints=printLookup.prints;
  function currentFit(){
    return stale||!loaded?undefined:fitCoachEvidence(data.cards,data.pool,preference,fitPrints,d,deck.fitSuggestion);
  }
  const themePlans=useMemo(()=>{
    if(tab!=="Report")return mapPlans;
    const lens=fitLens(data.cards,fitIntent,fitPrints);
    const grades=new Map(data.cards.map(c=>[c,lens.grade(c)??0]));
    for(const c of data.pool)grades.set(c,prospectiveFit(c,lens,fitPrints));
    const forTheme=planChanges(data,target,"Connections",locked,"",c=>grades.get(c)??0);
    return [...forTheme,...mapPlans];
  },[data,fitIntent,tab,target,locked,mapPlans,fitPrints]);
  const network = (
    <WorkshopNetwork
      slug={slug}
      archive={data.archive}
      proposals={stale || waiting || alerts.length ? [] : mapPlans}
      review={(p) => stage(p)}
      compareCut={(name) => tune("Connections", name)}
      cards={data.cards}
      links={d.links}
      chosen={chosen}
      select={setSelection}
      routes={routes}
      route={route}
      activate={activate}
      stageIndex={stageIndex}
      setStage={setStage}
      locked={locked}
      protect={protectNames}
    />
  );
  const wildcards = useMemo(() => {
    const routes = discoveries(data.cards, data.pool);
    if (!routes.length) return [];
    const candidates = linkedPlans;
    return routes
      .flatMap((r) => {
        const plan = candidates.find(
          (p) => p.add.name === r.add && p.out?.name !== r.from && p.out?.name !== r.to,
        );
        return plan ? [{ ...r, plan }] : [];
      })
      .slice(0, 3);
  }, [data, linkedPlans]);
  const counts = d.groups.map((g) => g.job + " " + g.total).join(", ");
  const brief =
    historySummary +
    " " +
    rating.description +
    " Tuning goal B" +
    target +
    " " +
    BRACKET_NAMES[target] +
    " • " +
    deck.commander.name +
    (deck.partner ? " + " + deck.partner.name : "") +
    " • " +
    size +
    " cards. " +
    d.lands +
    " lands, " +
    counts +
    ". Name the three strongest Game Changers first: " +
    (d.policy.gameChangers.join(", ") || "none found") +
    ". " +
    (d.conflicts.join(" ") || "Discuss pace and finishers.") +
    " " +
    (data.pairs === null ? "Partial combo coverage." : "") +
    (routes[route] ? " Exploring " + routes[route].names.join(" → ") + ". " + routes[route].caveat : "");
  function tune(g: Goal, card = "") {
    prioritize(g);
    pick(card);
    preview(null);
    tell("");
    view("Tune");
  }
  function stage(p: Plan, pairs = data.pairs) {
    pack(null);
    preview({ plan: p, rev: data.revision, pairs });
    view("Tune");
    tell("");
  }
  async function lookupExact(name:string) {
      const res = await fetch(endpoint + "&card=" + encodeURIComponent(name.trim()));
      const body = await res.json();
      if (!res.ok || body.revision !== data.revision) throw Error("Refresh your deck and try again.");
      return body as {revision:number;pool:Piece[];pairs:string[][]|null};
  }
  async function exact(name = custom, outgoing = focus, messages?: Message[]) {
    if (!name.trim() || waiting || stale) return;
    busy(true);
    tell("");
    preview(null);
    try {
      const existing=data.cards.find(c=>isBasicLandNameV1(c.name)&&c.name.toLowerCase()===name.trim().toLowerCase()&&!c.unknown);
      const body=existing?{pool:[{...existing,quantity:1}],pairs:data.pairs}:await lookupExact(name);
      const add = body.pool.find(c=>[c.name,c.name.split(" // ")[0]].some(n=>n.toLowerCase()===name.trim().toLowerCase()));
      if (!add)
        throw Error(
          "No eligible match. Check exact spelling, colors, legality and cards already in your deck or cuts.",
        );
      await coach.checkAdditions([add]);
      const out = options.find((c) => c.name === outgoing) ?? null;
      if (full && !out) throw Error("Choose which card you would replace first.");
      if(out?.key===add.key)throw Error("Choose a different addition.");
      if(currentRevision.current!==deck.revision)throw Error("The deck changed. Preview this exchange again.");
      if (messages)
        say([
          ...messages,
          {
            role: "assistant",
            content:
              (out ? "Replace " + out.name + " with " : "Add ") +
              add.name +
              "? I’ve opened the comparison. Review it before saving.",
          },
        ]);
      stage(
        { out, add, existingCopies:existing?.quantity, weight: 0, reason: "Your pick · " + (jobsOf(add).join(", ") || add.typeLine) },
        body.pairs,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Card lookup failed.";
      tell(msg);
      if (messages) say([...messages, { role: "assistant", content: msg }]);
    } finally {
      busy(false);
    }
  }
  const [arrival, setArrival] = useState<Arrival>();
  useEffect(() => {
    if (!arrival || !Object.keys(arrival.replaced).length) return;
    const timer = setTimeout(() => setArrival({ ...arrival, replaced: {} }), 1900);
    return () => clearTimeout(timer);
  }, [arrival]);
  function showSwaps(changes: { out: string; add: string }[], images: Record<string, string> = {}) {
    const names = new Set(data.cards.map((c) => c.name));
    setArrival({
      revision: deck.revision + 1,
      replaced: Object.fromEntries(changes.filter((c) => !names.has(c.add)).map((c) => [c.add, c.out])),
      images: { ...arrival?.images, ...images },
    });
    view("Deck");
    jump();
  }
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [work, setWork] = useState("");
  const [decision, decide] = useState<{ result: ThemeConflict; prompt: string; locks: string } | null>(null);
  const [discussion, discuss] = useState<{
    revision: number;
    reply?: string;
    error?: string;
    loading?: boolean;
  } | null>(null);
  const compareTicket = useRef(0);
  const reviewNow = discussion?.revision === data.revision ? discussion : null;
  async function explain() {
    if (!resultsMemory.ready || waiting || stale || reviewNow?.loading) return;
    const ticket = ++compareTicket.current;
    const revision = data.revision;
    const question = thread.at(-2)?.content,
      answer = thread.at(-1)?.modelText??thread.at(-1)?.content;
    if (!question || !answer) return;
    const plan = pending?.rev === revision && answer.includes(pending.plan.add.name) ? pending.plan : null;
    const proposals = coach.report?.choices.map(c=>({out:c.trial.plan.out!.name,in:c.trial.plan.add.name,reason:choiceEvidence(c)}))??(plan
      ? [{ out: plan.out?.name ?? "Open slot", in: plan.add.name, reason: plan.reason.slice(0, 390) }]
      : []);
    discuss({ revision, loading: true });
    try {
      const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckId: deck.deckId,
          revision,
          locked,
          activePlan:coach.session?.rules,
          memoryScope: resultsMemory.scope,
          explainResult: true,fitEvidence:currentFit(),
          proposals,
          summary: (handSummary() + answer).slice(0, 1150),
          messages: thread.slice(-6, -1).map((m) => ({ role: m.role, content: (m.modelText??m.content).slice(0, 1900) })),
        }),
      });
      const body = await res.json();
      if (res.status===409 && body.memoryChanged===true) { resultsMemory.invalidate(); return; }
      if (!res.ok || body.mode !== "model")
        throw Error(body.error || "AI comparison unavailable. Your local result is still here.");
      if (ticket === compareTicket.current) discuss({ revision, reply: body.reply });
    } catch (e) {
      if (ticket === compareTicket.current)
        discuss({ revision, error: e instanceof Error ? e.message : "Couldn’t reach the Professor." });
    }
  }
  const coachAnswer=useRef<HTMLDivElement>(null)
  const coach=useCoachPlan({workspace,
    buildAround:deck.cards.filter(c=>c.markerIds.includes("build-around")).map(c=>c.name),scope:scopeId,slug,data,goal,locked,target,defaultTarget:rating.number??3,focus,records:bridge.records,lines:bridge.lines,budget:style.budget,lane:style.lane,
    owned:async (requested)=>{
      const res=await fetch(endpoint+"&owned=1&goal="+encodeURIComponent(requested),{cache:"no-store"})
      if(!res.ok)throw Error("I couldn’t verify your binder against the current deck. Try refreshing before we continue.")
      const matches:Evidence=await res.json()
      return {...matches,pool:matches.pool.filter(c=>!cautionFor(feed.rows,c.name))}
    },
    assign:(rules,locks)=>{
      prioritize(rules.goal);aim(rules.target);lock(locks)
      if(rules.cap!==null)style.setBudget((rules.cap/100).toFixed(2))
      if(rules.lane)style.setLane(rules.lane)
      limitTrials(rules.cap!==null||rules.owned?1:0)
    },
    reset:()=>{
      style.forget();style.setBudget("25");style.setLane("Sweepers");aim(null);prioritize("Balance");pick("");preview(null);pack(null);limitTrials(0)
      lock(deck.cards.filter(c=>c.markerIds.includes("build-around")).map(c=>c.name));view("Deck")
    },
    progress:setWork,preview:stage,compare:()=>view("Experiments"),
    cart:(row,limit)=>bridge.stage({type:"cart",cards:[row.card.name],missing:true,maxSubtotal:limit},[row])
  })
  async function ask(prompt: string, choice?: ThemeChoice) {
    if (!prompt.trim() || waiting || stale) return;
    if (
      decision &&
      !choice &&
      deck.revision === decision.result.revision &&
      JSON.stringify(locked) === decision.locks
    ) {
      const reply = commanderReply(prompt, decision.result);
      if (reply) {
        choice = reply;
        prompt = decision.prompt;
      }
    }
    ++compareTicket.current;
    discuss({ revision: data.revision });
    dispatch(null);
    const msgs: Message[] = [
      ...thread,
      {
        role: "user",
        content:
          choice === "switch"
            ? "Preview the recommended commander"
            : choice === "keep"
              ? "Preview keeping my commander"
              : prompt.trim(),
      },
    ];
    type("");
    setProposal(null);
    decide(null);
    if(/^(?:prepare for |submit (?:my deck )?to |open |export (?:my deck )?(?:to |for )?)?topdeck(?:\.gg)?[.!?]*$/i.test(prompt.trim())){
      view("TopDeck");jump()
      say([...msgs,{role:"assistant",content:"I opened the tournament checklist. Copy your saved list and submit it on TopDeck.gg.",mode:"local"}]);return
    }
    const previousQuestion=thread.findLast(m=>m.role==="user")?.content??""
    const revisedBudget=prompt.match(/^(?:and |what if (?:i |we )?(?:only )?(?:have|had|spend|can spend) |how about |what about |under |up to )\$([0-9]+(?:\.[0-9]{1,2})?)[?.!]*$/i)
    if(revisedBudget&&/\b(?:buy|purchase|get) first\b/i.test(previousQuestion)){
      const answer=bridge.command("What should I buy first "+(/^under /i.test(prompt)?"under":"up to")+" $"+revisedBudget[1]+"?")
      if(answer){say([...msgs,{role:"assistant",mode:"local",content:answer}]);return}
    }
    const referenced=prompt.trim().replace(/^(?:and|how about|what about|also) /i,"").replace(/[?.!]+$/,"")
    if(referenced!==prompt.trim()&&/printings?|editions?|versions?/i.test(previousQuestion)&&data.cards.some(c=>c.name.toLowerCase()===referenced.toLowerCase())) {
      prompt="Does the store have any different printings of "+referenced+" I don’t have?"
      msgs[msgs.length-1]={role:"user",content:prompt}
    }
    const request = prompt.trim().toLowerCase().replace(/[?!.\s]+$/, "");
    const previousDraw = drawContext.current?.revision === deck.revision ? drawContext.current.prompt : "";
    drawContext.current = null;
    if (!choice) {
      const wantsHand = /^(?:please |can you )?(?:plan (?:this|my|the) hand|(?:should i |would you )?(?:keep|mulligan|mull)(?: or (?:mulligan|mull|keep))?(?: this| it| this hand| my hand)?|what (?:should i |do i )(?:bottom|play first|play next)|how (?:do i|should i|would you) (?:play|sequence) (?:this|my)(?: hand)?|(?:walk me through|plan) (?:my |the )?first (?:three|3) turns)$/.test(request);
      if (wantsHand) {
        const hand = readHand.current?.();
        const content = hand && hand.revision === deck.revision
          ? describeHand(hand)
          : "Deal a practice hand first. Choose Draw seven, then Plan this hand. I’ll use your actual seven, including any cards marked for the bottom.";
        view("Deck");
        say([...msgs, { role:"assistant", content, mode:"local" }]);
        requestAnimationFrame(() => coachAnswer.current?.scrollIntoView({ block:"center" }));
        return;
      }
      const odds = drawQuestion(data.cards,prompt,previousDraw);
      if (odds) {
        drawContext.current = {revision:deck.revision, prompt: /odds|chances?|probability|how often|how likely/i.test(prompt) ? prompt : previousDraw};
        say([...msgs, {role:"assistant",content:odds,mode:"local"}]);
        return;
      }
    }
    const mission=!choice&&coach.prepare(prompt)
    if(mission){
      busy(true);say(msgs);setWork("Checking this deck and your preferences…")
      try{
        const content=await mission(ready)
        say([...msgs,{role:"assistant",mode:"local",content}])
      }catch(e){
        say([...msgs,{role:"assistant",mode:"local",content:e instanceof Error?e.message:"I couldn’t finish the checks. Your deck is unchanged."}])
      }finally{
        busy(false);setWork("")
        if(!/^(?:preview|apply|pick|cart|buy|add|purchase)\b/i.test(prompt))requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const answer=coachAnswer.current
          if(!answer)return
          const box=answer.getBoundingClientRect()
          if(box.top<84||box.bottom>window.innerHeight)answer.scrollIntoView({block:"start",behavior:"instant"})
        }))
      }
      return
    }
    const trial=experimentRequest(prompt)
    if(trial){
      if(trial.goal)prioritize(trial.goal)
      if(trial.lane)style.setLane(trial.lane)
      if(trial.budget!==null){style.setBudget(trial.budget);limitTrials(k=>k+1)}else limitTrials(coach.session?.rules.cap!=null||coach.session?.rules.owned?1:0)
      preview(null);pack(null)
      experiment()
      const past=data.replays?.filter(e=>e.base.valid&&e.variant.valid)??[]
      const game=past.find(e=>e.note.includes("Named stack action")&&!e.note.includes("in 0/"))??past[0]
      const answer=trial.history?(game?past.length+(past.length===1?" replay":" replays")+" for this exact list. "+game.out+" → "+game.add+". "+game.note:"No verified multiplayer replay matches this list. You can still inspect paired opening hands."):"Compare "+(trial.goal?.toLowerCase()??"single-card")+" changes"+(trial.lane?" against "+trial.lane.toLowerCase():"")+(trial.budget!==null?" with a $"+trial.budget+" limit. Showing confirmed upgrades within budget":"")+". Review one swap at a time."
      say([...msgs,{role:"assistant",content:answer,mode:"local"}])
      return
    }
 const directCommand=bridge.command(prompt);
    if (directCommand) {
      view("Deck");
      say([...msgs, { role: "assistant", content: directCommand, mode: "local" }]);
      return;
    }
    const theme = readTheme(prompt);
    if (theme) {
      say(msgs);
      busy(true);
      preview(null);
      pack(null);
      view("Deck");
      try {
        setWork("Checking " + theme.from + " in your library and command zone…");
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const count = data.cards.filter(
          (c) =>
            !c.isCommander &&
            c.typeLine.toLowerCase().split("—")[1]?.split(/\s+/).includes(theme.from.replace(/s$/, "")),
        ).length;
        setWork(
          (count ? count + " matches. " : "") +
            "Searching the paper catalog for " +
            theme.to +
            ", checking commander abilities and color identity…",
        );
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, revision: deck.revision, locked, choice }),
        });
        const body = await res.json();
        if (!res.ok) throw Error(body.error || "The catalog did not return a plan.");
        if (body.kind === "commander-conflict") {
          decide({ result: body, prompt, locks: JSON.stringify(locked) });
          say([
            ...msgs,
            { role: "assistant", mode: "local", content: body.explanation + " " + body.question },
          ]);
          return;
        }
        const draft = body as Redesign;
        if (draft.revision !== deck.revision)
          throw Error("The list changed. Ask again with the latest deck.");
        setWork("Checking " + draft.changes.length + " changes against the new curve and support roles…");
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await coach.checkAdditions(draft.cards.filter(card=>draft.changes.some(change=>change.add===card.name)))
        const after = diagnose(draft.cards, target, null);
        setProposal({ draft, after, locks: JSON.stringify(locked), target });
        say([
          ...msgs,
          {
            role: "assistant",
            mode: "local",
            content:
              "I found " +
              draft.considered +
              " eligible " +
              draft.request.to +
              " creatures and drafted " +
              draft.changes.length +
              " changes. Review the game plan and swaps before applying.",
          },
        ]);
      } catch (error) {
        say([
          ...msgs,
          {
            role: "assistant",
            mode: "local",
            content: error instanceof Error ? error.message : "Could not check the card catalog.",
          },
        ]);
      } finally {
        busy(false);
        setWork("");
      }
      return;
    }
    const q = prompt
      .trim()
      .toLowerCase()
      .replace(/[’]/g, "'")
      .replace(/[?.!]+$/, "");
    const respond = (content: string, where?: Tab) => {
      if (where) view(where);
      say([...msgs, { role: "assistant", mode: "local", content }]);
    };
    if (plan?.out && after) {
      const removed = plan.out;
      if (
        /^(?:why(?: this| that)?(?: cut| swap| change)?|what (?:do|would|will) (?:i|we) (?:lose|give up|gain)|what(?:'s| is) the (?:tradeoff|trade-off|downside|cost)|compare (?:them|those|the two))$/.test(
          q,
        )
      ) {
        const diffs = d.groups.flatMap((g, i) =>
          g.total === after.groups[i].total ? [] : [g.job + " " + g.total + " → " + after.groups[i].total],
        );
        if (d.setup != null && after.setup != null && d.setup !== after.setup)
          diffs.push("two lands and ramp in nine " + pct(d.setup) + " → " + pct(after.setup));
        const lost = d.links
          .filter((link) => link.from === removed.name || link.to === removed.name)
          .map((link) => (link.from === removed.name ? link.to : link.from));
        const link = [...new Set(lost)].slice(0, 2);
        respond(
          [
            q.startsWith("why") ? plan.reason.split("Giving up ")[0].trim() : "",
            "You give up " + removed.name + ". " + (removed.oracleText || removed.typeLine),
            "You gain " + plan.add.name + ". " + (plan.add.oracleText || plan.add.typeLine),
            diffs.length
              ? diffs.join(" · ") + "."
              : "The tracked role counts and early setup odds stay the same.",
            link.length ? "Check the lost connections with " + link.join(" and ") + "." : "",
            "This is still a preview. You can say “keep that card” or “show another option”.",
          ]
            .filter(Boolean)
            .join(" "),
          "Tune",
        );
        return;
      }
      const keepCut =
        /^(?:keep (?:it|that|that one|that card|the original|the original card)|don'?t cut (?:it|that|that one)|try (?:another|a different) cut)$/.test(
          q,
        );
      if (
        keepCut ||
        /^(?:(?:show|give|suggest|try)(?: me)? )?(?:another|a different|one more) (?:option|suggestion|swap|idea|alternative)$/.test(
          q,
        )
      ) {
        const pins = keepCut ? [...new Set([...locked, removed.name])] : locked;
        if (keepCut) lock(pins);
        const role = d.groups.find((g) => g.job === goal);
        const protect = role ? [...pins, ...role.matches.map((c) => c.name)] : pins;
        const pool = keepCut
          ? [plan.add]
          : (pending?.owned ?? data.pool).filter((c) => c.key !== plan.add.key);
        const next = planChanges({ ...data, pool }, target, goal, protect, "").find(
          (p) => p.out && !protect.includes(p.out.name) && (!role || jobsOf(p.add).includes(role.job)),
        );
        const prefix = keepCut ? "Keeping " + removed.name + ". " : "";
        pick("");
        if (next?.out) {
          if (pending?.owned) {
            preview({ ...pending, plan: next });
            view("Tune");
          } else stage(next, keepCut ? pending!.pairs : data.pairs);
          respond(prefix + "Preview " + next.out.name + " → " + next.add.name + ". " + next.reason);
        } else {
          if (keepCut) preview(null);
          respond(
            prefix +
              "I couldn’t verify a different swap for this goal with the current pins. Your list is unchanged.",
            "Tune",
          );
        }
        return;
      }
    }
    const library = data.cards.filter((c) => !c.isCommander);

    if (
      /\b(?:my binder|my collection|already own|i own|owned cards)\b/.test(q) &&
      /\b(?:improve|upgrade|swap|suggest|tune|recommend|add more|better|alternatives?)\b/.test(q) &&
      !/\bto (?:my |the )?(?:collection|binder)$/.test(q)
    ) {
      busy(true);
      say(msgs);
      setWork("Comparing your binder with the deck’s mana, roles and card connections…");
      try {
        const role = /draw|refill/.test(q)
          ? "Draw"
          : /ramp|accelerat/.test(q)
            ? "Ramp"
            : /interaction|removal|answers/.test(q)
              ? "Answers"
              : /protection/.test(q)
                ? "Protection"
                : /recursion|recovery/.test(q)
                  ? "Recovery"
                  : undefined;
        const res = await fetch(endpoint + "&owned=1&goal=" + (role ?? "Balance"), { cache: "no-store" });
        if (!res.ok) throw Error("I couldn’t verify your binder. I haven’t suggested unowned cards.");
        const evidence: Evidence = await res.json();
        if (evidence.revision !== deck.revision)
          throw Error("The list changed. Ask again on the latest revision.");
        evidence.pool = evidence.pool.filter((c) => !cautionFor(feed.rows, c.name));
        const pins = [
          ...locked,
          ...(role ? library.filter((c) => jobsOf(c).includes(role)).map((c) => c.name) : []),
          ...library.filter((c) => q.includes("keep " + c.name.toLowerCase())).map((c) => c.name),
        ];
        const option = planChanges(evidence, target, role ?? "Balance", pins, "").find(
          (p) => !role || jobsOf(p.add).includes(role),
        );
        if (!option) {
          preview(null);
          respond(
            "I found no verified upgrade among " +
              evidence.pool.length +
              " eligible binder candidates for this goal and your pins. Your deck is unchanged.",
          );
          return;
        }
        prioritize(role ?? "Balance");
        pick("");
        pack(null);
        preview({ plan: option, pairs: evidence.pairs, rev: deck.revision, owned: evidence.pool });
        view("Tune");
        respond(
          "From your binder, " +
            (option.out?.name ?? "Open slot") +
            " → " +
            option.add.name +
            ". " +
            option.reason +
            " This preview leaves your collection unchanged.",
        );
      } catch (e) {
        respond(e instanceof Error ? e.message : "Couldn’t read your binder.");
      } finally {
        busy(false);
        setWork("");
      }
      return;
    }
    if (
      /(?:worth|value|most expensive|priciest|most valuable)/.test(q) &&
      /\b(?:my binder|my collection)\b/.test(q) &&
      !/\bdeck\b/.test(q)
    ) {
      busy(true);
      say(msgs);
      setWork("Checking saved market prices by printing…");
      try {
        const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/collection/value?game=magic", {
          cache: "no-store",
        });
        const value = await res.json();
        if (!res.ok || !value.tcgLowTotal) throw Error("No verified binder total is available right now.");
        const amounts = new Map<string, number>(
          (value.lines ?? []).map((p: { id: string; price: number }) => [p.id, p.price]),
        );
        const best = (bridge.records ?? [])
          .filter((c) => c.status === "owned" && amounts.has(c.id))
          .sort((a, b) => amounts.get(b.id)! - amounts.get(a.id)!)
          .slice(0, 3);
        respond(
          "Estimated binder value $" +
            Number(value.tcgLowTotal).toFixed(2) +
            " for " +
            value.pricedCards +
            " of " +
            value.cardCount +
            " rows. " +
            (best.length
              ? "Highest unit prices include " +
                best.map((c) => c.displayName + " $" + amounts.get(c.id)!.toFixed(2)).join(", ") +
                ". "
              : "") +
            (value.checkedAt ? "Last checked " + new Date(value.checkedAt).toLocaleString() + ". " : "") +
            "Some listings use last known prices. This is not a buyback quote.",
        );
      } catch (e) {
        respond(e instanceof Error ? e.message : "Couldn’t check binder value.");
      } finally {
        busy(false);
        setWork("");
      }
      return;
    }
    const quantity = (cs: Piece[]) => cs.reduce((n, c) => n + c.quantity, 0);
    if (
      d.setup != null &&
      /\b(?:odds|chance|chances|how often|probability)\b/.test(q) &&
      /\blands?\b/.test(q) &&
      /\bramp\b/.test(q) &&
      !/[13456789]|mulligan|opening hand|exactly|without/.test(q)
    ) {
      respond(
        "In the first nine cards, " +
          pct(d.setup) +
          " for at least two land options and a separate ramp card costing two or less. I counted " +
          d.lands +
          " land options and " +
          quantity(d.rampCards) +
          " cheap ramp cards. This is draw access before mulligans. Check colors and tapped lands before keeping.",
        "Report",
      );
      return;
    }
    if (
      /^(?:please |can you )?(?:draw|deal|show|give)(?: me)? (?:a |an |my |a new )?(?:seven|7|opening hand|sample hand|test hand)(?: cards?)?$/.test(
        q,
      )
    ) {
      if (d.n < 7) {
        respond("There are fewer than seven cards in the library.");
        return;
      }
      const hand = handRef.current?.();
      respond(
        hand?.length === 7
          ? "I dealt " +
              hand.filter((c) => c.land).length +
              " lands in seven cards. " +
              hand.map((c) => c.name).join(" · ")
          : "Open the deck and choose Draw seven.",
        "Deck",
      );
      jump();
      return;
    }
    if (
      /^(?:what(?:'s| is) (?:my |the |this deck's )?|show (?:me )?(?:the |my )?|explain (?:my |the )?)?(?:structure score|score|deck score)(?: mean)?$|^(?:score|grade|rate|evaluate) (?:it|this|my deck|this deck|the deck)$|what does .*structure (?:score|scrore) mean/.test(
        q,
      )
    ) {
      respond(
        ready
          ? "Structure is " +
              d.score +
              "/100. It measures land and color access, cheap plays, role coverage and connected cards. It does not predict win rate. " +
              weakest.job +
              " has " +
              weakest.total +
              " cards against a guide of " +
              weakest.target +
              "."
          : "Finish the list and clear legality flags to get a structure score.",
        "Report",
      );
      return;
    }
    if (
      /(?:odds|probability|chances?|how likely)/.test(q) &&
      /\blands?\b/.test(q) &&
      /opening|seven|hand|turn (?:3|three)|third land/.test(q) &&
      !/\b(?:by turn [4-9]|forest|mountain|island|plains|swamp|untapped|green|blue|black|white|red)\b/.test(q)
    ) {
      const count = q.match(/\b(zero|one|two|three|four|five|six|seven|[0-7]) lands?\b/);
      const needed = count
        ? /\d/.test(count[1])
          ? Number(count[1])
          : ["zero", "one", "two", "three", "four", "five", "six", "seven"].indexOf(count[1])
        : 3;
      const seen = /turn (?:3|three)|third land/.test(q) ? 10 : 7;
      const exactCount = /exactly/.test(q) || needed === 0;
      const pct = chance(d.n, d.lands, seen, needed, exactCount ? needed : seen);
      respond(
        pct == null
          ? "The library is too small for that sample."
          : pct +
              "% for " +
              (exactCount ? "exactly " : "at least ") +
              needed +
              " land options in " +
              seen +
              " cards, using " +
              d.lands +
              " land options in " +
              d.n +
              " cards before mulligans. " +
              (d.flex ? d.flex + " modal lands count as land options." : ""),
        "Draw odds",
      );
      return;
    }
    const howMany = q.match(
      /^(?:tell me )?how many (?:of my )?([a-z'-]+)(?: cards?)?(?: are (?:there )?in (?:the |this |my )?(?:deck|library)| do i (?:have|run)(?: in my deck)?| am i (?:playing|running))?$/,
    );
    if (howMany) {
      const noun =
        (
          { elves: "elf", sorceries: "sorcery", wolves: "wolf", vampires: "vampire" } as Record<
            string,
            string
          >
        )[howMany[1]] ?? howMany[1].replace(/s$/, "");
      const role = d.groups.find(
        (g) => g.job.toLowerCase().replace(/s$/, "") === noun || (noun === "removal" && g.job === "Answers"),
      );
      const matches =
        role?.matches ??
        library.filter((c) => c.typeLine.split("//")[0].toLowerCase().split(/\s+/).includes(noun));
      const leads = data.cards.filter(
        (c) => c.isCommander && c.typeLine.toLowerCase().split(/\s+/).includes(noun),
      );
      if (
        matches.length ||
        leads.length ||
        /^(?:land|creature|artifact|instant|sorcery|enchantment|planeswalker)$/.test(noun)
      ) {
        respond(
          quantity(matches) +
            " " +
            (role?.job ?? howMany[1]) +
            " in your " +
            d.n +
            "-card library" +
            (leads.length ? " plus " + leads.map((c) => c.name).join(" and ") + " in the command zone" : "") +
            ". " +
            (matches.length
              ? "Examples include " +
                matches
                  .slice(0, 4)
                  .map((c) => c.name)
                  .join(", ") +
                "."
              : ""),
          role ? "Report" : "Deck",
        );
        return;
      }
    }
    if (
      /^(?:show|open|check)(?: me)? (?:the |my )?(?:latest )?(?:updates|news|rule changes|ban updates)(?: for (?:my|this) deck)?$/.test(
        q,
      )
    ) {
      respond(
        notices.length
          ? notices[0].title + " — " + notices[0].fact
          : "No matching notices in the current feed.",
        "Updates",
      );
      return;
    }
    if (
      /^(?:show|open|visualize|map)(?: me)? (?:the |my |this )?(?:card map|semantic map|connections|deck map|relationships)$/.test(
        q,
      )
    ) {
      respond(
        "I found " +
          d.links.length +
          " candidate links. " +
          (routes[0]?.title ?? "Select a card to explore its neighbors."),
        "Card map",
      );
      setMapMode("Catalog");
      activate(0);
      setStage(0);
      return;
    }
    if (
      /^(?:what(?:'s| is) my win condition|how (?:do|can|does) (?:i|this deck|we) win(?: with (?:this|my) deck)?|show me a win condition|show me another (?:line|route)|another (?:line|route))$/.test(
        q,
      ) &&
      routes.length
    ) {
      const n = q.includes("another") ? (route + 1) % routes.length : 0;
      setMapMode("Play lines");
      activate(n);
      setStage(0);
      const line = routes[n];
      respond(line.title + ". " + line.steps.join(" ") + " " + line.caveat, "Card map");
      return;
    }
    const pair = d.links
      .filter((link) => [link.from, link.to].every((n) => q.includes(n.toLowerCase().replace(/[’]/g, "'"))))
      .sort((a, b) => b.strength - a.strength)[0];
    if (
      pair &&
      /\b(?:work|interact|synergy|combo|together|trigger|relationship)\b/.test(q) &&
      !/\b(?:swap|replace|cut|rulings?|timing|stack|oracle|rules?|explain|price|resolve|cast|priority)\b/.test(
        q,
      )
    ) {
      respond(
        pair.from + " → " + pair.to + ". " + pair.reason + " This link alone does not establish a loop.",
        "Card map",
      );
      setMapMode("Catalog");
      setSelection(pair.from);
      return;
    }
    if (
      /^(?:suggest|show|give|find|recommend|propose|help|add|improve|increase|boost|make|i need|can you suggest|can you add)\b/.test(
        q,
      ) &&
      !/\b(?:don't|without|keep|instead|except|never|budget|under|avoid|less)\b/.test(q)
    ) {
      const focusGoal: Goal | undefined =
        /\b(?:more |my |better |extra )?(?:card draw|draw power|draw spells|draw engines)\b/.test(q)
          ? "Draw"
          : /\b(?:mana ramp|more ramp|ramp spells|my ramp|ramp package)\b/.test(q)
            ? "Ramp"
            : /\b(?:more removal|more interaction|more answers|my removal|more spot removal)\b/.test(q)
              ? "Answers"
              : /\b(?:more protection|protect my commander|my protection)\b/.test(q)
                ? "Protection"
                : /\b(?:more recursion|more recovery)\b/.test(q)
                  ? "Recovery"
                  : /^(?:suggest|find|recommend|show)(?: me)? (?:one |a )?(?:swap|upgrade)$/.test(q)
                    ? "Balance"
                    : undefined;
      if (focusGoal) {
        const rolePins =
          focusGoal === "Balance"
            ? locked
            : [...locked, ...library.filter((c) => jobsOf(c).includes(focusGoal)).map((c) => c.name)];
        const choices = planChanges(data, target, focusGoal, rolePins, "");
        const quality = (p: Plan) => {
          const t = p.add.oracleText;
          const quick = (p.add.mv ?? 8) <= 3;
          if (focusGoal === "Answers")
            return (
              Number(
                quick && /destroy target (?:nonland )?permanent|exile target (?:nonland )?permanent/i.test(t),
              ) *
                7 +
              Number(quick && /destroy target|exile target/i.test(t)) * 3
            );
          if (focusGoal === "Ramp")
            return Number((p.add.mv ?? 8) <= 2) * 3 + Number(/add |cost .* less/i.test(t));
          if (focusGoal === "Balance")
            return Number(!!p.add.peer?.direct) * 4 + Number(quick && jobsOf(p.add).length > 0) * 2;
          return 0;
        };
        choices.sort((a, b) => quality(b) - quality(a));
        const suggestion = choices.find(
          (p) =>
            p.out &&
            (focusGoal === "Balance" ||
              (jobsOf(p.add).includes(focusGoal) && !jobsOf(p.out).includes(focusGoal))),
        );
        if (suggestion?.out) {
          pick("");
          prioritize(focusGoal);
          stage(suggestion);
          const role = d.groups.find((g) => g.job === focusGoal);
          const intro = role ? role.job + " " + role.total + " → " + (role.total + 1) + ". " : "";
          respond(
            intro +
              suggestion.out.name +
              " → " +
              suggestion.add.name +
              ". " +
              suggestion.reason +
              " Review the comparison before applying.",
          );
          return;
        }
        tune(focusGoal);
        respond(
          "I couldn’t verify a net gain for " +
            focusGoal +
            " within your current pool and pins. Compare the available candidates in Tune.",
        );
        return;
      }
    }

    const recovery = recoveryAdvice(data.cards, prompt);
    if (recovery) {
      say([...msgs, { role: "assistant", mode: "local", content: recovery }]);
      return;
    }
    if (/hidden pick|missing link|surprise me/i.test(prompt) && !wildcards.length) {
      say([
        ...msgs,
        {
          role: "assistant",
          mode: "local",
          content:
            "I couldn’t verify a new card that connects two cards in this list. Ask me to show a hidden line to explore cards already in the deck.",
        },
      ]);
      return;
    }
    if (
      /^(?:(?:please )?(?:check|show|explain|tell me|what(?:'s| is)?|why|which|how)[^.!?]{0,65}\bbracket\b|bracket\b)/i.test(
        prompt.trim(),
      ) &&
      !/\b(?:reduce|lower|raise|change|swap|tune|improve|build|make|into|reach|cut|add)\b/i.test(prompt)
    ) {
      showEvidence();
      say([...msgs, { role: "assistant", mode: "local", content: rating.description }]);
      return;
    }

    if (/news|unbanned|banned|new rules/i.test(prompt)) view("Updates");
    say(msgs);
    if (/hidden pick|missing link|surprise me/i.test(prompt) && wildcards.length) {
      const pick = wildcards.find((c) => c.add !== plan?.add.name) ?? wildcards[0];
      stage(pick.plan);
      say([
        ...msgs,
        {
          role: "assistant",
          content:
            pick.from +
            " → " +
            pick.add +
            " → " +
            pick.to +
            ". " +
            pick.ability +
            " Check whether this works at your table. I opened a swap so you can replay the same hand with both lists.",
        },
      ]);
      return;
    }
    if (/hidden|show me a line|tell me a story|show me a combo|show the map/i.test(prompt) && routes.length) {
      const n = /another|next/i.test(prompt) ? (route + 1) % routes.length : 0;
      const line = routes[n];
      setMapMode("Play lines");
      activate(n);
      setStage(0);
      view("Card map");
      say([
        ...msgs,
        { role: "assistant", content: line.title + "\n" + line.steps.join(" ") + " " + line.caveat },
      ]);
      return;
    }
    if (/last game|game log|my results|my games/i.test(prompt)) {
      view("Report");
      say([
        ...msgs,
        {
          role: "assistant",
          content:
            historySummary ||
            "Open After a game on the Report and record your first result at this table size.",
        },
      ]);
      return;
    }
    const swap = prompt
      .trim()
      .match(
        /^(?:please |can you |could you )?(?:swap|replace)(?: out)? (.+?) (?:for|with|->|→) (.+?)[?.!]?$/i,
      );
    const addition = /\b(?:binder|collection|cart)\b/i.test(prompt)
      ? null
      : prompt.trim().match(/^add (.+?)[?.]?$/i);
    if (swap || addition) {
      const out = swap ? options.find((c) => c.name.toLowerCase() === swap[1].toLowerCase()) : undefined;
      if ((swap && !out) || (!swap && size >= 100) || size > 100) {
        say([
          ...msgs,
          {
            role: "assistant",
            content: swap
              ? "Choose an unlocked single copy in your library. Use the full card name."
              : "Your list is full. Try “Replace CARD with CARD”.",
          },
        ]);
        return;
      }
      await exact(swap?.[2] ?? addition![1], out?.name ?? "", msgs);
      return;
    }
    busy(true);
    const intent: Goal | undefined = /draw|refill/i.test(prompt)
      ? "Draw"
      : /ramp|faster/i.test(prompt)
        ? "Ramp"
        : /removal|answer|interaction/i.test(prompt)
          ? "Answers"
          : /protect/i.test(prompt)
            ? "Protection"
            : /synerg|connect/i.test(prompt)
              ? "Connections"
              : /bracket/i.test(prompt) && d.conflicts.length
                ? "Bracket"
                : undefined;
    const keep = /\bkeep |don.t cut |avoid cutting /i.test(prompt)
      ? options.filter((c) => prompt.toLowerCase().includes(c.name.toLowerCase())).map((c) => c.name)
      : [];
    const pins = [...locked, ...keep];
    if (keep.length) lock(pins);
    const proposed = coach.session ? (coach.report?.choices.map(c=>c.trial.plan)??[]) :
      intent || keep.length
        ? planChanges(data, target, intent ?? goal, pins, keep.includes(focus) ? "" : focus)
        : plans;
    const proposals = proposed.map((p,i) => ({
      out: p.out?.name ?? "Open slot",
      in: p.add.name,
      reason: coach.report?.choices[i] ? choiceEvidence(coach.report.choices[i]) : p.reason.slice(0, 390),
    }));
    try {
      if (!resultsMemory.ready) throw Error("Your conversation is still loading. Try again in a moment.");
      const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memoryScope:resultsMemory.scope,
          deckId: deck.deckId,
          revision: data.revision,
          locked: pins,fitEvidence:currentFit(),
          activePlan:coach.session?.rules,
          summary: (handSummary() + brief).slice(0, 1150),
          proposals,
          messages: msgs.slice(-12).map((m) => ({ role: m.role, content: (m.modelText??m.content).slice(0, 1900) })),
        }),
      });
      const answer = await res.json();
      if (resetSeen.current !== resultsMemory.resetKey) return;
      if (res.status===409 && answer.memoryChanged===true) { resultsMemory.invalidate(); return; }
      if (!res.ok) throw Error(answer.error || "Please try again.");

      if (
        answer.decision?.kind === "commander-conflict" &&
        answer.themePrompt &&
        answer.decision.revision === deck.revision
      ) {
        preview(null);
        pack(null);
        view("Deck");
        decide({ result: answer.decision, prompt: answer.themePrompt, locks: JSON.stringify(pins) });
        say([...msgs, { role: "assistant", content: answer.reply, mode: "model" }]);
        return;
      }
      const aim = deckIntent(prompt, answer.intent);
      const action = answer.action;
      if (
        action &&
        action.revision === deck.revision &&
        Array.isArray(action.cards) &&
        ["cart", "clone", "binder", "select", "removeBinder"].includes(action.type)
      ) {
        const content = await bridge.fromCoach({
          type: action.type,
          cards: action.cards,
          missing: /missing|still need|don.t own/i.test(prompt),
        });
        view("Deck");
        say([...msgs, { role: "assistant", content, mode: answer.mode }]);
        return;
      }
      if (answer.grounded || answer.sources?.length) {
        say([
          ...msgs,
          { role: "assistant", content: answer.reply, mode: answer.mode, sources: answer.sources },
        ]);
        if (!Number.isInteger(answer.proposalIndex)) return;
      }
      const direct: Partial<Record<DeckIntent, string>> = {
        score: ready
          ? "Structure " +
            d.score +
            "/100. Check the table flags below, or run the full review for a grade and win conditions."
          : "Complete the list and check legality before grading.",
        sell: "Match this deck to owned copies in your binder, then review the sale draft.",
        buy: "Check the store’s available copies against the cards you already own.",
        matchup: "Choose a threat and a turn. The table below shows how often you draw potential answers.",
        improve: "Compare the suggested swaps below or run a full review with this request.",
      };
      say([
        ...msgs,
        {
          role: "assistant",
          mode: answer.mode,
          nextCheck:answer.nextCheck,
          sources: answer.sources,
          content:
            answer.mode === "model"
              ? answer.reply
              : /^(?:score it|improve it|buy it|sell it|test a matchup)$/i.test(prompt.trim())
                ? (direct[aim] ?? answer.reply)
                : answer.reply,
        },
      ]);
      dispatch({ intent: aim, question: prompt, rev: data.revision });
      if (aim === "score") view("Report");
      if (aim === "map") view("Card map");
      if (aim === "matchup") view("Matchups");
      if (aim === "improve") view("Tune");
      if (
        (aim === "improve" || aim === "ask") &&
        Number.isInteger(answer.proposalIndex) &&
        proposed[answer.proposalIndex]
      ) {
        prioritize(intent ?? goal);
        await coach.checkAdditions([proposed[answer.proposalIndex].add]);
        stage(proposed[answer.proposalIndex],coach.report?.pairs??data.pairs);
      }
    } catch (e) {
      say([
        ...msgs,
        { role: "assistant", content: e instanceof Error ? e.message : "Connection lost. Please retry." },
      ]);
    } finally {
      busy(false);
    }
  }
  const bundleId="deck-changes-"+deck.deckId;

  const [agentTurn, setAgentTurn] = useState<{ revision:number; at:number; references?:DiscussionCard[]; graded?:boolean; events?:Tool; shelfCart?:Tool; artwork?:Tool; actions:WorkshopAction[]; patch?:import("@/lib/store-inventory/interpret-inventory-query").InterpretedPatch; question:string; status?:string }>();
  useEffect(() => {
    if (resetSeen.current !== resultsMemory.resetKey||deckResetSeen.current!==deckMemory.resetKey) {
      resetSeen.current = resultsMemory.resetKey;
      deckResetSeen.current=deckMemory.resetKey;
      updateThread([]);
      setStockPreview(undefined);
      setAgentTurn(undefined);
      dispatch(null);
      drawContext.current = null;
      ++compareTicket.current;
      discuss(null);
    }
    return () => requestInFlight.current?.abort();
  }, [resultsMemory.resetKey,deckMemory.resetKey]);
  const currentRevision=useRef(deck.revision);
  useEffect(()=>{currentRevision.current=deck.revision},[deck.revision]);
  const [written,writeReport]=useState<{revision:number;body:string}>();
  const originalNotes="";
  async function converse(question:string,report=false) {
    if(!conversationReady||!pinsReady||requestInFlight.current||waiting||stale||!question.trim())return;
    if(decision&&commanderReply(question,decision.result)){await ask(question);return}
    const revision=deck.revision;
    const messages:Message[]=[...thread,{role:"user",content:question.trim()}];
    type("");say(messages);busy(true);setWork("");
    setAgentTurn(undefined);dispatch(null);
    const recalled = resultsMemory.begin();
    const localDeck=deckMemory.begin();
    // Keep the last submitted pair while scoped memory is still syncing.
    // modelText never contains client-rendered balances or inventory results.
    const lastAnswer=thread.at(-1),lastPrompt=thread.at(-2);
    const localPair=lastAnswer?.role==="assistant"&&lastAnswer.modelText&&lastPrompt?.role==="user"?
      [{role:"user" as const,content:lastPrompt.content},{role:"assistant" as const,content:lastAnswer.modelText}]:[];
    const recent=deckMemory.history;
    const pendingPair=localPair.length&&recent.at(-2)?.content!==lastPrompt?.content;
    const {history,earlier}=deckDialogue(resultsMemory.history,pendingPair?[...recent,...localPair]:recent);
    const notes=[...new Set([...recalled.notes,...localDeck.notes])].slice(-12);
    const remember=(reply:string,actions:Tool[]=[])=>{
      deckMemory.rememberDeck(question.trim(),reply,actions);
      resultsMemory.rememberTurn(question.trim(),reply,deck.commander.name);
    };
    const controller = new AbortController();
    requestInFlight.current = controller;
    const candidates = coach.session ? (coach.report?.choices.map(c=>c.trial.plan) ?? []) : plans;
    // Keep the exact visible numbering so "the second one" stays unambiguous.
    // The current unsaved pick is sent separately in the conversation summary.
    const proposals = candidates.slice(0,5)
      .map(p=>{
        const tested = coach.report?.choices.find(c=>c.trial.plan.add.key===p.add.key && c.trial.plan.out?.key===p.out?.key);
        // Keep supply, ownership and live prices inside the account view.
        const reason = tested ? [tested.check, tested.proof.evidence, tested.advice.reason, ...tested.advice.risks, tested.replay].filter(Boolean).join(" ") : p.reason;
        return { out:p.out?.name??"Open slot", in:p.add.name, reason:reason.slice(0,390) };
      });
    try{
      const offered =
        thread.at(-1)?.role === "assistant" &&
        thread.at(-1)?.content.includes(STOCK_ASK);
      if (wantsAddThose(question) && offered && stockCards.length) {
        const have = new Set(deck.cards.map((c) => c.name.toLowerCase()));
        have.add(deck.commander.name.toLowerCase());
        if(deck.partner)have.add(deck.partner.name.toLowerCase());
        const picks = stockCards.filter((p) => !have.has(p.name.toLowerCase()));
        const free=deckLibrarySizeV1(deck)-mainboardLibraryCountV1(deck);
        if(picks.length>free){
          say([...messages,{role:"assistant",content:"You have "+Math.max(0,free)+" open slots. Which cards should we cut to make room for "+picks.map(c=>c.name).join(", ")+"?"}]);
          return;
        }
        if (!picks.length) {
          say([...messages, { role: "assistant", content: "Those cards are already in this deck." }]);
        } else if (
          editor.applyOps(
            picks.map((p) => ({
              op: "addCard" as const,
              oracleId: p.oracleId,
              name: p.name,
              board: "mainboard" as const,
              copies: 1,
              isLand: p.land,
            })),
            {
              undo: picks.map((p) => ({
                op: "removeCard" as const,
                cardKey: deckCardKeyV1({ oracleId: p.oracleId, name: p.name }),
              })),
              message: "Added " + picks.length + " cards. Undo removes them.",
            },
          )
        ) {
          setStockPreview(undefined);
          say([
            ...messages,
            { role: "assistant", content: "Added " + picks.map((p) => p.name).join(", ") + " to the deck." },
          ]);
        } else {
          say([
            ...messages,
            { role: "assistant", content: "Those cards could not be added. Ask again after the deck finishes saving." },
          ]);
        }
        return;
      }
      if (wantsStoreAdds(question)) {
        setStockPreview(undefined);
        const res = await fetch(
          "/api/store/" + encodeURIComponent(slug) + "/professor/deck-editor/stock-adds",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              identity: deckColorIdentityV1(deck),
              commanders: [deck.commander.name, deck.partner?.name].filter((name): name is string => !!name),
              names: [deck.commander.name, ...deck.cards.map((c) => c.name)],
            }),
          },
        );
        const body = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!res.ok || !Array.isArray(body?.cards))
          throw new Error(typeof body?.error === "string" ? body.error : "I couldn’t check the shop just now.");
        const cards = body.cards as StockOffer[];
        if(currentRevision.current!==revision)throw Error("The deck changed. Ask again for fresh suggestions.");
        setStockPreview({revision,cards});
        say([
          ...messages,
          {
            role: "assistant",
            content: cards.length
              ? "These are in stock and fit this commander.\n\n" + STOCK_ASK
              : "None of the cards that fit this commander are in stock.",
          },
        ]);
        return;
      }
      const result=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/coach",{
        method:"POST",headers:{"Content-Type":"application/json"},
        signal:controller.signal,
        body:JSON.stringify({assistant:true,report,tuning:{goal,target},displayed:agentTurn?.revision===revision&&agentTurn.at===thread.length?agentTurn.references?.map(c=>c.name):undefined,fitEvidence:currentFit(),recentResults:recalled.context,deckId:deck.deckId,revision,locked,activePlan:coach.session?.rules,
          memoryScope:recalled.scope,deckMemoryScope:localDeck.scope,savedResults:recalled.saved,suggestedChanges:localDeck.changes,shoppingDraft:recalled.shoppingDraft,memoryNotes:notes,deckNotes:localDeck.notes,earlier,sharedHistoryCount:history.length,
          
          summary: ("Current tuning priority "+goal+", bracket target "+target+". Structure "+(ready?d.score:"pending")+", Fit Check "+(fitSummary.score??"pending")+". "+(preference?"Player's Deck Fit preference (data): "+JSON.stringify(preference)+". ":"")+handSummary()+ "Current selection: "+bridge.selected.map(c=>c.name).join(", ")+". "+
            (pending?.rev===revision?"Unsaved swap: "+(pending.plan.out?.name??"open slot")+" → "+pending.plan.add.name+". ":"")+
            "Current page: "+tab+". "+brief).slice(0,1150),
          messages:[...history.map(m=>({role:m.role,content:m.content.slice(0,1900)})),{role:"user",content:question.trim().slice(0,1900)}],proposals})
      });
      const answer=await result.json();
      if(controller.signal.aborted) return;
      if(result.status===409 && answer.memoryChanged===true){
        resultsMemory.invalidate();deckMemory.invalidate();return;
      }
      if(!result.ok||typeof answer.reply!=="string"||!answer.reply.trim())throw Error(answer.error||"The Professor couldn’t finish the request.");
      if(currentRevision.current!==revision)throw Error("The deck changed. Ask again to use the latest cards.");
      if(report&&answer.mode==="model"){
        remember(answer.reply);
        writeReport({revision,body:answer.reply});
        say([...messages,{role:"assistant",mode:"model",content:"The written review is on the Report tab for revision "+revision+".",modelText:answer.reply.slice(0,1850)}]);
        view("Report");jump();return;
      }
      const direct=answer.mode==="local"&&Array.isArray(answer.tools)&&answer.tools.length===1&&
        answer.tools[0]?.type==="artwork"&&!!answer.tools[0].catalogSearch;
      const actions=estimateDisplay((answer.mode==="model"||direct)&&Array.isArray(answer.tools)?answer.tools:[],question);

      const results:string[]=[];
      const next:Tool[]=[];
      for(const t of actions){
        if(t.type==="reference"||t.type==="artwork"||t.type==="events"||t.type==="shelfCart"||resultAction(t))continue;
        if(t.type==="purchases")results.push(await recentPurchases(slug,t.cards));
        else if(t.type==="binderStats")results.push(bridge.command("What percentage of this deck do I own?")??"Open your binder to check the full collection.");
        else if(t.type==="credit"){results.push(await creditMessage(slug))}
        else if(t.type==="hold"){results.push(pickupInstructions);next.push(t)}
        else if(t.type==="inspect"){
          if(!bridge.records) results.push("I couldn’t load your binder. Retry before checking ownership.");
          else if(t.scope==="named") {
            try { results.push(await bridge.inspectNamed(t)); }
            catch { results.push("I couldn’t verify stock for those names. Try again before adding to your cart."); }
          } else results.push(inspectRows(t,bridge.rows,bridge.selected.map(c=>c.name),!!tools?.store?.inventoryByName));
        }else if(t.type==="firstBuy"){
          const suggestion=bridge.command("What should I buy first"+(t.maxSubtotal==null?"":" up to $"+t.maxSubtotal.toFixed(2))+"?");
          if(suggestion)results.push(suggestion);
        }else if(t.type==="odds"){
          const odds=drawQuestion(data.cards,question,thread.findLast(m=>m.role==="user")?.content);
          if(odds)results.push(odds);else next.push({type:"view",page:"Draw odds",cards:[]});
        }else next.push(t);
      }
      if(controller.signal.aborted)return;
      if(currentRevision.current!==revision)throw Error("The deck changed. Ask again to use the latest cards.");
      const grouped=groupWorkshopActions(next,bridge.selected.map(c=>c.name),data.cards);
      const displayed=Array.isArray(answer.references)?answer.references.map((c:DiscussionCard)=>c.name):[];
      const modelText=(displayed.length?"[Cards shown in order: "+JSON.stringify(displayed)+"]\n":"")+answer.reply;
      if(answer.mode==="model"||direct){
        recalled.accept(actions,answer.remembered);
        // Account balances, binder details and live offers remain in this tab.
        remember(modelText,actions);
      }
      const content=[actions[0]?.numbersOnly?"":answer.reply,...results,...grouped.rejected].join("\n\n");
      say([...messages,{role:"assistant",content,mode:answer.mode,modelText}]);
      setAgentTurn({revision,at:messages.length+1,references:answer.references,events:actions.find(t=>t.type==="events"),shelfCart:actions.find(t=>t.type==="shelfCart"),artwork:actions.find(t=>t.type==="artwork"),actions:grouped.actions,question,patch:answer.patch});
    } catch(e) {
      if (!controller.signal.aborted) say([...messages,{role:"assistant",content:e instanceof Error?e.message:"Please retry."}]);
    } finally {
      if (requestInFlight.current===controller) {
        requestInFlight.current=null;
        setWork("");busy(false);
      }
    }
  }

  async function runTool(t:WorkshopAction) {
    if(!agentTurn||agentTurn.revision!==deck.revision||agentTurn.at!==thread.length||waiting||stale)return;
    const status=(message:string)=>setAgentTurn({...agentTurn,status:message});
    const names=t.scope==="selection"?bridge.selected.map(c=>c.name):t.cards;
    if(t.scope==="selection"&&!names.length)return status("Select the cards to use first.");
    const kind=t.type==="hold"?"cart":t.type;
    if(kind==="undo"||kind==="redo"){
      if(kind==="undo"?!editor.canUndo:!editor.canRedo)return status("No deck edit is available to "+kind+" in this session.");
      preview(null);pack(null);writeReport(undefined);
      if(kind==="undo")editor.undo();else editor.redo();
      return;
    }
    if(kind==="leader"){
      const proposal=leaderExchange(deck,t,locked);
      if(!proposal||coach.session?.rules.reject.includes(names[0])||cautionFor(feed.rows,names[0]))
        return status("Review the current commander, card protections and restrictions before switching.");
      if(editor.applyOps(proposal.ops,{undo:proposal.undo,message:proposal.message})){
        preview(null);pack(null);writeReport(undefined);view("Deck");
        setAgentTurn({...agentTurn,revision:deck.revision+1,actions:[],status:proposal.message});
      }else status("I couldn’t apply this change. Review the deck and try again.");
      return;
    }
    if(kind==="plan"){
      const nextGoal=t.goal??goal;
      const nextTarget=t.target??target;
      if(coach.session)coach.adjust(nextGoal,nextTarget);
      else {prioritize(nextGoal);aim(nextTarget)}
      preview(null);pack(null);pick("");writeReport(undefined);
      status("Tuning for "+nextGoal+" · Bracket "+nextTarget+". Cards and protections unchanged.");
      return;
    }
    if(kind==="theme"&&t.brief){
      const brief={...t.brief,table:target};
      if(!changePreference(brief))return status("The theme couldn’t be saved. Check pending edits.");
      preview(null);pack(null);writeReport(undefined);
      setAgentTurn({...agentTurn,revision:deck.revision+1,actions:[],status:"Fit Check theme selected · "+(brief.title||brief.terms)+". Cards unchanged."});
      return;
    }
    if(kind==="grade"){
      const controller=new AbortController();
      requestInFlight.current=controller;
      busy(true);setWork("Rechecking card text, mana, roles and combinations…");
      try{
        const response=await fetch(endpoint,{cache:"no-store",signal:controller.signal});
        const fresh=await response.json();
        if(controller.signal.aborted)return;
        if(!response.ok||!Array.isArray(fresh.cards)||fresh.revision!==deck.revision||currentRevision.current!==deck.revision)
          throw Error("I couldn’t refresh this revision. Reload the deck before trying again.");
        refreshEvidence(fresh);
        check.retry();
        writeReport(undefined);preview(null);pack(null);
        setAgentTurn({...agentTurn,graded:true,status:undefined});
        requestAnimationFrame(()=>coachAnswer.current?.scrollIntoView({block:"center"}));
      }catch(error){if(!controller.signal.aborted)status(error instanceof Error?error.message:"The grade could not be refreshed.")}
      finally{if(requestInFlight.current===controller){requestInFlight.current=null;busy(false);setWork("")}}
      return;
    }
    if(kind==="printing"){
      const choice=resolvePrinting(t,data.cards,fitPrints);
      if(!choice||editor.saving)return status("Review the active theme and printing in Fit Check before applying.");
      const {card,print:p}=choice;
      const row=card.isCommander?[deck.commander,deck.partner].find(c=>c?.name===card.name):deck.cards.find(c=>c.board==="mainboard"&&c.name===card.name);
      if(!row)return status("The card has left this list.");
      const cardKey="cardKey" in row?String(row.cardKey):deckCardKeyV1(row);
      const printing=coachPrinting(p);
      const changed=editor.applyOps([{op:"setPrinting",cardKey,printing}],{
        undo:[{op:"setPrinting",cardKey,printing:row.printing??null}],message:"Changed the deck printing of "+card.name+" to "+t.name+"."});
      if(!changed)status("Printing unchanged. Check the current copy and try again.");
      else setAgentTurn({at:agentTurn.at,question:agentTurn.question,revision:deck.revision+1,actions:[],status:`${card.name} · ${t.name} selected for this deck. Binder unchanged.`});
      return;
    }
    if(kind==="search"){if(!agentTurn.patch)return status("Ask in the binder to narrow these results.");
      try{sessionStorage.setItem("professor-search:"+JSON.stringify([slug,deck.customerId]),JSON.stringify(agentTurn.patch));}
      catch{return status("Open the binder to apply this filter.");}
      window.location.assign("/s/"+encodeURIComponent(slug)+"/collection?find=professor");return;}
    if(t.edits){
      busy(true);setWork("Checking all additions against this list and your limits…");
      try {
        const combined=await planWorkshopEdits(t.edits,data,target,locked,lookupExact,async incoming=>{
          await coach.checkAdditions(incoming);
          if(currentRevision.current!==deck.revision)throw Error("The list changed. Ask again to refresh these actions.");
        });
        preview(null);pack(combined);view("Tune");tell("");
        status("Review all "+combined.swaps.length+" changes together. Applying them creates one undo step. Recheck the bracket afterward for new combos.");
        requestAnimationFrame(()=>document.getElementById(bundleId)?.scrollIntoView({block:"center"}));
      } catch(e){status(e instanceof Error?e.message:"These changes could not be checked. No changes made.")}
      finally{busy(false);setWork("")}
      return;
    }
    if(kind==="swap"||kind==="add"){
      if((kind==="swap"&&!options.some(c=>c.name===names[0]))||(kind==="add"&&full))return status("Choose an available cut first. Protected cards stay in the deck.");
      view("Tune");jump();await exact(names[names.length-1],kind==="swap"?names[0]:"");return;
    }
    if(kind==="view"&&t.page){view(t.page);jump();return}
    if(kind==="protect"){
      const saved=protectNames(names) && await workspace.settled();
      preview(null);pack(null);
      status(saved?"Protected "+names.join(", ")+" for this deck for 30 days.":"I couldn’t confirm that all those cards were protected. Review your deck before tuning.");
      return;
    }
    if(kind==="retheme")return ask("Swap all "+t.from+" for "+t.to);
    if(kind==="compare"){experiment();return}
    if(kind==="practice")return ask("Deal me seven");
    if(kind==="sell")return ask("Sell it");
    if(kind==="lookup")return ask(agentTurn.question);
    if(kind==="build"||kind==="create"){
      const base="/s/"+encodeURIComponent(slug);
      const commander=names[0];
      
      if(kind==="build"||!commander){
        window.location.assign(base+(kind==="build"?"/inventory/professor"+(commander?"?commander="+encodeURIComponent(commander):""):"/decks/new"));return;
      }
      busy(true);setWork("Creating your deck…");
      try{
        const response=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/deck-editor",{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({commanderName:commander,deckName:t.name})
        });
        const created=await response.json();
        if(!response.ok||!created.deck?.deckId)throw Error(created.error||"Couldn’t create the deck.");
        window.location.assign(base+"/decks/"+encodeURIComponent(created.deck.deckId)+"?workshop=1");
      }catch(e){status(e instanceof Error?e.message:"Couldn’t create the deck.")}finally{busy(false);setWork("")}
      return;
    }
    if(kind==="cart"||kind==="binder"||kind==="removeBinder"||kind==="clone"||kind==="cut"||kind==="bench"||kind==="select"){
      if((kind==="cut"||kind==="bench")&&names.some(n=>locked.includes(n)))return status("Your selection includes a protected card.");
      busy(true);
      try{
        const message=await bridge.fromCoach({...t,type:kind,cards:names});
        status(message);
        if(kind==="select"){view("Deck");jump()}
      }catch{status("Couldn’t check those cards. Please retry.")}finally{busy(false)}
    }
  }
  function rematch(changes: Plan[]) {
    if (!ready || !changes.length || !changes.every((c) => c.out)) return null;
    return (
      <Rematch
        slug={slug}
        key={data.revision + changes.map((p) => p.out?.key + p.add.key).join(",")}
        cards={data.cards}
        plans={changes}
        onKeep={(n) => {
          protectNames([n]);
          preview(null);
          pack(null);
          tell("Keeping " + n + ". The remaining suggestions have been recalculated.");
        }}
        onTry={(p) => {
          const next = [...locked, p.out!.name];
          lock(next);
          pick("");
          pack(null);
          const options = planChanges({ ...data, pool: [p.add] }, target, goal, next, "");
          if (options.length) stage(options[0]);
          else {
            preview(null);
            tell(
              "Keeping " +
                p.out!.name +
                ". No other cut looks safe for " +
                p.add.name +
                " under these constraints.",
            );
          }
        }}
      />
    );
  }
  const weakest = [...d.groups].sort((a, b) => a.total / a.target - b.total / b.target)[0];
  const issues = legality.violations;
  const fitSummary=useMemo(()=>deckFit(data.cards,preference,fitPrints,d,deck.fitSuggestion),[data.cards,preference,fitPrints,d,deck.fitSuggestion]);
  const activeRules=coach.session?.rules;
  const manaFix=useMemo(()=>{
    if(stale||alerts.length||!pinsReady||!legality.commanderLegal||activeRules?.owned||activeRules?.cap!=null)return null;
    const protectedCards=[...locked,...(activeRules?.locks??[]),...(activeRules?.protect??[])];
    const screened=activeRules?.reject?.length?{...data,pool:data.pool.filter(c=>!activeRules.reject.includes(c.name))}:data;
    return manaRepair(screened,target,protectedCards);
  },[stale,alerts.length,pinsReady,legality.commanderLegal,data,target,locked,activeRules]);
  const reviewMana = manaFix&&!waiting?()=>{stage(manaFix);jump()}:undefined;
  const ready = d.complete && legality.commanderLegal && !stale && !alerts.length;
  return (
    <>
      {bridge.modal}
      {bridge.feedback}
      {loaded&&<CoachPanel coach={coach} ask={q=>void ask(q)} disabled={waiting||stale}/>}
      {thread.length > 0 && (
        <details className="dr-history">
          <summary>
            This deck session · {Math.ceil(thread.length / 2)} {thread.length > 2 ? "questions" : "question"}
          </summary>
          <div>
            {thread.map((m, i) => (
              <div key={i}>
                <small>
                  {m.role === "user" ? "You" : "Professor"}
                </small>
                <p>{m.content}</p>
              </div>
            ))}
          </div>
        </details>
      )}
      {decision && (
        <CommanderChoice
          decision={decision.result}
          disabled={
            stale || deck.revision !== decision.result.revision || JSON.stringify(locked) !== decision.locks
          }
          choose={(which) => {
            if (which) void ask(decision.prompt, which);
            else {
              decide(null);
              ++compareTicket.current;
              discuss(null);
            }
          }}
        />
      )}
      {proposal && (
        <ThemePreview
          key={thread.length}
          proposal={proposal}
          before={d}
          images={tools?.images}
          cancel={() => setProposal(null)}
          keep={() =>
            void ask(
              "Swap all " +
                proposal.draft.request.from +
                " for " +
                proposal.draft.request.to +
                " and keep my commander",
              "keep",
            )
          }
          blocked={
            stale ||
            deck.revision !== proposal.draft.revision ||
            JSON.stringify(locked) !== proposal.locks ||
            proposal.target !== target
              ? "Deck, goal or pins changed. Ask again before applying."
              : proposal.draft.cards.some((c) => cautionFor(feed.rows, c.name))
                ? "A current ban notice conflicts with this plan. Review Updates first."
                : ""
          }
          apply={() => {
            const change = proposal.draft;
            if (
              editor.applyOps(change.ops, {
                undo: change.undo,
                message: "Applied " + change.changes.length + " changes. Undo restores the previous deck.",
              })
            ) {
              setProposal(null);
              showSwaps(change.changes, change.images);
              pick("");
              setSelection("");
              say([
                ...thread.slice(0, -1),
                {
                  role: "assistant",
                  mode: "local",
                  forCommander: change.cards[0]?.name,
                  content: change.plan.join(" ") + " Check the updated bracket and draw a hand to test it.",
                },
              ]);
              jump();
            }
          }}
        />
      )}
      <div className={"pw-nav dr-tabs" + (awaitingAnalysis ? " dr-tabs--short" : "")} ref={navRef} style={{ scrollMarginTop: 80 }}>
        {visibleTabs
          .map((t) => (
            <button key={t} data-chapter={t} aria-pressed={tab === t} onClick={() => view(t)}>
              <Ink name={t} />
              {tabLabel(t)}
              {t === "Updates" && notices.some((n) => n.cardName) ? " •" : ""}
            </button>
          ))}
        {!awaitingAnalysis && <details className="dr-more" onKeyDown={e=>{if(e.key==="Escape"){e.currentTarget.open=false;e.currentTarget.querySelector("summary")?.focus()}}}>
          <summary>
            <span className="vd-more-title">More</span>
            <span className="vd-more-destination">
              {tab === "Table fit"
                ? "Bracket"
                : tab === "Deck" || tab === "Card map" || tab === "Report"
                  ? "More"
                  : tab}
            </span>
          </summary>
          <div className="vd-extra-tabs" role="group" aria-label="Workshop views">
            {tabs
              .filter((t) => t !== "Deck" && t !== "Report" && t !== "Card map")
              .map((t) => (
                <button
                  key={t}
                  data-chapter={t}
                  aria-pressed={tab === t}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.closest("details")?.removeAttribute("open");
                    view(t);
                  }}
                >
                  <Ink name={t} />
                  {tabLabel(t)}
                </button>
              ))}
          </div>
          <div className="pw-more-groups">
            {[
              {title:"Deck tools",items:["Deal me seven","My games","Run deck experiments","Prepare for TopDeck.gg"]},
              {title:"Shop & binder",items:["Buy it","Sell it","Price my missing cards","Suggest an upgrade from my binder","What should I buy first under $25?","Which cards in my deck have multiple printings in this store?"]},
              {title:"Ask the Professor",items:["Regrade my deck and check my bracket","Check my mana and show the hardest spell to cast","Suggest a swap","Show a hidden line","Find a hidden pick","Which combos are in this deck?","Should I keep this hand?","What are the odds of seeing at least three lands by turn 3?"]}
            ].map(group=><section key={group.title}><h4>{group.title}</h4>
            {group.items.map((q) => (
              <button
                type="button"
                key={q}
                disabled={waiting || stale}
                onClick={(e) => {
                  e.currentTarget.closest("details")?.removeAttribute("open");
                  if(group.title==="Ask the Professor"&&q!=="Should I keep this hand?")void converse(q);else void ask(q);
                }}
              >
                {q}
              </button>
            ))}</section>)}
          </div>
        </details>}
      </div>
      {((backTo&&tab!=="Deck")||tab==="Tune"||tab==="Experiments")&&<div style={{display:"flex",gap:10,alignItems:"center",margin:"12px auto 0",maxWidth:930,flexWrap:"wrap"}}>
        <button type="button" className="pw-chip" onClick={()=>{if(backTo)window.history.back();else{view(tab==="Experiments"?"Tune":"Deck");jump()}}}>← Back to {backTo||(tab==="Experiments"?"Tune":"Deck")}</button>
        {tab==="Tune"&&(goal!=="Balance"||cut||goalOverride||pending)&&<button type="button" className="pw-chip" onClick={()=>{tune("Balance");aim(null);enter("");pack(null)}}>Reset filters</button>}
      </div>}

      {alerts.length > 0 && (
        <p className="pw-flag">
          Commander ban notice for {alerts.map((c) => c.name).join(", ")}. Verify the effective date in
          Updates before playing.
        </p>
      )}
      {stale && !error && (
        loaded ? (
          <p className="pw-note" role="status">
            Refreshing the analysis for your latest edit…
          </p>
        ) : (
          <DeckLoading label="Reading card text and checking combos…" />
        )
      )}
      <div className="pw-deck-view" hidden={tab !== "Deck"}>
        <VisualDeck
          ask={
          <section hidden={!loaded} className="deck-question vd-ask">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void converse(text);
              }}
            >
              <label>
                <Ink name="Quill" /> Ask the Professor
                <span>
                  <input
                    type="text"
                    disabled={!conversationReady || !pinsReady}
                    ref={askRef}
                    placeholder="Ask the Professor…"
                    maxLength={1500}
                    value={text}
                    onChange={(e) => type(e.target.value)}
                  />
                  <button className="pw-primary" aria-busy={waiting} disabled={!conversationReady || !pinsReady || waiting || stale || !text.trim()}>
                    {waiting?"Thinking…":"Ask ↗"}
                  </button>
                </span>
              </label>
            </form>
            {!conversationReady && <ProfessorThinking detail="Loading your Professor conversation…" />}
            {deckMemory.panel}
            {waiting ? (
              <ProfessorThinking detail={work || undefined} />
            ) : thread.at(-1)?.role === "assistant" &&
              (!thread.at(-1)?.forCommander || thread.at(-1)?.forCommander === deck.commander.name) ? (
              <div ref={coachAnswer} style={{scrollMarginTop:90}} className="deck-answer dr-answer" aria-live="polite">
                <b>{thread.at(-2)?.content}</b>
                <small>Professor</small>
                <p style={{whiteSpace:"pre-line"}}>
                  {stockCards.length > 0 && thread.at(-1)?.content.includes(STOCK_ASK)
                    ? (thread.at(-1)?.content ?? "").replace(/\n*Want me to add those to your deck\?\s*$/, "")
                    : thread.at(-1)?.content}
                </p>
                {stockCards.length > 0 && thread.at(-1)?.content.includes(STOCK_ASK) && (
                  <>
                    <ul className="pw-stock">
                      {stockCards.map((offer) => (
                        <li key={offer.oracleId}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={scryfallNamedImageUrl(offer.name)} alt="" />
                          <span>
                            <strong>{offer.name}</strong>
                            <small>
                              {offer.setName}
                              {offer.collectorNumber ? " #" + offer.collectorNumber : ""}
                              {offer.finish ? " · " + offer.finish : ""}
                              {" · "}
                              {offer.note}
                            </small>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              cart.addMany([
                                {
                                  inventoryItemId: offer.inventoryItemId,
                                  name: offer.name,
                                  unitPrice: offer.price,
                                  maxQuantity: offer.maxQuantity,
                                  onlineQty: offer.onlineQty,
                                  quantity: 1,
                                  gameKey: "magic",
                                  setName: offer.setName,
                                  ...(offer.setCode ? { setCode: offer.setCode } : {}),
                                  ...(offer.collectorNumber ? { collectorNumber: offer.collectorNumber } : {}),
                                  ...(offer.finish ? { finish: offer.finish } : {}),
                                },
                              ]);
                              tools?.store?.openCart();
                            }}
                          >
                            Buy {money(offer.price)}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="pw-stock-ask">{STOCK_ASK}</p>
                  </>
                )}
                {agentTurn?.references?.length&&agentTurn.at===thread.length&&agentTurn.revision===deck.revision?
                  <DiscussionCards key={agentTurn.at} cards={agentTurn.references} main={data.cards.map(c=>c.name)}
                    draft={q=>{type(q);askRef.current?.focus();askRef.current?.scrollIntoView({block:"center"})}}/>:null}
                {agentTurn?.graded&&agentTurn.at===thread.length&&agentTurn.revision===deck.revision&&
                  <div className="pw-note" role="status">
                    <strong>Revision {deck.revision} · {size} cards · {d.lands} lands</strong>
                    <p>Structure {ready?d.score+" / 100":"pending"} · Fit Check {fitSummary.score!=null?fitSummary.score+" / 100":"pending"} · {check.reply?rating.description:"Checking bracket…"}</p>
                    {!ready&&<p>Finish resolving the deck before using these grades.</p>}
                    <div className="pc-picks">
                      <button type="button" onClick={()=>{view(awaitingAnalysis?"Analyze": "Report");jump()}}>{awaitingAnalysis?"Analyze deck":"View report"}</button>
                      <button type="button" onClick={showEvidence}>Bracket details</button>
                      {agentTurn.actions.filter(t=>t.type==="grade"&&t.page&&t.page!=="Report"&&t.page!=="Table fit").map(t=><button type="button" key={t.page} onClick={()=>{view(awaitingAnalysis?"Analyze":t.page!);jump()}}>View {t.page}</button>)}
                      {!awaitingAnalysis&&<button type="button" disabled={waiting||stale} onClick={()=>void converse("Write a fresh review of this exact revision for my current goal. Explain the scores and the best next change.",true)}>New written review</button>}
                    </div>
                  </div>}
                {agentTurn?.events&&agentTurn.at===thread.length&&agentTurn.revision===deck.revision&&
                  <ProfessorEvents key={agentTurn.at} slug={slug} tool={agentTurn.events} current={deck.deckId} order={resultsMemory.eventOrder} remember={resultsMemory.rememberEvents}/>}
                {agentTurn?.shelfCart&&agentTurn.at===thread.length&&agentTurn.revision===deck.revision&&
                  <ShelfCartReview key={agentTurn.at} slug={slug} onSharing={resultsMemory.changeSharing} separate={agentTurn.shelfCart.from==="separate"} limit={agentTurn.shelfCart.maxSubtotal}/>}
                {agentTurn?.artwork&&agentTurn.at===thread.length&&agentTurn.revision===deck.revision&&
                  <ArtworkResults slug={slug} deckId={deck.deckId} tool={agentTurn.artwork} onResults={resultsMemory.capture}/>}
                {resultsMemory.action&&agentTurn?.at===thread.length&&agentTurn.revision===deck.revision&&
                  <ResultActions slug={slug} action={resultsMemory.action}/>}
                {agentTurn?.at===thread.length&&resultsMemory.reminder}
                {agentTurn&&(agentTurn.actions.length>0||agentTurn.status&&agentTurn.revision===deck.revision)&&agentTurn.at===thread.length&&(
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginTop:8}}>
        {agentTurn.revision!==deck.revision?<><small>Deck changed · previous actions expired.</small>
          {editor.canUndo&&<button type="button" className="pw-chip" disabled={waiting||stale} onClick={editor.undo}>Undo last edit</button>}
          {editor.canRedo&&<button type="button" className="pw-chip" disabled={waiting||stale} onClick={editor.redo}>Redo edit</button>}
          <button className="pw-chip" type="button" disabled={stale||waiting} onClick={()=>void converse("Regrade the current deck, including mana and bracket. Explain what changed since the last edit.")}>Regrade this revision</button></>:agentTurn.actions.map((tool,i)=>
          <button type="button" key={i} className="pw-chip" disabled={waiting||stale} onClick={()=>void runTool(tool)}>{tool.edits?editActionLabel(tool.edits):toolLabel(tool)}{tool.name?" · "+tool.name:""} ↗</button>)}
        {agentTurn.revision===deck.revision&&agentTurn.status&&<span role="status">{agentTurn.status}</span>}
      </div>)} 
                {thread.at(-1)?.nextCheck&&<button className="pw-chip" type="button" disabled={stale||waiting} onClick={()=>{const next=thread.at(-1)?.nextCheck;if(next)void ask("Compare three "+next.goal.toLowerCase()+" swaps"+(next.lane?" against "+next.lane.toLowerCase():""))}}>Test this idea with my deck →</button>}
                {thread
                  .at(-1)
                  ?.sources?.filter((s) =>
                    /^https:\/\/(?:[a-z0-9-]+\.)*(?:scryfall\.com|wizards\.com|edhrec\.com|commanderspellbook\.com)\//i.test(
                      s.url,
                    ),
                  )
                  .map((s) => (
                    <a className="db-source" key={s.url} href={s.url} rel="noreferrer" target="_blank">
                      {s.label} ↗
                    </a>
                  ))}
                {reviewNow &&
                  !stale &&
                  !proposal &&
                  thread.at(-1)?.mode !== "model" &&
                  (reviewNow.reply ? (
                    <div>
                      <small>Professor</small>
                      <p>{reviewNow.reply}</p>
                    </div>
                  ) : (
                    <div>
                      <button type="button" disabled={reviewNow.loading} onClick={() => void explain()}>
                        {reviewNow.loading
                          ? "Checking the rules and your list…"
                          : decision
                            ? "Compare both plans with AI"
                            : "Explain this result with AI"}
                      </button>
                      {reviewNow.error && <p role="status">{reviewNow.error}</p>}
                    </div>
                  ))}
                {task && task.rev === data.revision && !stale && (
                  <NextAction
                    key={thread.length}
                    intent={task.intent}
                    shop={bridge.shop ?? shop}
                    cards={data.cards}
                    slug={slug}
                    deckId={deck.deckId}
                    revision={data.revision}
                    question={task.question}
                    ready={ready && !deck.partner}
                    target={target}
                    locked={locked}
                    previewOnly={false}
                  />
                )}
              </div>
            ) : null}
          </section>
          }
          bridge={bridge}
          arrival={arrival}
          fitSummary={loaded&&pinsReady&&!stale?fitSummary:null}
          onFit={awaitingAnalysis?undefined:()=>{view("Report");jump()}}
          readout={
            awaitingAnalysis ? (
              <p className="pw-note vd-report-hint">Choose Analyze to see your deck report.</p>
            ) : (
            <DeckReadout
              fit={<button className="vd-mobile-only dr-fit" type="button" onClick={()=>{view("Report");jump()}}>
                Fit Check {loaded&&pinsReady&&!stale&&fitSummary.score!=null?<b>{fitSummary.score}</b>:null}
              </button>}
              loaded={loaded}
              warning={
                ready
                  ? d.colorWarning ||
                    d.groups
                      .filter((g) => g.total < g.target)
                      .sort((a, b) => a.total / a.target - b.total / b.target)
                      .slice(0, 1)
                      .map((g) =>
                        g.total ? g.job + " below guide" : "No " + g.job.toLowerCase() + " found",
                      )[0]
                  : undefined
              }
              result={rating}
              score={ready ? d.score : null}
              inspect={showEvidence}
              report={() => {
                view("Report");
                jump();
              }}
            />
            )
          }
          editor={editor}
          {...tools}
          handRef={handRef}
          readHand={readHand}
          legalChecked={loaded && !stale && !alerts.length}
          onRegrade={() => {
            view(awaitingAnalysis ? "Analyze" : "Report");
            jump();
          }}
          analysis={
            stale
              ? undefined
              : {
                  cards: data.cards,
                  links: d.links,
                  pins: locked,
                  toggle: (name) => {
                    preview(null);
                    pack(null);
                    togglePin(name);
                  },
                  map: (name) => {
                    setMapMode("Catalog");
                    select(name);
                    view("Card map");
                    jump();
                  },
                  swap: (name) => {
                    tune(data.cards.filter((c) => c.name === name).flatMap(jobsOf)[0] ?? "Connections", name);
                    jump();
                  },
                  manaFix:manaFix??undefined,
                  reviewMana,
                  askMana: (question) => {
                    type(question);
                    askRef.current?.focus();
                    askRef.current?.scrollIntoView({ block: "center" });
                  },
                  ask: (name) => {
                    type("What does " + name + " do in this deck, and what would I lose by cutting it?");
                    askRef.current?.focus();
                    askRef.current?.scrollIntoView({ block: "center" });
                  },
                }
          }
        />
      </div>
      <div
        data-page={tab}
        className={tab === "Card map" ? "dr-page dr-map" : "dr-page"}
        style={tab === "Deck" ? { display: "none" } : undefined}
      >
        <div className="pw-main">
          {awaitingAnalysis && tab === "Analyze" ? (
            <section className="pw-bracket-seal">
              <div>
                <small>Professor reports</small>
                <h3>{deck.professorReview?.status === "running" ? "The Professor is reading this deck" : "No Professor report yet"}</h3>
                <p>
                  {deck.professorReview?.status === "failed" && deck.professorReview.failureMessage
                    ? deck.professorReview.failureMessage
                    : "Run the analysis to open the report, matchups, card map, and the other Professor tabs."}
                </p>
                {analysisError ? <p role="alert">{analysisError}</p> : null}
                <button type="button" className="pw-chip" disabled={analysisStarting || deck.professorReview?.status === "running"} onClick={() => void runAnalysis()}>
                  {analysisStarting || deck.professorReview?.status === "running" ? "Running analysis…" : "Run analysis"}
                </button>
              </div>
            </section>
          ) : null}
          {tab === "Table fit" && (
            <>
              <div className="dr-actions">
                <button type="button" className="pw-chip" onClick={() => view("Deck")}>
                  ← Deck
                </button>
                {!awaitingAnalysis && (
                  <>
                    <button type="button" className="pw-chip" onClick={() => tune("Bracket")}>
                      Tune for a different bracket
                    </button>
                    <button type="button" className="pw-chip" onClick={()=>{view("TopDeck");jump()}}>Prepare for TopDeck.gg</button>
                  </>
                )}
                <a href={"/s/" + encodeURIComponent(slug) + "/decks/check-bracket"}>Check another list ↗</a>
              </div>
              {editor.saving ? (
                <p role="status">Saving edits before checking the bracket…</p>
              ) : !legality.commanderLegal || alerts.length || check.count !== 100 ? (
                <p className="pw-flag">{rating.detail}</p>
              ) : (
                <BracketCheckResult check={check} />
              )}
            </>
          )}
          {!awaitingAnalysis && (editor.canUndo || editor.canRedo || !!editor.notice) && (
            <div className="dr-actions">
              <button className="pw-chip" disabled={!editor.canUndo || editor.saving} onClick={editor.undo}>
                Undo
              </button>
              <button className="pw-chip" disabled={!editor.canRedo || editor.saving} onClick={editor.redo}>
                Redo
              </button>
              {editor.notice && <span role="status">{editor.notice.message}</span>}
            </div>
          )}
          {!awaitingAnalysis && <>
          {tab==="TopDeck"&&<TournamentHandoff key={scopeId+"|"+data.revision} slug={slug} ready={ready&&!waiting&&!!check.reply?.result?.stamped} cards={data.cards} bracket={rating.number??null} back={()=>{view("Table fit");jump()}}/>}
          {tab==="Experiments"&&<>
 <div className="ex-row"><button className="pw-chip" type="button" onClick={()=>view("Report")}>← Report</button><button className="pw-chip" type="button" onClick={()=>view("Tune")}>Choose a cut in Tune</button></div>
 <Experiments budgetRequest={budgetRequest>0} key={data.revision+"|"+focus+"|"+budgetRequest+"|"+(coach.session?.rules.turn??4)} data={data} goal={goal} setGoal={g=>{prioritize(g);preview(null);pack(null)}} target={target} locked={locked} lock={lock} style={{...style,remember:(g,n)=>{style.remember(g,n);if(coach.session)void ask("Remember this plan")},forget:()=>{style.forget();if(coach.session)void ask("Forget this plan")}}} checkpoint={coach.checkpoint} blockedReason={coach.session&&!coach.report?"Recheck swaps in the Professor plan to use your current limits and protected cards.":coach.report?.why||undefined} initialTurn={coach.session?.rules.turn} plans={coach.report?coach.report.choices.map(c=>c.trial.plan):coach.session?[]:plans} rows={bridge.rows} storeReady={!!bridge.records&&!!tools?.store?.inventoryByName&&!stale} review={p=>stage(p,coach.report?coach.report.pairs:data.pairs)} slug={slug} records={bridge.records} lines={bridge.lines} shop={(names,maxSubtotal,extra)=>bridge.stage({type:"cart",cards:names,missing:true,maxSubtotal},extra)} images={tools?.images} allowed={ready&&!waiting} rematch={rematch} focus={focus}/>
 </>}
 {tab==="Tune"&&<button type="button" className="ex-open" onClick={experiment}><small>Deck experiments</small><b>Compare three upgrades</b><i aria-hidden>→</i></button>}
 {tab === "Updates" && (
            <>
              <small>Official Wizards notices</small>
              <h3>What changed for this deck?</h3>
              <p>
                {feed.latest
                  ? "Latest stored verification · " + new Date(feed.latest).toLocaleString()
                  : "Using the December 14 reference. No recent feed verification available."}
              </p>
              <p>Card matches come first. Check the format and effective date before making changes.</p>
              {notices.map((n, i) => (
                <article className="pw-bulletin" key={n.sourceUrl + i}>
                  <small>
                    {n.format} · {n.publishedAt.slice(0, 10)}
                  </small>
                  <strong>{n.cardName || n.title}</strong>
                  <p>{n.fact}</p>
                  {n.effectiveAt && <p>Effective {n.effectiveAt.slice(0, 10)}</p>}
                  <a href={n.sourceUrl} target="_blank" rel="noreferrer">
                    Read at Wizards ↗
                  </a>
                  {full && options.some((c) => c.name === n.cardName) && (
                    <button className="pw-chip" onClick={() => tune("Balance", n.cardName)}>
                      Compare replacements
                    </button>
                  )}
                </article>
              ))}
              <a href="https://magic.wizards.com/en/news" target="_blank" rel="noreferrer">
                All Wizards news ↗
              </a>
            </>
          )}
          {tab === "Matchups" && (
            <PodReport
              close={assessment.verdict?.closePlan}
              key={task?.question ?? "pod"}
              plans={ready ? plans : []}
              stage={(p) => stage(p)}
              request={task?.question}
              cards={data.cards}
              pin={(n) => {
                select(n);
                view("Card map");
              }}
            />
          )}
          {tab === "Report" && (
            <div className="dq-report">
              <DeckDiscovery suggestion={deck.fitSuggestion} slug={slug} lookup={printLookup} prints={fitPrints}
                correct={card=>{
                  const fixed=card.correction;
                  if(!fixed||stale||editor.saving||locked.includes(card.name)||!card.unknown||card.quantity!==1||
                    deck.cards.some(c=>c.cardKey===fixed.key||c.name===fixed.name))return false;
                  return editor.applyOps([{op:"moveCard",cardKey:card.key,board:"cut"},{op:"addCard",name:fixed.name,oracleId:fixed.oracleId,isLand:fixed.land,board:"mainboard"}],
                    {undo:[{op:"removeCard",cardKey:fixed.key},{op:"moveCard",cardKey:card.key,board:"mainboard"}],message:"Corrected "+card.name+" to "+fixed.name+"."});
                }}
                choosePrint={(card,printing)=>{
                  if(stale||editor.saving)return false;
                  const row=card.isCommander?[deck.commander,deck.partner].find(c=>c?.name===card.name):
                    deck.cards.find(c=>c.board==="mainboard"&&c.name===card.name);
                  if(!row)return false;
                  const cardKey="cardKey" in row?String(row.cardKey):deckCardKeyV1(row);
                  return editor.applyOps([{op:"setPrinting",cardKey,printing}],{
                    undo:[{op:"setPrinting",cardKey,printing:row.printing??null}],message:"Changed the printing of "+card.name+"."
                  });
                }} key={scopeId} preference={preference} changePreference={changePreference} checkBracket={showEvidence} data={coach.report?{...data,pairs:coach.report.pairs}:data}
                target={target} locked={locked} report={d} bracket={rating.number??null}
                plans={coach.session ? coach.report?.choices.map(c=>c.trial.plan)??[] : themePlans}
                disabled={!ready || waiting || !pinsReady || !!(coach.session && !coach.report)}
                syncing={stale}
                undo={editor.canUndo&&!editor.saving?editor.undo:undefined}
                saveError={editor.notice?.kind==="error"?editor.notice.message:undefined}
                images={tools?.images} protect={name=>protectNames([name])} tune={()=>tune("Balance")}
                deck={()=>{view("Deck");jump()}}
                owned={c=>!!bridge.records?.some(r=>normalizeCardName(r.displayName)===normalizeCardName(c.name)&&collectionCardQuantity(r)>0)}
                apply={(p,printing)=>{
                  if(!ready || waiting || !pinsReady || cautionFor(feed.rows,p.add.name) || locked.includes(p.out.name))return false;
                  const {ops,undo}=changeOps(p);
                  if(printing){
                    if(p.add.bench||printing.oracleId!==p.add.oracleId||printing.name!==p.add.name||
                      deck.cards.some(c=>c.cardKey===p.add.key))return false;
                    ops.push({op:"setPrinting",cardKey:p.add.key,printing:choicePrinting(printing)});
                  }
                  if(!editor.applyOps(ops,{undo,message:"Swapped "+p.out.name+" for "+p.add.name+"."}))return false;
                  preview(null);pick("");pack(null);tell("");
                  return true;
                }}
              />
              <details className="dq-fold" key={written?.revision===deck.revision?"fresh":"saved"} open={written?.revision===deck.revision}>
              <summary>Professor’s review</summary>
              <ProfessorReading deck={deck} assessment={assessment} read={written && written.revision===deck.revision?written.body:originalNotes} ask={q=>void converse(q,true)} disabled={!conversationReady||!pinsReady||waiting||stale}/>
              {ready && <PilotNotes cards={data.cards} bracket={target} pin={name=>{select(name);view("Card map")}}/>}
              </details>
              <details className="dq-fold"><summary>Game plan &amp; practice</summary>
              <button type="button" className="ex-open" onClick={experiment}><small>Deck experiments</small><b>Compare three upgrades</b><i aria-hidden>→</i></button>
              <ReportPlay slug={slug} images={tools?.images} story={routes[route]??routes[0]}
                trace={()=>{activate(Math.max(0,route));setStage(0);setMapMode(routes.length?"Play lines":"Catalog");view("Card map");jump()}}/>
              {ready && <TableNotes key={deck.deckId} workspace={workspace} cards={data.cards} tune={tune} recap={recap}/>}
              </details>
              <details className="dq-fold"><summary>Bracket &amp; card updates</summary>
              <ReportWatch key={scopeId} workspace={workspace} cards={data.cards} feed={feed} notices={notices} floor={rating.number??d.floor} rows={bridge.rows} ready={!stale&&!!tools?.store?.inventoryByName} updates={()=>{view("Updates");jump()}} experiment={experiment}/>
              <section className="pw-bracket-seal">
                <div>
                  <small>Game Changers in this list</small>
                  <h3>{d.policy.gameChangers.join(" · ") || "None in this list"}</h3>
                  <p>
                    Check table expectations and combination risks before sitting down. Game Changer counts alone cannot establish how a deck plays.
                  </p>
                </div>
              </section>
              <section className="pw-bracket-seal">
                <button
                  type="button"
                  className="pw-crest"
                  onClick={showEvidence}
                  aria-label="View bracket evidence"
                >
                  <span>{rating.number ?? "—"}</span>
                </button>
                <div>
                  <small>
                    {rating.label}
                    {rating.number ? " · minimum" : ""}
                  </small>
                  <h3>{rating.title}</h3>
                  <p>{rating.detail}</p>
                  <button type="button" className="pw-chip" onClick={showEvidence}>
                    See bracket evidence →
                  </button>
                </div>
              </section>
              </details>
              <details className="dq-fold"><summary>Structure, mana &amp; roles</summary>
              {ready && d.colorWarning && (
                <p className="pw-flag">
                  {d.colorWarning}.{" "}
                  {d.directOdds == null
                    ? "Color odds are excluded until the source data is available."
                    : "No direct land sources detected for " +
                      d.mana
                        .filter((m) => !m.sources)
                        .map((m) => m.color)
                        .join(", ") +
                      ". Check fetches, rocks and alternative costs."}
                </p>
              )}
              <div className="pw-score">
                <div
                  className="pw-dial"
                  style={{ background: "conic-gradient(#8fe6c6 " + (ready ? d.score : 0) + "%,#344154 0)" }}
                >
                  <div>
                    <strong>{ready ? d.score : "—"}</strong>
                    <small>Structure</small>
                  </div>
                </div>
                <div>
                  <small>
                    {size} / 100 cards · {data.cards.filter((c) => c.unknown).length} unresolved
                  </small>
                  <h3>
                    {!ready
                      ? size !== 100
                        ? (size < 100 ? "Add " : "Trim ") + Math.abs(100 - size) + " cards"
                        : "Check the list"
                      : d.third! < 75
                        ? "Test your third land drop"
                        : weakest.total < weakest.target
                          ? "Start with " + weakest.job.toLowerCase()
                          : "Test the deck’s engines"}
                  </h3>
                  <p>
                    {ready
                      ? d.third! >= 75 && weakest.total < weakest.target
                        ? "You have " +
                          weakest.total +
                          " of " +
                          weakest.target +
                          " suggested " +
                          weakest.job.toLowerCase() +
                          " cards. " +
                          {
                            Protection: "If your commander gets removed, how quickly can you rebuild?",
                            Draw: "Test a hand after the first wave of spells.",
                            Ramp: "Can you deploy your commander on schedule?",
                            Answers: "Can you stop a threat before your next turn?",
                            Recovery: "Can you bring back a key engine after a wipe?",
                          }[weakest.job]
                        : "You’ll see three or more lands in your first ten cards " +
                          pct(d.third) +
                          " of the time, before mulligans."
                      : "The grade unlocks on a complete, resolved, legal list. You can still explore roles and tune cards."}
                  </p>
                </div>
              </div>
              {ready && (
                <div className="ex-row">
                  <button className="pw-chip" type="button" disabled={waiting} onClick={() => void ask("Deal me seven")}>Practice an opening hand</button>
                  <button className="pw-chip" type="button" disabled={waiting} onClick={() => void ask("What are the odds of seeing ramp by turn 2?")}>Check early ramp odds</button>
                  <button className="pw-chip" type="button" disabled={waiting} onClick={() => void ask("Compare three " + weakest.job.toLowerCase() + " swaps")}>Test {weakest.job.toLowerCase()} upgrades</button>
                </div>
              )}
              {!!wildcards.length && (
                <section className="pw-discover">
                  <small>Hidden picks · inferred connections</small>
                  {wildcards.map(({ from, to, add, input, output, plan, ability }, i) => (
                    <button
                      key={i}
                      className="pw-chip"
                      disabled={stale || waiting}
                      onClick={() => stage(plan)}
                    >
                      <b>
                        {from} → {add} → {to}
                      </b>
                      <br />
                      {ability}
                      <br />
                      Test {input} into {output} · Preview{" "}
                      {plan.out ? "instead of " + plan.out.name : "addition"} ↗
                    </button>
                  ))}
                </section>
              )}

              {d.flex > 0 && (
                <p>
                  {d.lands - d.flex} dedicated lands plus {d.flex} spells with a land back. Land odds assume
                  you play those as lands.
                </p>
              )}
              {issues.length > 0 && (
                <details>
                  <summary>{issues.length} deck checks to review</summary>
                  {issues.map((v, i) => (
                    <p key={i}>{v.message}</p>
                  ))}
                </details>
              )}
              <div className="pw-numbers">
                <div>
                  <strong>{pct(d.third)}</strong>3 lands in 10
                </div>
                <button onClick={() => view("Card map")}>
                  <strong>{d.links.length}</strong>Links
                </button>
                <button onClick={() => view("Draw odds")}>
                  <strong>{d.lands}</strong>Lands
                </button>
                <div>
                  <strong>{d.avg.toFixed(2)}</strong>Avg. spell
                </div>
              </div>
              {d.mana.length > 0 && (
                <details>
                  <summary>Mana tuning · spell demand and land sources</summary>
                  <ManaTuning cards={data.cards} repair={manaFix??undefined} review={reviewMana}/>
                </details>
              )}
              {d.setup != null && (
                <details className="vd-setup">
                  <summary>Two lands and early ramp by turn two · {pct(d.setup)}</summary>
                  <p>
                    Chance of seeing at least two land options and one ramp card costing two or less in the
                    first nine cards. This counts the cards together, before mulligans. It does not guarantee
                    you can cast them. Colors, tapped lands, restrictions and removal still matter.
                  </p>
                  <p>{d.rampCards.map((c) => c.name).join(" · ") || "No cheap ramp detected."}</p>
                  <button className="pw-chip" onClick={() => tune("Ramp")}>
                    Compare ramp options ↗
                  </button>
                </details>
              )}
              <small>Role coverage · choose a row to improve it</small>
              {d.groups.map((g) => (
                <button className="pw-bar" key={g.job} onClick={() => tune(g.job)}>
                  <span>{g.job}</span>
                  <i>
                    <i style={{ width: Math.min(100, (100 * g.total) / g.target) + "%" }} />
                  </i>
                  <span>
                    {g.total} / {g.target} ↗
                  </span>
                </button>
              ))}
              <details>
                <summary>How this grade works</summary>
                <p>
                  Recovery counts spells that bring cards back or let you cast them from the graveyard. Three
                  is a starting point. A deck that draws a new hand or protects its board can rebuild another
                  way.
                </p>
                <p>
                  Structure measures consistency out of 100.{" "}
                  {d.directOdds == null
                    ? "Third land by ten cards counts for 25 points. Color odds are unavailable or inapplicable."
                    : "Third land by ten cards counts for 15 points. Another 10 use the mean chance of meeting each color’s hardest cost with direct land sources."}{" "}
                  An opening spell costing two or less counts for 15, category coverage for 40 and inferred links
                  across half the spells for 20. Categories overlap. Targets are starting points for a typical
                  deck. This does not predict wins or set your bracket.
                </p>
                {d.groups.map((g) => (
                  <p key={g.job}>
                    <b>{g.job}</b> · {g.matches.map((c) => c.name).join(", ") || "None detected"}
                  </p>
                ))}
              </details>
              </details>
            </div>
          )}
          {tab === "Card map" && (
            <CardAtlas
              replace={(n) => tune("Connections", n)}
              slug={slug}
              cards={data.cards}
              images={tools?.images}
              focus={
                data.cards.find((c) => c.name === selection) ??
                data.cards.find((c) => c.isCommander) ??
                chosen
              }
              colors={deckColorIdentityV1(deck)}
              links={d.links}
              mode={mapMode}
              setMode={(m) => {
                if (m === "Play lines" && route < 0 && routes.length) {
                  activate(0);
                  setStage(0);
                }
                setMapMode(m);
              }}
              plays={network}
              choose={select}
              locked={locked}
              pin={togglePin}
              canEdit={full && !waiting && !stale && !alerts.length}
              compare={(name, cut) => {
                view("Tune");
                void exact(name, cut);
              }}
              owned={
                bridge.records
                  ? new Set(
                      bridge.records
                        .filter((c) => c.status === "owned" && c.oracleId && !c.needsReview)
                        .map((c) => c.oracleId!),
                    )
                  : undefined
              }
            />
          )}
          {tab === "Tune" && (
            <>
              <TuningGoal
                result={rating}
                target={target}
                disabled={waiting || stale}
                change={(n) => {
                  aim(n);
                  preview(null);
                  pack(null);
                  tell("");
                }}
              >
                <button type="button" className="pw-chip" onClick={showEvidence}>
                  View assessment ↗
                </button>
              </TuningGoal>
              {d.conflicts.length > 0 && (
                <details className="dr-flags" open={goal === "Bracket"}>
                  <summary>
                    Review for Bracket {target} · {d.conflicts.length}{" "}
                    {d.conflicts.length === 1 ? "flag" : "flags"}
                  </summary>
                  {d.conflicts.map((msg) => (
                    <p key={msg}>{msg}</p>
                  ))}
                </details>
              )}
              <div className="pw-choices">
                <select
                  aria-label="Improve"
                  value={goal}
                  onChange={(e) => tune(e.target.value as Goal, focus)}
                >
                  {goals.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
                {full && (
                  <select
                    aria-label="Card to replace"
                    value={focus}
                    onChange={(e) => tune(goal, e.target.value)}
                  >
                    <option value="">Professor picks the cut</option>
                    {options.map((c) => (
                      <option key={c.key}>{c.name}</option>
                    ))}
                  </select>
                )}
              </div>
              {locked.map((n) => (
                <button className="pw-chip" key={n} onClick={() => togglePin(n)}>
                  Keep {n} ×
                </button>
              ))}
              {size > 100 ? (
                <div className="pw-list">
                  <p>
                    Trim {size - 100} to reach 100. These are the least connected single copies, with more
                    expensive spells first. Check each role before benching.
                  </p>
                  {options
                    .filter((c) => !c.land)
                    .map((c) => ({
                      c,
                      refs: d.links.filter((l) => l.from === c.name || l.to === c.name).length,
                    }))
                    .sort((a, b) => a.refs - b.refs || (b.c.mv ?? 0) - (a.c.mv ?? 0))
                    .slice(0, 8)
                    .map(({ c, refs }) => (
                      <button
                        key={c.key}
                        disabled={stale || waiting}
                        onClick={() =>
                          editor.applyOps([{ op: "moveCard", cardKey: c.key, board: "considering" }], {
                            undo: [{ op: "moveCard", cardKey: c.key, board: "mainboard" }],
                            message: c.name + " moved to the bench.",
                          })
                        }
                      >
                        <div>
                          <b>Bench {c.name} →</b>
                          <p>
                            {refs} links · {c.mv ?? "?"} mana · {jobsOf(c).join(", ") || c.typeLine}
                          </p>
                        </div>
                      </button>
                    ))}
                </div>
              ) : (
                <>
                  {plan && after ? (
                    <div ref={stageRef} className="pw-preview">
                      {plan.out ? (
                        <div className="rt-sample">
                          <ExchangeHand
                            key={plan.add.key + plan.out.key}
                            draft={{ changes: swapFilm([plan]) }}
                            images={tools?.images}
                          />
                        </div>
                      ) : (
                        <div className="pw-pair">
                          <div>
                            <Art key={plan.add.key} card={plan.add} />
                            <small>{plan.add.bench ? "From bench" : "In"}</small>
                            <b>{plan.add.name}</b>
                          </div>
                        </div>
                      )}
                      <p>{plan.reason}</p>
                      <ManaChange cards={data.cards} plans={[plan]}/>
                      <BracketChange
                        slug={slug}
                        before={rating}
                        cards={data.cards}
                        plans={[plan]}
                        goal={target}
                      />
                      {rematch([plan])}
                      <details open>
                        <summary>How the change plays</summary>
                        <div className="pw-compare">
                          {plan.out && (
                            <div>
                              <small>Lose · {plan.out.manaCost}</small>
                              <b>{plan.out.quantity>1?"1 of "+plan.out.quantity+" × ":""}{plan.out.name}</b>
                              <OracleExplain
                                slug={slug}
                                name={plan.out.name}
                                oracleId={plan.out.oracleId}
                                text={plan.out.oracleText}
                              />
                              <button
                                type="button"
                                className="pw-chip"
                                onClick={() => {
                                  protectNames([plan.out!.name]);
                                  tune(goal);
                                }}
                              >
                                Keep this card
                              </button>
                            </div>
                          )}
                          <div>
                            <small>Gain · {plan.add.manaCost}</small>
                            <b>{plan.add.name}</b>
                            <OracleExplain
                              slug={slug}
                              name={plan.add.name}
                              oracleId={plan.add.oracleId}
                              text={plan.add.oracleText}
                            />
                          </div>
                        </div>
                        <p>
                          Cheap spell in seven {pct(d.early)} → {pct(after.early)} · Three lands in ten{" "}
                          {pct(d.third)} → {pct(after.third)}
                        </p>
                        {d.setup != null && after.setup != null && (
                          <p>
                            Two lands and cheap ramp in nine cards · {pct(d.setup)} → {pct(after.setup)}. This
                            measures draws before mulligans, ignoring color and timing restrictions.
                          </p>
                        )}
                      </details>
                      <div className="pw-numbers">
                        <div>
                          <strong>{pct(after.third)}</strong>3 lands in 10
                        </div>
                        <div>
                          <strong>
                            {d.links.length} → {after.links.length}
                          </strong>
                          Links
                        </div>
                        <div>
                          <strong>
                            {d.lands} → {after.lands}
                          </strong>
                          Lands
                        </div>
                        <div>
                          <strong>
                            {d.score ?? "–"} → {after.score ?? "–"}
                          </strong>
                          Structure
                        </div>
                      </div>
                      {after.groups.map(
                        (g, i) =>
                          g.total !== d.groups[i].total && (
                            <span className="pw-chip" key={g.job}>
                              {g.job} {d.groups[i].total} → {g.total}
                            </span>
                          ),
                      )}
                      {after.conflicts.map((m) => (
                        <p key={m} className="pw-flag">
                          {m}
                        </p>
                      ))}
                      {pending?.pairs === null && <p>Only known pairs checked. Verify combos before play.</p>}
                      {relevantNews(feed.rows, [plan.add.name])
                        .filter((n) => n.cardName)
                        .map((n, i) => (
                          <p className="pw-flag" key={i}>
                            {n.fact}{" "}
                            <a href={n.sourceUrl} target="_blank" rel="noreferrer">
                              Wizards ↗
                            </a>
                          </p>
                        ))}
                      <div className="vd-swap-tray">
                        <span>
                          {plan.out ? plan.out.name + " → " : "Add "}
                          {plan.add.name}
                        </span>
                        <button
                          className="pw-primary"
                          disabled={
                            waiting ||
                            stale ||
                            cautionFor(feed.rows, plan.add.name) ||
                            locked.includes(plan.out?.name ?? "")
                          }
                          onClick={() => {
                            const { ops, undo } = changeOps(plan);
                            if (editor.applyOps(ops, { undo, message: "Saved " + plan.add.name + "." })) {
                              preview(null);
                              pick("");
                              tell("");
                              showSwaps(swapFilm([plan]));
                            }
                          }}
                        >
                          {plan.out ? "Apply swap" : "Add to deck"}
                        </button>
                        <button className="pw-chip" onClick={() => preview(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <form
                    className="pw-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void exact();
                    }}
                  >
                    <input
                      placeholder="Try a card by exact name"
                      aria-label="Card to try"
                      value={custom}
                      onChange={(e) => enter(e.target.value)}
                      maxLength={150}
                    />
                    <button disabled={!custom.trim() || waiting || stale}>Preview</button>
                  </form>
                  {note && <p role="status">{note}</p>}
                  {(bundle||ready && !focus && data.pairs !== null) && (
                    <div id={bundleId} className="pw-preview">
                      {!bundle ? (
                        <button
                          disabled={waiting || stale}
                          onClick={() => {
                            const result = tunePackage(
                              { ...data, pool: data.pool.filter((c) => !cautionFor(feed.rows, c.name)) },
                              target,
                              goal,
                              locked,
                            );
                            preview(null);
                            pack(result);
                            tell(
                              result
                                ? ""
                                : "I couldn’t justify a second change for that goal. Review individual swaps below.",
                            );
                          }}
                        >
                          Find up to three swaps that work together
                        </button>
                      ) : (
                        <>
                          <small>
                            {goal} · {bundle.swaps.length} changes · one undo
                          </small>
                          {!bundle.report.complete && <p>After these changes · {bundle.report.n + data.cards.filter(c=>c.isCommander).length}/100 cards. Complete and resolve the list to check structure and bracket.</p>}
                          <ManaChange cards={data.cards} plans={bundle.swaps}/>
                          {bundle.swaps.map((p) => (
                            <details key={p.add.key}>
                              <summary>
                                {p.out?.name??"Open slot"} → {p.add.name}
                              </summary>
                              <p>{p.reason}</p>
                              <OracleExplain
                                slug={slug}
                                name={p.add.name}
                                oracleId={p.add.oracleId}
                                text={p.add.oracleText}
                              />
                            </details>
                          ))}
                          <BracketChange
                            slug={slug}
                            before={rating}
                            cards={data.cards}
                            plans={bundle.swaps}
                            goal={target}
                          />
                          <p>
                            {bundle.report.complete && <>Structure {d.score??"pending"} → {bundle.report.score} · </>}
                            Opening cheap spell {pct(d.early)} → {pct(bundle.report.early)}
                          </p>
                          {bundle.report.conflicts.length > 0 && (
                            <div className="pw-flag">
                              <b>Still outside the requested bracket</b>
                              {bundle.report.conflicts.map((message) => (
                                <p key={message}>{message}</p>
                              ))}
                              <button
                                className="pw-chip"
                                onClick={() => {
                                  pack(null);
                                  tune("Bracket");
                                }}
                              >
                                Review bracket changes first
                              </button>
                            </div>
                          )}
                          {bundle.swaps.some(p=>p.out)&&(<div className="rt-sample">
                            <ExchangeHand
                              draft={{ changes: swapFilm(bundle.swaps) }}
                              images={tools?.images}
                            />
                          </div>)}
                          {rematch(bundle.swaps)}
                          {bundle.report.groups.map(
                            (g, i) =>
                              g.total !== d.groups[i].total && (
                                <span className="pw-chip" key={g.job}>
                                  {g.job} {d.groups[i].total} → {g.total}
                                </span>
                              ),
                          )}
                          <div>
                            <button
                              className="pw-primary"
                              disabled={
                                waiting ||
                                stale ||
                                bundle.swaps.some(
                                  (p) =>
                                    locked.includes(p.out?.name ?? "") || cautionFor(feed.rows, p.add.name),
                                )
                              }
                              onClick={() => {
                                if (
                                  editor.applyOps(bundle.ops, {
                                    undo: bundle.undo,
                                    message: "Saved " + bundle.swaps.length + " changes.",
                                  })
                                ) {
                                  pack(null);
                                  preview(null);

                                  tell("");
                                  showSwaps(swapFilm(bundle.swaps));
                                }
                              }}
                            >
                              Apply {bundle.swaps.length} {bundle.swaps.every(p=>p.out)?"swaps":"changes"}
                            </button>{" "}
                            <button onClick={() => pack(null)}>Dismiss</button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  <small>Ranked suggestions · preview before applying</small>
                  {plans.length === 0 && (
                    <p>No match for these constraints. Try a different goal or choose a card by name.</p>
                  )}
                  <div className="pw-list pw-suggestions">
                    {plans.map((p, i) => (
                      <button key={p.add.key} disabled={stale || waiting} onClick={() => stage(p)}>
                        <span>{i + 1}</span>
                        <div>
                          <b>
                            {p.out ? p.out.name + " → " : "+ "}
                            {p.add.name}
                          </b>
                          <p>{p.reason}</p>
                        </div>
                        <span className="pw-preview-cue">Preview →</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          {tab === "Draw odds" && (
            <>
              <small>First seven · no mulligans</small>
              <h3>How often can you get started?</h3>
              <div className="pw-numbers">
                <div>
                  <strong>{pct(d.opener)}</strong>2–4 land options
                </div>
                <div>
                  <strong>{pct(d.early)}</strong>Cheap spell
                </div>
                <div>
                  <strong>{pct(chance(d.n, d.groups[0].total, 7, 1))}</strong>Ramp
                </div>
                <div>
                  <strong>{pct(chance(d.n, d.groups[2].total, 7, 1))}</strong>Answer
                </div>
              </div>
              <p>
                Exact draw odds for the current {d.n}-card library. {d.lands - d.flex} front-face lands +{" "}
                {d.flex} modal land options. Each probability is separate. A modal card can only be played as
                one face at a time. A cheap spell costs two or less. Colors, tapped lands and alternative
                costs aren’t modeled.
              </p>
              <button
                className="pw-primary"
                disabled={d.n < 7}
                onClick={() => {
                  view("Deck");
                  handRef.current?.();
                  jump();
                }}
              >
                Test opening hand in Deck
              </button>
            </>
          )}
          </>}
        </div>
      </div>
    </>
  );
}
