import { winningLines } from "../semantic-visualization/finishes";
import { chance, jobsOf, type Piece } from "./workshop";
const entrySources = [
  { name: "Impact Tremors", damage: 1 },
  { name: "Purphoros, God of the Forge", damage: 2 },
  { name: "Witty Roastmaster", damage: 1 },
  { name: "Agate Instigator", damage: 1 },
];
export function entryDamage(names: string[]) {
  const pieces = entrySources.filter((c) => names.includes(c.name));
  return { pieces, damage: pieces.reduce((n, c) => n + c.damage, 0) };
}
export function answerEntryMath(names: string[], question: string) {
  const lower = question.toLowerCase();
  if (/doubl|tripl|prevention|replacement effect|damage multiplier|copies of|instead of|without|lifelink/i.test(lower))return;
  if (!/how many|calculate|lethal|how much/.test(lower) || !/(?:entries|enter|tokens|goblins)/.test(lower))
    return;
  const named = entrySources.filter((p) => lower.includes(p.name.toLowerCase().split(",")[0]));
  if (!named.length || named.some((c) => !names.includes(c.name))) return;
  const { damage, pieces } = entryDamage(named.map((c) => c.name));
  const goal = lower.match(/(\d{1,4})\s*(?:damage|life|hp)\b/);
  const count = lower.match(/(\d{1,4})\s+(?:creature |goblin )?(?:entries|tokens|creatures|goblins)/);
  const rate =
    pieces.map((c) => c.name + " (" + c.damage + ")").join(" + ") +
    " = " +
    damage +
    " damage to each opponent per creature entering under your control.";
  const qty = goal ? Math.ceil(Number(goal[1]) / damage) : count ? Number(count[1]) : null;
  const note =
    " Counting one copy of each listed source already in play, no prevention, multipliers or extra triggers.";
  return (
    rate +
    (qty != null
      ? " " + qty + " entries deal " + qty * damage + " to each opponent."
      : " At 40 life each, " + Math.ceil(40 / damage) + " entries are lethal.") +
    note
  );
}
type Lane = "Swarm" | "Sweepers" | "Combo" | "Graveyard" | "Air force";
export const lanes: Lane[] = ["Swarm", "Sweepers", "Combo", "Graveyard", "Air force"];
export function matchup(cards: Piece[], lane: Lane, turn: number) {
  const library = cards.filter((c) => !c.isCommander),
    n = library.reduce((s, c) => s + c.quantity, 0);
  const plans: Record<Lane, [string, RegExp, string]> = {
    Swarm: [
      "Reset a wide board",
      /destroy all creatures|exile all creatures|damage to each creature|all creatures get -|return all [^.]*creatures|creatures your opponents control get -|prevent all combat damage/i,
      "Decide which permanents you can afford to lose before sweeping. A Fog buys a turn and leaves the board intact.",
    ],
    Sweepers: [
      "Preserve a board or stop the wipe",
      /creatures you control gain indestructible|permanents you control gain|phase out|counter target (?:noncreature )?spell|exile (?:any number|all|up to two) [^.]*you control/i,
      "Keep mana open. Indestructible fails against exile and bounce. Hold a rebuilding threat back.",
    ],
    Combo: [
      "Disrupt a key spell or ability",
      /counter target (?:noncreature |activated |triggered |instant or sorcery )?(?:spell|ability)|opponents? can.t cast|can.t activate|activated abilities [^.]*can.t be activated|can.t search|each player can.t cast more/i,
      "Identify the last reversible step. A creature removal spell cannot undo an ability that is already on the stack.",
    ],
    Graveyard: [
      "Cut off recursion",
      /exile (?:all cards|target card|up to [^.]* cards?|all graveyards|target player.s graveyard)[^.]*graveyard|cards in graveyards|cards? in [^.]*graveyards? can.t|if a card [^.]*graveyard [^.]*exile it instead|exile all graveyards/i,
      "Hold instant-speed exile for a targeted return. Check whether a replacement effect also breaks your own recursion.",
    ],
    "Air force": [
      "Contest an attack in the air",
      /\b(?:flying|reach)\b|destroy target creature|exile target creature|return target creature to/i,
      "Keep a blocker for the evasive attacker. Verify it can block and whether removal hits the actual threat.",
    ],
  };
  const [title, pattern, tip] = plans[lane];
  const all = library.filter(
    (c) =>
      !c.land &&
      c.mv !== null &&
      c.mv <= turn &&
      pattern.test(c.oracleText.replace(/\([^()]*\)/g, "")) &&
      (lane !== "Air force" ||
        jobsOf(c).includes("Answers") ||
        (/\bCreature\b/.test(c.typeLine) && /^(?:[^.\n]*, )?(?:Flying|Reach)\b/im.test(c.oracleText))),
  );
  const restricted = all.filter((c) =>
    /if it.s (?:blue|red|black|white|green)|counter target (?:blue|red|black|white|green)|unless its controller pays|only if|counter target .* that targets/i.test(
      c.oracleText,
    ),
  );
  const hits = all.filter((c) => !restricted.includes(c));
  const num = hits.reduce((s, c) => s + c.quantity, 0);
  return {
    hits,
    restricted,
    title,
    tip,
    num,
    n,
    prob: chance(n, num, 7 + turn, 1),
    second: chance(n, num, 7 + turn, 2),
    plus: num < n ? chance(n, num + 1, 7 + turn, 1) : null,
  };
}
export function finish(cards: Piece[], life: number, opponents: number) {
  const leaders = cards.filter(c => c.isCommander).map(c => c.name);
  return [
    ...legacyFinish(cards, life, opponents),
    ...winningLines(cards, leaders).map(line => ({
      title: line.title,
      pieces: line.names,
      text: (life !== 40 || opponents !== 3 ? "Worked example using its own starting conditions. " : "") +
        line.steps.join(" ") + " " + line.caveat,
    })),
  ];
}

export function legacyFinish(cards: Piece[], life: number, opponents: number) {
  const has = (name: string) => cards.some((c) => c.name === name);
  const perEntry = entryDamage(cards.map((c) => c.name)).damage;
  const results: { title: string; text: string; pieces: string[] }[] = [];
  if (has("Krenko, Mob Boss") && perEntry) {
    const goal = Math.ceil(life / perEntry);
    const taps = Math.ceil(Math.log2(1 + goal / 3));
    results.push({
      title: "Krenko · win without attacking",
      pieces: [
        "Krenko, Mob Boss",
        "Impact Tremors",
        "Purphoros, God of the Forge",
        "Witty Roastmaster",
        "Agate Instigator",
      ].filter(has),
      text:
        "With all listed payoffs in play each new Goblin deals " +
        perEntry +
        " to each opponent. You need " +
        goal +
        " entries to finish " +
        opponents +
        " opponents at " +
        life +
        " life each. Starting with three Goblins including Krenko, " +
        taps +
        " activations make " +
        3 * (2 ** taps - 1) +
        " tokens if none die. Give Krenko haste or survive a turn, then untap between activations.",
    });
  }
  if (has("Utvara Hellkite") && has("Scourge of Valkas"))
    results.push({
      title: "Separate triggers compound the damage",
      pieces: ["Utvara Hellkite", "Scourge of Valkas"],
      text: "With D Dragons to start and k separate one-token triggers, Scourge damage is k × D + k × (k + 1) / 2. Four triggers with nine Dragons deal 10 + 11 + 12 + 13 = 46 before combat if each damage trigger resolves immediately. Four tokens entering together would instead count thirteen Dragons four times. Recount after any removal.",
    });
  if (has("Miirym, Sentinel Wyrm") && has("Twinflame Tyrant"))
    results.push({
      title: "Miirym · 24 commander damage",
      pieces: ["Miirym, Sentinel Wyrm", "Twinflame Tyrant"],
      text:
        "Copy the Tyrant before combat. Six unblocked power doubles twice. That knocks out one opponent by commander damage. You still need to connect with " +
        (opponents - 1) +
        " more players if this is the only route.",
    });
  if (has("Brago, King Eternal") && has("Myr Battlesphere"))
    results.push({
      title: "Brago · build the second attack",
      pieces: ["Brago, King Eternal", "Myr Battlesphere"],
      text:
        "Each successful Brago blink creates another four Myr. A later Battlesphere attack can tap untapped Myr for direct damage to the defending player. One attack trigger with " +
        life +
        " untapped Myr can take down one opponent at " +
        life +
        " life. Declaring those Myr as attackers normally taps them first.",
    });
  if (has("Craterhoof Behemoth"))
    results.push({
      title: "Craterhoof · count lethal before committing",
      pieces: ["Craterhoof Behemoth"],
      text:
        "With no blockers, ten ready 1/1s and Craterhoof entering as creature eleven attack for 10 × 12 + 16 = 136. Your table has " +
        opponents * life +
        " life across " +
        opponents +
        " players. Allocate whole attackers and reserve damage for blockers. Tokens made this turn need haste.",
    });
  return results;
}
