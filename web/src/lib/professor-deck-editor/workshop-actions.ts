import type { Tool } from "./assistant-tools";
import { planAccountCards } from "./customer-tools";
import { normalizeCardName } from "../collection/owned-index";
import { changeOps, diagnose, jobsOf, type Evidence, type Plan, type Piece, type Target } from "./workshop";

import { previewExchange } from "./workshop";
import { isBasicLandNameV1 } from "./types-v1";
export type WorkshopAction = Tool & {
  edits?: Tool[];
  quantities?: Record<string, number>;
  missingNames?: string[];
  matchingNames?: string[];
};

// Resolve each selection at the time of the question, before a response can
// race with a selection change. A group of actions gets one subtotal and one
// confirmation. Never broaden an empty or ambiguous group to the whole deck.
export function groupWorkshopActions(actions: Tool[], selection: string[], cards: Piece[]) {
  const result: WorkshopAction[] = [];
  const rejected: string[] = [];
  const key = (t: Tool) => (t.type === "hold" ? "cart" : t.type === "add" ? "swap" : t.type);
  const seen = new Set<string>();
  for (const t of actions) {
    const kind = key(t);
    const group = actions.filter((c) => key(c) === kind);
    if (kind === "swap" && group.length > 1) {
      if (!seen.has(kind)) result.push({ ...t, edits: group });
      seen.add(kind);
      continue;
    }
    if (!["binder", "removeBinder", "cart"].includes(kind)) {
      if (t.scope === "selection") {
        if (!selection.length) {
          rejected.push("Select the cards to use first.");
          continue;
        }
        result.push({ ...t, scope: "named", cards: selection });
      } else result.push(t);
      continue;
    }
    if (seen.has(kind)) continue;
    seen.add(kind);
    if (
      group.length === 1 &&
      t.scope === "deck" &&
      !t.cards.length &&
      kind !== "removeBinder" &&
      t.quantity == null
    ) {
      result.push(t);
      continue;
    }
    try {
      const decks = group.filter((a) => a.scope === "deck");
      const whole = decks[0];
      if (
        whole &&
        (decks.length !== 1 ||
          kind === "removeBinder" ||
          whole.cards.length ||
          whole.quantity != null ||
          !cards.length)
      )
        throw Error("Choose specific cards for that action.");
      // Whole-deck purchases use the deck's own quantities. Validate any
      // additional names independently, then quote the entire request once.
      const plan = planAccountCards(
        group.filter((a) => a.scope !== "deck"),
        selection,
      );
      if (whole) {
        const extra = new Set(plan.items.map((i) => normalizeCardName(i.name)));
        if (cards.some((c) => extra.has(normalizeCardName(c.name))))
          throw Error("A named card also appears in this deck. Specify just one quantity for it.");
        if (whole.maxSubtotal != null) {
          if (!Number.isFinite(whole.maxSubtotal) || whole.maxSubtotal < 0)
            throw Error("Confirm your spending limit.");
          plan.maxSubtotal = Math.min(plan.maxSubtotal ?? Infinity, whole.maxSubtotal);
        }
        plan.items.push(
          ...cards.map((c) => ({ name: c.name, quantity: c.quantity, missing: !!whole.missing, samePrinting:whole.samePrinting })),
        );
      }
      if (group.length === 1 && t.scope !== "selection") {
        result.push(t);
        continue;
      }
      const quantities = Object.fromEntries(
        plan.items.map((i) => {
          const requested = group.find((a) =>
            a.scope === "selection" ? selection.includes(i.name) : a.cards.includes(i.name),
          );
          const card = cards.find((c) => c.name === i.name);
          return [
            i.name,
            requested?.quantity ?? (kind === "removeBinder" ? 1 : (card?.quantity ?? i.quantity)),
          ];
        }),
      );
      result.push({
        ...t,
        type: group.some((a) => a.type === "hold") ? "hold" : t.type,
        scope: "named",
        cards: plan.items.map((i) => i.name),
        quantity: undefined,
        quantities,
        missing: plan.items.some((i) => i.missing),
        missingNames:
          plan.items.some((i) => i.missing) && plan.items.some((i) => !i.missing)
            ? plan.items.filter((i) => i.missing).map((i) => i.name)
            : undefined,
        ...(group.some(a=>a.samePrinting)?{samePrinting:true,
          matchingNames:plan.items.filter(i=>i.samePrinting).map(i=>i.name)}:{}),
        maxSubtotal: plan.maxSubtotal,
      });
    } catch (e) {
      rejected.push(e instanceof Error ? e.message : "Choose specific cards first.");
    }
  }
  return { actions: result, rejected };
}

export function editActionLabel(edits: Tool[]) {
  const adds = edits.filter((t) => t.type === "add").length;
  return (
    "Preview " +
    [
      adds !== edits.length ? edits.length - adds + " swap" + (edits.length - adds !== 1 ? "s" : "") : "",
      adds ? adds + " addition" + (adds !== 1 ? "s" : "") : "",
    ]
      .filter(Boolean)
      .join(" + ")
  );
}

type ExactMatch = { revision: number; pool: Piece[] };
export async function planWorkshopEdits(
  edits: Tool[],
  data: Evidence,
  target: Target,
  locked: string[],
  lookup: (name: string) => Promise<ExactMatch>,
  check: (cards: Piece[]) => Promise<void>,
) {
  const active = new Set(data.cards.map((c) => c.name));
  const used = new Set<string>();
  const incoming = new Set<string>();
  const next = new Set(data.cards.map((c) => c.key));
  const additions = edits.filter((t) => t.type === "add").length;
  const total = data.cards.reduce((n, c) => n + c.quantity, 0);
  if (!edits.length || total + additions > 100) throw Error("Choose a cut for each card over 100.");
  const intent = edits.map((t) => {
    if ((t.type !== "swap" && t.type !== "add") || t.cards.length !== (t.type === "swap" ? 2 : 1))
      throw Error("Each exchange needs an exact pair.");
    const name = t.cards.at(-1)!;
    const basic=isBasicLandNameV1(name)&&data.cards.find(c=>c.name===name&&!c.unknown);
    if (!name || incoming.has(name) || active.has(name)&&!basic || basic&&used.has(basic.key))
      throw Error(name + " is already in this list or requested twice.");
    incoming.add(name);
    let out: Piece | null = null;
    if (t.type === "swap") {
      out = data.cards.find((c) => c.name === t.cards[0]) ?? null;
      if (!out || out.isCommander || (out.quantity !== 1 && !isBasicLandNameV1(out.name)) || locked.includes(out.name) || used.has(out.key) || incoming.has(out.name))
        throw Error(
          "Choose a different cut for " + name + ". Each cut must be a distinct, unprotected single copy.",
        );
      used.add(out.key);
    }
    return { name, out, basic:basic||undefined };
  });
  const matches = await Promise.all(intent.map(({ name,basic }) => basic?
    {revision:data.revision,pool:[{...basic,quantity:1}]}:lookup(name)));
  const swaps: Plan[] = intent.map(({ name, out,basic }, i) => {
    const { revision, pool } = matches[i];
    if (revision !== data.revision) throw Error("The deck changed. Ask again for the current list.");
    const add = pool.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!add || add.quantity !== 1 || add.isCommander || !basic && next.has(add.key))
      throw Error("No eligible match for " + name + ". Check spelling, colors, legality and earlier cuts.");
    next.add(add.key);
    const roles = jobsOf(add).join(", ") || add.typeLine;
    return {
      out,
      add,
      existingCopies:basic?.quantity,
      weight: 0,
      reason: "In · " + roles + (out ? "\nOut · " + (jobsOf(out).join(", ") || out.typeLine) : ""),
    };
  });
  await check(swaps.map((p) => p.add));
  const updated = swaps.reduce(previewExchange,data.cards);
  // Per-card lists of potential pairs exclude the other new cards. Do not
  // report complete combo coverage without checking the final list.
  const report = diagnose(updated, target, null);
  const batches = swaps.map(changeOps);
  return {
    swaps,
    report,
    ops: batches.flatMap((b) => b.ops),
    undo: batches.reverse().flatMap((b) => b.undo),
  };
}
