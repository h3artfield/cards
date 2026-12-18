import { chance } from "./opening-odds";
import { adviseHand, isLand, manaFits, sources } from "./experiments";
import { jobsOf, type Piece } from "./workshop";

export type PracticeHand = {
  revision: number;
  held: Piece[];
  library: Piece[];
  mulligans: number;
  bottom: number[];
  kept: boolean;
};

const tapped = (card: Piece) => /\benters (?:the battlefield )?tapped\b/i.test(card.oracleText);
const earlyPriority = (card: Piece) => {
  const roles = jobsOf(card);
  if (roles.includes("Ramp")) return 6;
  if (roles.includes("Draw")) return 5;
  if (roles.includes("Answers")) return 4;
  if (roles.includes("Protection")) return 3;
  return 2;
};

// Search legal choices of distinct direct land sources. Never simulate a future draw
// or spend the same spell twice. Triggered mana and ramp are deliberately uncredited.
export function sequenceHand(cards: Piece[]) {
  const lands = cards.filter(isLand);
  const spells = cards
    .filter((c) => !isLand(c) && c.mv != null && c.mv <= 3)
    .sort((a, b) => earlyPriority(b) - earlyPriority(a));
  let best = { score: -1, steps: [] as string[] };
  function visit(played: Piece[], left: Piece[], remaining: Piece[], steps: string[], score: number) {
    const turn = steps.length + 1;
    if (turn > 3) {
      if (score > best.score) best = { score, steps };
      return;
    }
    // Equivalent copies of the same basic are interchangeable.
    const choices = left.length
      ? left.filter((c, i) => left.findIndex((other) => other.key === c.key) === i)
      : [null];
    for (const land of choices) {
      const next = land ? [...played, land] : played;
      const usable = land && tapped(land) ? played : next;
      const available = remaining.filter((c) => manaFits(c, usable, turn));
      // One material play per turn. Allow waiting rather than consuming interaction.
      const options = [...available.slice(0, 4), null];
      for (const play of options) {
        const reactive =
          play &&
          /\binstant\b/i.test(play.typeLine) &&
          jobsOf(play).some((j) => j === "Answers" || j === "Protection");
        const action = play ? (reactive ? "hold up " : "consider ") + play.name : "";
        const step =
          (land ? land.name + (tapped(land) ? " (assume tapped)" : "") : "Need another land") +
          (action ? ", " + action : "");
        const gain = (play ? earlyPriority(play) * (4 - turn) : 0) + (land && sources(land).length ? 0.1 : 0);
        visit(
          next,
          land ? left.filter((_, i) => i !== left.indexOf(land)) : left,
          play ? remaining.filter((_, i) => i !== remaining.indexOf(play)) : remaining,
          [...steps, turn + ". " + step],
          score + gain,
        );
      }
    }
  }
  if (cards.length <= 10) visit([], lands, spells, [], 0);
  return best.steps;
}

export function describeHand(hand: PracticeHand) {
  const owed = Math.max(0, hand.mulligans - 1);
  const visible = hand.held.filter((_, i) => !hand.bottom.includes(i));
  const a = adviseHand(hand.held, hand.bottom, owed, hand.kept, hand.library);
  const landCount = visible.filter(isLand).length;
  const remaining =
    hand.kept && owed ? hand.library.slice(0, Math.max(0, hand.library.length - owed)) : hand.library;
  const need = Math.max(0, 3 - landCount);
  const draws = Math.min(3, remaining.length);
  const p = need && draws ? chance(remaining.length, remaining.filter(isLand).length, draws, need) : null;
  const steps = sequenceHand(visible);
  const reasons = [
    a.call +
      " · " +
      landCount +
      " land " +
      (landCount === 1 ? "option" : "options") +
      " in " +
      visible.length +
      " cards.",
    !hand.kept && !hand.mulligans ? "Your first multiplayer mulligan is free." : "",
    a.bottom ? "Consider bottoming " + a.bottom + " first. Recheck after selecting it." : "",
    a.blocked
      ? "Check the mana for " + a.blocked + ". The direct sources here don’t cover its cost by turn two."
      : "",
    p != null
      ? p + "% to reach three land options within " + draws + " more draws (" + need + " needed)."
      : "",
    steps.length ? "A possible first three turns from these cards\n" + steps.join("\n") : "",
    "This counts modal lands as land options and direct sources only. Check land conditions, extra costs and legal targets. No future draw order was used.",
  ];
  return reasons.filter(Boolean).join("\n");
}

const normalize = (text: string) => text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
const contains = (text: string, name: string) =>
  (" " + text.replace(/[^\p{L}\p{N}]+/gu, " ") + " ").includes(
    " " + name.replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ",
  );
const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const number = (word: string) => (/^\d+$/.test(word) ? Number(word) : words.indexOf(word));
function sampleSize(text: string) {
  const turn = text.match(/\bturn\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
  if (turn) return 7 + number(turn[1]);
  if (/\b(?:opening|opener|initial seven|start with)\b/.test(text)) return 7;
  const first = text.match(/\bfirst (\d+) cards/);
  if (first) return Number(first[1]);
  return null;
}
function miss(n: number, k: number, draws: number) {
  let result = 1;
  for (let i = 0; i < draws; i++) result *= Math.max(0, n - k - i) / (n - i);
  return result;
}
export function pairChance(n: number, a: number, b: number, draws: number, both: boolean) {
  // Disjoint names. Inclusion-exclusion works for repeated basics as well as singletons.
  const neither = miss(n, a + b, draws);
  const value = both ? 1 - miss(n, a, draws) - miss(n, b, draws) + neither : 1 - neither;
  return Math.round(Math.max(0, value) * 10000) / 100;
}

export function drawQuestion(cards: Piece[], prompt: string, previous = ""): string | null {
  let text = normalize(prompt);
  const follow =
    /^(?:(?:and|how about|what about|what if|instead|now) )?(?:by |on )?(?:turn (?:\d+|\w+)|(?:the |my )?opening (?:seven|hand))[?!.]*$/i.test(
      text,
    );
  if (follow && /\b(?:odds|probability|chance|chances|how likely|how often)\b/i.test(previous)) {
    text =
      normalize(previous).replace(
        /\b(?:by |on )?turn \w+|\b(?:in )?(?:the |my )?opening (?:seven|hand)|first \d+ cards/g,
        "",
      ) +
      " " +
      text.replace(/^(?:and|how about|what about|what if|instead|now) /, "");
  }
  text = text.replace(/\bthird land(?: drop)?\b/g, "3 lands").replace(/\bstart with\b/g, "opening");
  if (
    !/\b(?:odds|probability|chances?|how likely|how often)\b/.test(text) ||
    /\b(?:mulligan|after|without|untapped|cast|playable|buy|swap|replace|cut|tutor|before turn|draw step|opponent|on the play)\b/.test(
      text,
    )
  )
    return null;
  const seen = sampleSize(text);
  if (seen === null) return null;
  const library = cards.filter((c) => !c.isCommander && !c.bench);
  const n = library.reduce((sum, c) => sum + c.quantity, 0);
  if (seen < 1 || n < seen) return "I need a library of at least " + seen + " cards to calculate that draw.";
  const names = cards.filter((c) => !c.bench && contains(text, normalize(c.name.split(" // ")[0])));
  let result: string;
  if (names.length === 1 || names.length === 2) {
    if (names.some((c) => c.isCommander))
      return (
        names.find((c) => c.isCommander)!.name +
        " starts in the command zone and is excluded from library draws."
      );
    if (/\b(?:exactly|at least|at most|more than|fewer than|copies|lands|with replacement)\b/.test(text))
      return null;
    if (names.length === 2) {
      const both = /\b(?:both|and|together)\b/.test(text) && !/\b(?:either|or)\b/.test(text);
      if (!both && !/\bor\b/.test(text)) return null;
      const [a, b] = names;
      result =
        pairChance(n, a.quantity, b.quantity, seen, both) +
        "% to see " +
        (both ? "both " : "at least one of ") +
        a.name +
        (both ? " and " : " or ") +
        b.name +
        ".";
    } else {
      const c = names[0];
      if (/\b(?:either|both|or|and a|and an)\b/.test(text)) return null;
      result =
        Math.round((1 - miss(n, c.quantity, seen)) * 10000) / 100 +
        "% to see " +
        c.name +
        " (" +
        c.quantity +
        " in the library).";
    }
  } else {
    if (
      names.length ||
      /\b(?:and|or|with|plus|green|red|blue|white|black|source|nonland|modal|basic|nonbasic|cheap|more than|less than|fewer|between)\b/.test(
        text,
      )
    )
      return null;
    const matches = text.match(
      /\b(?:(exactly|at most|at least) )?(?:(\d+|zero|one|two|three|four|five|six|seven|a|an) )?(land(?:s| drop)?|ramp(?: cards?)?|removal|interaction|answers?|protection|card draw|creatures?|artifacts?|instants?|sorceries|enchantments?|dragons?|elves|birds?)\b/g,
    );
    if (matches?.length !== 1) return null;
    const match = matches[0].match(
      /^(?:(exactly|at most|at least) )?(?:(\d+|zero|one|two|three|four|five|six|seven|a|an) )?(.+)$/,
    )!;
    const k = match[2] && !/^an?$/.test(match[2]) ? number(match[2]) : 1;
    if (k < 0 || k > seen) return null;
    const role = match[3].replace(/ cards?$/, "");
    const job = /^ramp/.test(role)
      ? "Ramp"
      : /^(removal|interaction|answer)/.test(role)
        ? "Answers"
        : role === "protection"
          ? "Protection"
          : role === "card draw"
            ? "Draw"
            : null;
    const lands = role.startsWith("land");
    const type = role === "elves" ? "elf" : role === "sorceries" ? "sorcery" : role.replace(/s$/, "");
    const hits = library.filter((c) =>
      lands ? isLand(c) : job ? jobsOf(c).includes(job) : contains(normalize(c.typeLine), type),
    );
    const count = hits.reduce((sum, c) => sum + c.quantity, 0);
    const bound = match[1] ?? (k === 0 ? "exactly" : "at least");
    const probability = chance(n, count, seen, bound === "at most" ? 0 : k, bound === "at least" ? seen : k);
    const label = lands ? "land options" : job ? job.toLowerCase() + " cards" : type + " cards";
    result = probability + "% for " + bound + " " + k + " " + label + " (" + count + " of " + n + ").";
    if (job)
      result +=
        " Role estimates include " +
        (hits
          .slice(0, 3)
          .map((c) => c.name)
          .join(", ") || "no identified cards") +
        ".";
    if (lands && hits.some((c) => c.flexLand)) result += " Modal land backs count as land options.";
  }
  return (
    result +
    " First " +
    seen +
    " cards from a " +
    n +
    "-card library, before mulligans or extra draws." +
    (seen > 7 ? " I count one draw per multiplayer turn." : "")
  );
}
