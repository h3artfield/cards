import { runRehearsal } from "./rehearsal";
import type { Plan } from "./plans";
export const variations = [
  {
    angle: "Order accuracy",
    headline: "Both pickups include Lightning Bolt. Which one needs the Island?",
    evidence: [0, 1],
  },
  {
    angle: "Shelf change",
    headline: "A clerk just moved the Island. Where would you look now?",
    evidence: [2],
  },
  {
    angle: "Closing the loop",
    headline: "One pickup is complete. What’s left on its pull list?",
    evidence: [3],
  },
];
export const work = [
  [
    "Find a warm introduction",
    "Confirm the operator asked for a demo. A public contact page does not establish permission.",
    "One permission record and an invitation draft.",
    "Ask once. Stop without consent or after an opt-out.",
  ],
  [
    "Test merchant search intent",
    "Use exact pickup terms such as card shop order picking software. Exclude tracking numbers, personal orders, jobs and free card values.",
    "Separate pickup landing page and merchant query exclusions.",
    "Pause at $30 without a qualified start or $60 without a qualified demo.",
  ],
  [
    "Check a trade placement",
    "Get an audience breakdown and a written rate before reserving space. No member list.",
    "One publisher quote with placement dates and cancellation terms.",
    "Reject unclear audience claims and placements above the acquisition ceiling.",
  ],
  [
    "Cut a vertical walkthrough",
    "Open on both lists for 3 seconds. Switch to B, move Island and show A again. Hold the final action for 3 seconds.",
    "Three captioned cuts, one per opening. Capture fresh demo footage.",
    "After three cuts, change distribution if no verified operator responds.",
  ],
  [
    "Qualify paid video",
    "Compare two first frames against the organic clip. Require captions, a legible phone list and a tested destination.",
    "Two vertical ads and one holdout with the same offer.",
    "No media until the organic test shows merchant interest. Recheck at $50.",
  ],
];
export type Batch = ReturnType<typeof prepare>;
export function prepare(
  plan: Plan,
  i: number,
  v: number,
  limit: number,
  quote: number,
  checks = runRehearsal(),
) {
  const creative = variations[v],
    cap =
      plan.budget === null && !quote
        ? null
        : Math.round((plan.agentCap + (plan.budget === null ? quote : plan.initialMedia)) * 100) / 100;
  const code = plan.name.toLowerCase() + "-pickup-v1-" + ["a", "b", "c"][v];
  const link = "/try-pickup?campaign=" + code;
  const passed = checks.length === 4 && checks.every((c) => c.passed);
  const blocked = !passed
    ? "Repair demo"
    : cap === null
      ? "Await quote"
      : cap > limit
        ? "Over limit"
        : "Ready for review";
  const proof = creative.evidence.map((n) => checks[n]?.action);
  const text = passed
    ? creative.headline + " Try a four-step pickup with fictional orders. " + link
    : "Withheld until the sample order checks pass.";
  return {
    agent: plan.name,
    code,
    link,
    cap,
    blocked,
    proof,
    text,
    channel: plan.channel,
    deliverable: work[i][2],
    stop: work[i][3],
    checks,
    authorizedUSD: 0,
    externalActions: false,
    created: new Date().toISOString(),
  };
}
export function reserve(queue: Batch[], packet: Batch, limit: number) {
  const rest = queue.filter((p) => p.agent !== packet.agent);
  if (
    packet.blocked !== "Ready for review" ||
    packet.cap === null ||
    Math.round(100 * (rest.reduce((s, p) => s + (p.cap ?? 0), 0) + packet.cap)) > Math.round(100 * limit)
  )
    return queue;
  return [...rest, packet];
}
