"use client";
import { useState, useEffect, useRef } from "react";
import { deckBridge, type BridgeRow } from "@/lib/professor-deck-editor/deck-bridge";
import type { CollectionCard } from "@/lib/types";
import type { CartLine } from "@/lib/store-inventory/cart";
import {
  type Rules,
  type SessionPlan,
  readRules,
  readOrder,
  summary,
  pins,
  emptyRules,
} from "@/lib/professor-deck-editor/coach-goals";
import {
  cost,
  deckBlockers,
  holdings,
  stockDetails,
  available,
  recommendation,
  compareKeeps,
  explainChoice,
  identify,
  investigate,
  sourceLine,
  type Findings,
} from "@/lib/professor-deck-editor/coach-search";
import type { Evidence, Piece, Plan, Goal, Target } from "@/lib/professor-deck-editor/workshop";
import { quoteTrials } from "./DeckBridge";
import { readTheme } from "@/lib/professor-deck-editor/retheme";
import type { Lane } from "@/lib/professor-deck-editor/experiments";
import "./coach-plan.css";

type Tools = {
  workspace: import("@/hooks/usePlayerWorkspace").Workspace;
  buildAround: string[];
  scope: string;
  slug: string;
  data: Evidence;
  goal: Goal;
  locked: string[];
  target: Target;
  defaultTarget: Target;
  focus: string;
  records?: CollectionCard[] | null;
  lines: CartLine[];
  owned: (goal: Goal) => Promise<Evidence | null>;
  assign: (r: Rules, locked: string[]) => void;
  reset: () => void;
  progress: (message: string) => void;
  preview: (p: Plan, pairs: Evidence["pairs"]) => void;
  compare: () => void;
  cart: (row: BridgeRow, limit: number) => void;
  budget: string;
  lane: Lane;
};
function restore(key: string, revision: number, prefs: import("@/lib/player-workspace").PlayerFields["plan"] | undefined) {
  let local;
  try { local=JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { /* Use the account copy. */ }
  const saved=local?.base===JSON.stringify(prefs??null) ? local :
    prefs?.comparison ? {...prefs.comparison,rules:prefs} : null;
  const rules = readRules(saved?.rules);
  if (rules) {
    const references = (values: unknown, max = 3) =>
      saved.revision === revision && Array.isArray(values)
        ? values
            .slice(0, max)
            .filter(
              (r: { out: string; add: string }) =>
                typeof r?.add === "string" &&
                typeof r.out === "string" &&
                r.add.length <= 250 &&
                r.out.length <= 250,
            )
        : [];
    const refs = references(saved.refs);
    const topic: SessionPlan["topic"] =
      refs.length && ["supply", "holdings", "oracle", "explain"].includes(saved.topic)
        ? saved.topic
        : undefined;
    return {
      rules,
      refs,
      revision,
      topic,
      previous: references(saved.previous),
      history: references(saved.history, 100),
      focus: Number.isInteger(saved.focus) && refs[saved.focus] ? saved.focus : 0,
    };
  }
  if (prefs) return { rules: readRules(prefs)!, refs: [], revision };
  return null;
}

export function useCoachPlan(tools: Tools) {
  const { scope, slug, data, records, lines } = tools;
  const key = "professor:mission:v2:" + scope;
  const [session, set] = useState<SessionPlan | null>(null);
  const [findings, display] = useState<Findings>();
  const [status, note] = useState("");
  const run = useRef(0);
  const mounted = useRef(false);
  const rev = data.revision;
  useEffect(() => {
    if (rev < 0 || !tools.workspace.ready) return;
    ++run.current;
    mounted.current = true;
    const last = restore(key, rev, tools.workspace.values.plan);
    const frame = requestAnimationFrame(() => {
      set(last);
      display(undefined);
      note("");
      if (last) {
        tools.assign(last.rules, pins(last.rules, data.cards));
        note("Plan restored");
      }
    });
    return () => {
      mounted.current = false;
      cancelAnimationFrame(frame);
    };
    // Read a different deck or invalidate references on revision changes, never on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rev, tools.workspace.ready, !!tools.workspace.values.plan]);
  const refs = session?.revision === rev ? session.refs : [];
  const rules: Rules = {
    ...(session?.rules ?? emptyRules(tools.target)),
    goal: tools.goal,
    locks: tools.locked,
    target: tools.target,
  };
  if (session?.rules.lane) rules.lane = tools.lane;
  if (session && session.rules.cap !== null && /^\d+(\.\d{1,2})?$/.test(tools.budget))
    rules.cap = Math.round(+tools.budget * 100);
  const plan = session ? { ...session, rules, refs } : null;
  const report =
    findings?.revision === rev && session && summary(findings.rules) === summary(rules)
      ? findings
      : undefined;
  function commit(next: SessionPlan, save = false) {
    set(next);
    tools.assign(next.rules, pins(next.rules, data.cards));
    const {rules:preferences,...comparison}=next;
    const record={...preferences,comparison};
    const base=JSON.stringify((save?record:tools.workspace.values.plan)??null);
    try { sessionStorage.setItem(key, JSON.stringify({...next,base})); } catch { /* The current tab still has the conversation. */ }
    const stored=save && tools.workspace.put("plan",record);
    note(stored ? "Plan saved with this deck" : "In this tab");
    return save ? stored : true;
  }
  async function checkAdditions(cards: Piece[]) {
    if (!plan) return;
    const skipped = cards.find((c) => rules.reject.includes(c.name));
    if (skipped) throw Error(skipped.name + " is excluded from this plan.");
    if (!rules.owned && rules.cap === null) return;
    if (!records) throw Error("Your binder is unavailable. I can’t verify this change yet.");
    const items = rules.owned ? {} : await quoteTrials(slug, cards);
    const rows = deckBridge(cards, records, items, {}, {}, lines);
    let total = 0;
    for (const card of cards) {
      const source = cost(rows.find((r) => r.card.oracleId === card.oracleId));
      if (!available(source, rules))
        throw Error(
          card.name +
            " doesn’t have a verified copy within your " +
            (rules.owned ? "binder" : "spending limit") +
            ". No change made.",
        );
      total += source.cents ?? 0;
    }
    if (rules.cap !== null && total > rules.cap)
      throw Error("The combined cost exceeds your plan’s limit. No change made.");
  }
  function prepare(question: string) {
    if (readTheme(question)) return null;
    const order = readOrder(question, plan, rules, data.cards);
    if (!order) return null;
    return async (ready: boolean) => {
      const ticket = ++run.current;
      const active = () => ticket === run.current && mounted.current;
      const { step, index, save } = order;
      const next = order.rules;
      if (order.error) return order.error;
      next.locks = pins({ ...next, locks: [...next.locks, ...tools.buildAround] }, data.cards);
      if (step === "forget") {
        let ok = tools.workspace.put("plan", null);
        try {
          sessionStorage.removeItem(key);
        } catch {
          ok = false;
        }
        set(null);
        display(undefined);
        note("");
        tools.reset();
        return ok && await tools.workspace.settled()
          ? "Cleared the coaching plan, budget and skipped upgrades for this deck. Build-around markers still apply."
          : "Cleared this view. Check that your account is connected to clear the saved plan.";
      }
      if (step === "recall")
        return (
          (session ? "Your active plan · " : "Current editor settings · ") +
          summary(rules) +
          (refs.length
            ? ". Last comparison · " + refs.map((r, i) => i + 1 + ". " + r.out + " → " + r.add).join(" / ")
            : "")
        );
      if (step === "save" || step === "adjust") {
        const persistent = !!save || step === "save";
        const stored = commit(
          {
            ...(step === "save" ? plan : null),
            rules: next,
            revision: rev,
            refs: step === "save" ? refs : [],
          },
          persistent,
        );
        if (step === "adjust") display(undefined);
        const confirmed=persistent && stored && await tools.workspace.settled();
        return (confirmed ? "Remembered for this deck. " : persistent ? "I couldn’t save this plan. " : "Current plan · ") + summary(next);
      }
      if (!ready || deckBlockers(data.cards)) {
        if (step === "search") commit({ rules: next, revision: rev, refs: [] }, !!save);
        return (
          deckBlockers(data.cards) ||
          "I need a saved, resolved, legal 100-card list with no active ban alerts. Refresh or check Bracket first."
        );
      }
      const revisiting = [
        "pick",
        "explain",
        "compare",
        "cart",
        "hands",
        "prior",
        "decide",
        "supply",
        "oracle",
      ].includes(step);
      if (revisiting && !refs[index])
        return "I can’t identify that option in the current version. Ask me to compare upgrades first.";
      const old = report?.choices[index];
      if (order.cheaper) {
        if (old?.supply.cents == null)
          return "I don’t have a verified price to beat. Give me a maximum in dollars.";
        if (!old.supply.cents)
          return "That option already costs $0 extra. Ask for another option to compare alternatives.";
        next.cap = old.supply.cents - 1;
      }
      const stock = async (cards: Piece[], quote: boolean) => {
        if ((next.owned || next.cap !== null || step === "cart") && !records)
          throw Error("Your binder is unavailable. I can’t verify those constraints yet.");
        const items = quote ? await quoteTrials(slug, cards) : {};
        return deckBridge(cards, records ?? [], items, {}, {}, lines);
      };
      const ref = refs[index];
      const lastOptions = next.goal === rules.goal ? (refs.length ? refs : (plan?.previous ?? [])) : [];
      const first = order.first ? (plan?.history?.[0] ?? plan?.previous?.[0]) : plan?.previous?.[0];
      const recalled = step === "prior" && first ? [first, ref] : refs;
      if (step === "supply" || step === "oracle") {
        const card =
          old?.trial.plan.add ??
          data.pool.find((c) => c.name === ref.add) ??
          (await tools.owned(next.goal))?.pool.find((c) => c.name === ref.add);
        if (!active() || !card || card.name !== ref.add)
          return "I need to refresh that option before checking the card.";
        if (plan) commit({ ...plan, focus: index, topic: order.holdings ? "holdings" : step });
        if (step === "oracle")
          return [
            card.name,
            card.manaCost,
            card.typeLine,
            card.oracleText || "I don’t have verified rules text for this card.",
          ]
            .filter(Boolean)
            .join("\n");
        if (!records) return "Your binder is unavailable. I can’t check those copies yet.";
        const binder = deckBridge([card], records, {}, {}, {}, lines)[0];
        const owned = holdings(binder);
        if (next.owned || order.holdings) return owned;
        try {
          const [row] = await stock([card], true);
          if (!active()) return "Refresh the current list before checking stock.";
          return owned + "\n" + stockDetails(row, next.cap);
        } catch {
          return owned + " I couldn’t verify current shop prices.";
        }
      }
      if (step === "cart" && next.owned)
        return "This plan uses only cards you own. It doesn't need a purchase.";
      if (!revisiting && !order.cycle) {
        display(undefined);
        commit({ rules: next, revision: rev, refs: [] }, !!save);
      }
      const result =
        (step === "explain" || step === "compare" || step === "decide" || step === "hands") && report
          ? report
          : await investigate(
              data,
              next,
              {
                owned: () => tools.owned(next.goal),
                stock,
                progress: (s) => {
                  if (active()) tools.progress(s);
                },
              },
              tools.focus,
              revisiting ? recalled : undefined,
              order.cycle,
              !order.cycle ? lastOptions : [],
            );
      if (!active()) return "Your list changed. Ask again on the current revision.";
      if (revisiting) {
        const match = result.choices.find(
          (c) => c.trial.plan.add.name === ref.add && c.trial.plan.out?.name === ref.out,
        );
        if (!match)
          return (
            "I could not revalidate " +
            ref.out +
            " → " +
            ref.add +
            " against the current list, budget and binder. No change made."
          );
        if (step === "cart") {
          const [row] = await stock([match.trial.plan.add], true);
          if (!active() || !row || row.owned)
            return "I didn’t add anything. Review the current binder and list.";
          const price = row.offers.find((o) => o.maxQuantity > o.quantity)?.unitPrice;
          if (row.offers.some((o) => o.quantity > 0)) return "There’s already a copy in your cart.";
          if (
            !price ||
            (next.cap !== null && Math.round(price * 100) > next.cap) ||
            Math.round(price * 100) !== match.supply.cents
          )
            return "The price or availability changed. Compare again before buying.";
          tools.cart(row, next.cap == null ? price : next.cap / 100);
          return "Check the exact printing and price in your cart preview. Nothing has been added yet.";
        }
        if (step === "explain") {
          if (plan) commit({ ...plan, focus: index, topic: "explain" });
          return explainChoice(match, true);
        }
        if (step === "hands") return compareKeeps(data.cards, result.choices);
        if (step === "prior" && result.choices.length !== 2)
          return "The prior option no longer meets the current plan. I won’t recommend it without a fresh check.";
        if (step === "compare" || step === "prior" || step === "decide") {
          const pick = recommendation(result.choices);
          display(result);
          commit({
            ...plan,
            rules: next,
            revision: rev,
            refs: result.choices.map((c) => identify(c.trial.plan)),
            focus: pick.focus,
            topic: undefined,
          });
          return pick.text;
        }
        if (plan) commit({ ...plan, focus: index, topic: "explain" });
        tools.preview(match.trial.plan, result.pairs);
        return "Preview only. " + explainChoice(match);
      }
      if (order.cycle && !result.choices.length && summary(next) === summary(rules))
        return "I’ve run out of new verified choices for these constraints. I kept the last options available for comparison. Try changing the goal or budget.";
      display(result);
      const fresh = result.choices.map((r) => identify(r.trial.plan));
      const history = order.cycle
        ? [...(plan?.history?.length ? plan.history : refs), ...fresh].slice(0, 100)
        : fresh;
      commit({ rules: next, revision: rev, previous: lastOptions, history, refs: fresh }, !!save);
      if (/\b(compare|experiments?|test three)\b/i.test(question)) tools.compare();
      return [result.why, result.choices.length ? explainChoice(result.choices[0]) : ""]
        .filter(Boolean)
        .join(" ");
    };
  }
  function checkpoint(turn: number) {
    if (plan) commit({ ...plan, rules: { ...rules, turn }, refs: [], history: [], previous: [] });
  }
  function adjust(goal:Rules["goal"],target:Rules["target"]){
    commit({rules:{...rules,goal,target},revision:rev,refs:[]});
  }
  return { prepare, checkAdditions, session: plan, report, status:tools.workspace.error || (tools.workspace.saving?"Saving…":status), checkpoint, adjust };
}
export function CoachPanel({
  coach,
  ask,
  disabled,
}: {
  coach: ReturnType<typeof useCoachPlan>;
  ask: (q: string) => void;
  disabled: boolean;
}) {
  const { session, report, status } = coach;
  if (!session) return null;
  return (
    <aside className="cp" aria-label="Professor plan">
      <div className="cp-bar">
        <b>{summary(session.rules)}</b>
        <small>{status}</small>
        {!report && (
          <button disabled={disabled} type="button" onClick={() => ask("Run experiments")}>
            Recheck swaps
          </button>
        )}
        <button disabled={disabled} type="button" onClick={() => ask("Remember this plan")}>
          Remember
        </button>
        <button disabled={disabled} type="button" onClick={() => ask("Forget this plan")}>
          Clear plan
        </button>
      </div>
      {report && (
        <>
          <p className="cp-stages">{report.stages.join("  ·  ")}</p>
          <div className="cp-grid">
            {report.choices.map(({ trial, advice, supply, check, proof }, i) => (
              <article key={trial.plan.add.key}>
                <small>
                  {i + 1} ·{" "}
                  {
                    {
                      trial: "Worth testing",
                      tradeoff: "Tradeoff",
                      keep: "Keep original",
                      unclear: "Uncertain",
                    }[advice.stance]
                  }
                </small>
                <span>− {trial.plan.out?.name}</span>
                <strong>+ {trial.plan.add.name}</strong>
                <span>{check}</span>
                {proof.evidence && (
                  <small>
                    {proof.evidence.split(". ")[0]}
                    {proof.evidence.includes(". ") ? "." : ""}
                  </small>
                )}
                <b>{sourceLine(supply)}</b>
                <div>
                  <button
                    disabled={disabled}
                    type="button"
                    onClick={() => ask("Why option " + (i + 1) + "?")}
                  >
                    Why?
                  </button>
                  <button disabled={disabled} type="button" onClick={() => ask("Preview option " + (i + 1))}>
                    Preview
                  </button>
                  <button
                    disabled={disabled}
                    type="button"
                    onClick={() => ask("Show printings for option " + (i + 1))}
                  >
                    Copies
                  </button>
                  {supply.from === "shop" && (
                    <button
                      disabled={disabled}
                      type="button"
                      onClick={() => ask("Add option " + (i + 1) + " to my cart")}
                    >
                      Cart preview
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          {report.choices.length > 0 && (
            <>
              <p>These deals measure mana access. A trigger or a win still depends on play.</p>
              <div className="cp-actions">
                {[
                  "Which one would you choose?",
                  "Which one kept the most hands?",
                  "Show me another swap",
                ].map((q, i) => (
                  <button type="button" key={q} disabled={disabled} onClick={() => ask(q)}>
                    {["Professor’s pick", "Compare opening hands", "More options"][i]}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </aside>
  );
}
