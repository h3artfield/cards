// Shared controlled mana and curve rehearsal. This is not a rules engine.
const colors = "WUBRGC";
const bit = (s) => 1 << colors.indexOf(s),
  bits = (a) => a.reduce((n, k) => n | bit(k), 0);
const any = 31,
  C = 32;
const pop = Array.from({ length: 64 }, (_, v) => v.toString(2).replaceAll("0", "").length);
function cost(str) {
  if (!str) return null;
  const pips = [];
  let generic = 0;
  for (const [, token] of str.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(token)) generic += Number(token);
    else if (/^[WUBRGC](?:\/[WUBRGC])?$/.test(token)) pips.push(bits(token.split("/")));
    else return null;
  }
  pips.sort((a, b) => pop[a] - pop[b]);
  return { pips, generic, mv: generic + pips.length };
}
// Distinct mana units, including flexible lands. Backtrack through hybrids and narrow sources first.
function pay(pool, price, discount = 0) {
  if (!price || pool.length < price.pips.length + Math.max(0, price.generic - discount)) return null;
  const available = pool.slice().sort((a, b) => pop[a] - pop[b]);
  function choose(k) {
    if (k === price.pips.length) return true;
    let prev = -1;
    for (let i = 0; i < available.length; i++) {
      const unit = available[i];
      if (unit === prev || !(unit & price.pips[k])) continue;
      prev = unit;
      available.splice(i, 1);
      if (choose(k + 1)) return true;
      available.splice(i, 0, unit);
    }
    return false;
  }
  return choose(0) ? available.slice(Math.max(0, price.generic - discount)) : null;
}
const basicTypes = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
const types = (text) => basicTypes.reduce((n, t, i) => (text.includes(t) ? n | (1 << i) : n), 0);
const searchSpells = new Set([
  "Nature's Lore",
  "Three Visits",
  "Farseek",
  "Rampant Growth",
  "Cultivate",
  "Kodama's Reach",
  "Migration Path",
  "Skyshroud Claim",
  "Sakura-Tribe Elder",
  "Topiary Stomper",
  "Solemn Simulacrum",
  "Map the Frontier",
]);
const delayed = new Set(["Wayfarer's Bauble", "Burnished Hart"]);
const ramps = new Map();
function register(names, ...output) {
  for (const name of names.split("|")) ramps.set(name, output);
}
register("Sol Ring|Hedron Archive|Worn Powerstone|Palladium Myr", C, C);
register("Thran Dynamo", C, C, C);
register("Gilded Lotus", any, any, any);
register("Timeless Lotus", 1, 2, 4, 8, 16);
register("Rivaz of the Claw", any, any);
register("Basal Thrull|Soldevi Adnate", 4, 4);
register("Orcish Lumberjack", 24, 24, 24);
register("Thornvault Forager", 16);
register(
  "Arcane Signet|Fellwar Stone|Birds of Paradise|Delighted Halfling|Chromatic Lantern|Esika, God of the Tree|Gilded Goose|Ornithopter of Paradise|Coalition Relic|Staff of Compleation|Selvala, Explorer Returned|Relic of Legends|Cursed Mirror|Sylvan Caryatid|Llanowar Loamspeaker|Manaweft Sliver|Gemhide Sliver|Incubation Druid|Atzocan Seer|Channeler Initiate|Leyline Prowler|Dragon's Hoard|Progenitor's Icon|Lotus Petal|Myr Convert|Skyclave Relic|Carnelian Orb of Dragonkind",
  any,
);

const terminal = new Set([
  "Mana Vault",
  "Basalt Monolith",
  "Dark Ritual",
  "Cabal Ritual",
  "Seething Song",
  "Pyretic Ritual",
  "Lotus Petal",
  "Basal Thrull",
  "Soldevi Adnate",
  "Orcish Lumberjack",
  "Gilded Goose",
  "Elvish Spirit Guide",
]);
register("Basalt Monolith|Mana Vault", C, C, C);
function parse(c) {
  const faces = c.card_faces ?? [c],
    face = faces[0],
    name = face.name;
  const land =
    c.layout === "modal_dfc"
      ? faces.find((f) => /\bLand\b/.test(f.type_line))
      : /\bLand\b/.test(face.type_line)
        ? face
        : null;
  const spell = !/\bLand\b/.test(face.type_line);
  const text = (land ?? face).oracle_text ?? "";
  const type = (land ?? face).type_line;
  const mana = bits((c.produced_mana ?? []).filter((k) => colors.includes(k)));
  const p = cost(face.mana_cost?.replaceAll("{X}", "{1}"));
  const d = {
    name,
    key: c.name,
    land: !!land,
    type,
    types: types(type),
    basic: /\bBasic\b/.test(type),
    mana,
    spell: spell ? p : null,
    printed: spell ? p : null,
    text,
    creature: type.includes("Creature"),
    identity: bits(c.color_identity),
    tapped:
      /enters (?:the battlefield )?tapped/.test(text) && !/pay [23] life|two or more opponents/.test(text),
    bounce: text.includes("return a land you control"),
    artifact: type.includes("Artifact"),
  };
  if (land) {
    d.name = land.name;
    if (d.name === "Vesuva") d.tapped = true;
    d.filter = text.startsWith("{1}, {T}: Add {") && pop[mana] === 2;
    if (c.layout === "modal_dfc" && faces.length === 2)
      d.mana = bits([...text.matchAll(/(?:Add |or )\{([WUBRGC])\}/g)].map((m) => m[1])) || mana;
    if (
      (/Sacrifice this land: Search your library for (?:a |an )(?:basic |Plains|Island|Forest|Mountain|Swamp)/.test(
        text,
      ) &&
        !text.includes("{2},")) ||
      name === "Riveteers Overlook"
    ) {
      d.fetch = {
        basic: text.includes("basic"),
        types: types(
          text
            .split(/search your library for /i)
            .at(-1)
            .split("card")[0],
        ),
        tapped: text.includes("battlefield tapped"),
      };
    }
    d.check = types(text.split("unless you control ")[1]?.split(".")[0] ?? "");
    d.reveal = types(text.split("may reveal ")[1]?.split("card")[0] ?? "");
    if (text.includes("choose a basic land type")) d.mana = any;
    if (text.includes("Activate only if you control a")) d.needs = types(text);
    if (text.includes("return a non-Lair")) d.bounce = true;
  } else if (p) {
    if (searchSpells.has(name) || delayed.has(name)) {
      d.search = {
        basic: !["Three Visits", "Nature's Lore", "Skyshroud Claim", "Farseek"].includes(name),
        types:
          name === "Farseek"
            ? 15
            : ["Three Visits", "Nature's Lore", "Skyshroud Claim"].includes(name)
              ? 16
              : 0,
        tapped: !["Three Visits", "Nature's Lore", "Skyshroud Claim"].includes(name),
        count: ["Skyshroud Claim", "Migration Path", "Map the Frontier", "Burnished Hart"].includes(name)
          ? 2
          : 1,
        extra: ["Cultivate", "Kodama's Reach"].includes(name),
      };
      if (delayed.has(name)) d.spell = cost(name === "Burnished Hart" ? "{6}" : "{3}");
    } else if (ramps.has(name)) d.output = ramps.get(name);
    else if (terminal.has(name)) d.output = [mana];
    else if (/Signet$/.test(name) && text.includes("{1}, {T}: Add")) d.signet = true;
    else if (/^Talisman of /.test(name)) d.output = [mana];
    else if (mana && /\{T\}: Add \{[WUBRGC]\}\./.test(text) && !text.includes("Spend this mana only"))
      d.output = [mana];
    if (name === "Jet Medallion") d.discount = 4;
    if (["Cursed Mirror", "Carnelian Orb of Dragonkind"].includes(name)) d.output = [8];
    if (["Ultima, Origin of Oblivion", "T'Challa, the Black Panther"].includes(name)) d.output = null;
    if (name === "Prismatic Lens") d.output = [C];
  }
  d.ramp = !!(d.output || d.search || d.signet || d.discount);
  return d;
}
function rng(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((n * seed) / 4294967296);
  };
}
function shuffle(a, random) {
  for (let i = a.length - 1; i > 0; --i) {
    const j = random(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const countLand = (hand) => hand.reduce((n, c) => n + Number(c.land), 0);
function mulligan(deck, seed) {
  for (let i = 0; i <= 3; i++) {
    const lib = shuffle(deck.slice(), rng(seed + Math.imul(i, 370013)));
    const hand = lib.splice(-7),
      n = countLand(hand);
    if (i < 3 && (n < 2 || n > 4)) continue;
    const bottom = [];
    for (let j = 0; j < i - 1; j++) {
      const loseLand = countLand(hand) > 3;
      let index = 0,
        high = -Infinity;
      for (let k = 0; k < hand.length; k++) {
        const c = hand[k];
        const score =
          (c.land === loseLand ? 100 : 0) + (c.land ? -pop[c.mana] : (c.spell?.mv ?? 5) - (c.ramp ? 2 : 0));
        if (score > high) {
          high = score;
          index = k;
        }
      }
      bottom.push(hand.splice(index, 1)[0]);
    }
    return { hand, lib: bottom.concat(lib), first: i === 0, seven: i < 2 };
  }
}
function enters(c, played, hand, turn) {
  if (!c.tapped) return false;
  const t = c.text;
  if (c.reveal) return !hand.some((x) => x !== c && x.land && x.types & c.reveal);
  if (t.includes("two or more basic")) return played.filter((x) => x.basic).length < 2;
  if (t.includes("two or more other lands")) return played.length < 2;
  if (t.includes("two or fewer other lands")) return played.length > 2;
  if (t.includes("first, second, or third turn")) return turn > 3;
  if (t.includes("unless you control a basic land")) return !played.some((x) => x.basic);
  if (t.includes("three or more other Islands")) return played.filter((x) => x.types & 2).length < 3;
  if (c.check) return !played.some((x) => x.types & c.check);
  return true;
}
function split(mask) {
  return [1, 2, 4, 8, 16, 32].filter((x) => x & mask);
}
function manaOf(c, lands, rocks, cmd) {
  if (c.name === "Ancient Tomb") return [C, C];
  if (c.name === "Eye of Ugin") return [];
  if (c.bounce && pop[c.mana] === 2) return split(c.mana);
  let mask = c.mana;
  if (c.name === "Spire of Industry" && !rocks.length && !lands.some((x) => x.artifact)) mask = C;
  if (
    c.name === "Phyrexian Tower" ||
    c.name === "Survivors' Encampment" ||
    c.name === "The Mycosynth Gardens"
  )
    mask = C;
  if (c.needs && !lands.some((x) => x.types & c.needs))
    mask = bit(c.text.match(/Add \{([WUBRGC])\}/)?.[1] ?? "C");
  if (c.name === "Command Tower" || c.name === "Path of Ancestry" || c.name === "Hidden Hideout")
    mask = cmd.identity;
  if (c.name === "The World Tree") mask = 16;
  if (c.name === "Cactus Preserve" || c.name === "Reflecting Pool")
    mask = lands.reduce((m, x) => m | (x === c ? 0 : x.mana), 0);
  if (
    c.name === "The Grey Havens" ||
    c.name === "Lazotep Quarry" ||
    c.name === "Gemstone Caverns" ||
    c.name === "Crystal Quarry" ||
    c.name === "Cascading Cataracts" ||
    c.text.includes("{1}, {T}: Add one mana of any color.")
  )
    mask = C;
  if (
    (c.name === "Voldaren Estate" && !cmd.type.includes("Vampire")) ||
    (c.name === "Haven of the Spirit Dragon" && !cmd.type.includes("Dragon"))
  )
    mask = C;
  if (c.name === "Great Hall of the Citadel" && lands.length < 2) mask = C;
  if (c.name === "Pillar of the Paruns" && pop[cmd.identity] < 2) mask = 0;
  if (c.name === "Vesuva" && lands.length > 1) mask = lands.find((x) => x !== c)?.mana ?? 0;
  if (c.name === "Urza's Tower" || c.name === "Urza's Mine" || c.name === "Urza's Power Plant") {
    const trio = ["Urza's Tower", "Urza's Mine", "Urza's Power Plant"].every((t) =>
      lands.some((x) => x.name === t),
    );
    if (trio) return c.name === "Urza's Tower" ? [C, C, C] : [C, C];
  }
  if (rocks.some((x) => x.name === "Chromatic Lantern")) mask |= any;
  if (lands.some((x) => x.name === "Urborg, Tomb of Yawgmoth")) mask |= 4;
  if (lands.length >= 6 && lands.some((x) => x.name === "The World Tree")) mask |= any;
  return mask ? [mask] : [];
}
function signet(pool, c) {
  if (!pool.length) return [];
  const units = pool.slice().sort((a, b) => pop[a] - pop[b]);
  return [...units.slice(1), ...split(c.mana)];
}
function simulate(deck, cmd, seed, probes = false) {
  const random = rng(seed ^ 0xffab7654);
  const { hand, lib, first, seven } = mulligan(deck, seed);
  const lands = [],
    rocks = [];
  const need = cmd.spell.pips.reduce((a, b) => a | b, 0);
  let spell = false,
    earlyBody = false,
    earlyDeathtouch = false,
    ready = Infinity,
    land3 = false,
    ramp3 = false,
    drops = 0,
    grave = 0;
  let turn = 0,
    discount = 0;
  const target = (filter, tapped) => {
    const known = lands.reduce((m, l) => m | l.mana, 0);
    let best = -1,
      value = -Infinity;
    for (let i = 0; i < lib.length; i++) {
      const x = lib[i];
      if (!x.land || x.fetch || (filter.basic && !x.basic) || (filter.types && !(filter.types & x.types)))
        continue;
      const score =
        10 * pop[x.mana & need & ~known] +
        pop[x.mana & need] -
        (tapped || !enters(x, lands, hand, turn) ? 0 : 5);
      if (score > value || (score === value && x.name < lib[best].name)) {
        best = i;
        value = score;
      }
    }
    if (best === -1) return null;
    const selected = lib.splice(best, 1)[0];
    shuffle(lib, random);
    return selected;
  };
  function canPay(pool) {
    const reduction =
      discount +
      (cmd.name === "Yuma, Proud Protector" ? grave : 0) +
      (cmd.name === "Zhulodok, Void Gorger" && lands.some((l) => l.name === "Eye of Ugin") ? 2 : 0);
    if (pay(pool, cmd.spell, reduction)) return true;
    let plus;
    for (const c of rocks) {
      if (c.name === "Orcish Lumberjack" && !lands.some((l) => l.types & 16)) continue;
      if (terminal.has(c.name) || (c.name === "Rivaz of the Claw" && cmd.type.includes("Dragon"))) {
        plus ??= pool.slice();
        plus.push(...c.output);
      }
    }
    for (const c of hand) {
      if (!terminal.has(c.name) || (c.creature && c.name !== "Elvish Spirit Guide")) continue;
      const remain = c.name === "Elvish Spirit Guide" ? (plus ?? pool) : pay(plus ?? pool, c.spell);
      if (!remain) continue;
      const output =
        c.name === "Dark Ritual" || c.name === "Cabal Ritual"
          ? [4, 4, 4]
          : c.name === "Seething Song"
            ? [8, 8, 8, 8, 8]
            : c.name === "Pyretic Ritual"
              ? [8, 8, 8]
              : c.output;
      if (output) plus = remain.concat(output);
    }
    return !!plus && !!pay(plus, cmd.spell, reduction);
  }
  for (turn = 1; turn <= Math.max(cmd.spell.mv, 6); turn++) {
    hand.push(lib.pop());
    let pool = lands.flatMap((c) => (c.filter ? [] : manaOf(c, lands, rocks, cmd)));
    const filters = lands.filter((c) => c.filter);
    for (const r of rocks)
      if (!terminal.has(r.name) && r.name !== "Rivaz of the Claw" && r.output)
        pool.push(...(r.name === "Arcane Signet" ? [cmd.identity] : r.output));
    const have = pool.reduce((m, l) => m | l, 0);
    let pick = -1,
      highest = -Infinity;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      if (!c.land || (c.bounce && !lands.length)) continue;
      const mask = c.fetch ? c.fetch.types || need : c.mana;
      const tapped = c.fetch
        ? c.fetch.tapped && !(c.name === "Fabled Passage" && lands.length >= 3)
        : enters(c, lands, hand, turn);
      const score =
        6 * pop[mask & need & ~have] +
        pop[mask & need] +
        (c.name === "Ancient Tomb" ? 6 : 0) +
        (tapped ? (turn === 1 && !hand.some((x) => x.ramp && x.spell?.mv === 1) ? 5 : -8) : 0);
      if (score > highest) {
        highest = score;
        pick = i;
      }
    }
    if (pick >= 0) {
      let c = hand.splice(pick, 1)[0];
      drops++;
      let tapped = enters(c, lands, hand, turn);
      if (c.fetch) {
        const forced = c.fetch.tapped && !(c.name === "Fabled Passage" && lands.length >= 3);
        const fetched = target(c.fetch, forced);
        if (fetched) {
          grave++;
          c = fetched;
          tapped = forced || enters(c, lands, hand, turn);
        }
      }
      if (c.bounce) hand.push(lands.shift());
      lands.push(c);
      if (!tapped) {
        if (c.filter) filters.push(c);
        else pool.push(...manaOf(c, lands, rocks, cmd));
      }
    }
    if (turn === 3) land3 = drops === 3;
    filters.push(...rocks.filter((r) => r.signet));
    while (true) {
      // Separate availability probes. Do not spend the same mana twice.
      if (probes && turn <= 2) {
        for (const c of hand) {
          if (c.land || !c.creature || !c.printed || c.printed.mv > 2 || !pay(pool, c.printed)) continue;
          earlyBody = true;
          if (/(?:^|, )deathtouch(?:\b|,)/im.test(c.text)) earlyDeathtouch = true;
        }
      }
      if (!spell && turn <= 2 && hand.some((c) => c.printed && c.printed.mv <= 2 && pay(pool, c.printed)))
        spell = true;
      if (ready === Infinity && canPay(pool)) ready = turn;
      if (ready !== Infinity) break;
      if (pool.length && filters.length) {
        pool = signet(pool, filters.pop());
        continue;
      }
      let choice = -1,
        rem,
        best = -1;
      for (let i = 0; i < hand.length; i++) {
        const c = hand[i];
        if (
          !c.ramp ||
          (c.name === "Arcane Signet" && !cmd.identity) ||
          (c.discount && !(c.discount & cmd.identity)) ||
          (terminal.has(c.name) && !c.creature) ||
          c.name === "Elvish Spirit Guide"
        )
          continue;
        const left = pay(pool, c.spell, cmd.name === "The Ur-Dragon" && c.type.includes("Dragon") ? 1 : 0);
        if (!left) continue;
        const priority =
          (c.output?.length ?? c.search?.count ?? 1) * 8 - c.spell.mv + (c.name === "Sol Ring" ? 20 : 0);
        if (priority > best) {
          best = priority;
          choice = i;
          rem = left;
        }
      }
      if (choice === -1) break;
      const card = hand.splice(choice, 1)[0];
      pool = rem;
      if (turn <= 3) ramp3 = true;
      if (card.search) {
        for (let j = 0; j < card.search.count; j++) {
          const land = target(card.search, card.search.tapped);
          if (!land) break;
          const tapped = card.search.tapped || enters(land, lands, hand, turn);
          lands.push(land);
          if (!tapped) pool.push(...manaOf(land, lands, rocks, cmd));
        }
        if (card.search.extra) {
          const second = target(card.search, true);
          if (second) hand.push(second);
        }
      } else {
        if (card.discount && cmd.identity & card.discount) discount++;
        rocks.push(card);
        if (card.signet) filters.push(card);
        else if (!card.tapped && !card.creature && card.output) pool.push(...card.output);
      }
    }
    if (ready !== Infinity && turn >= 3) break;
  }
  return {
    first,
    seven,
    spell,
    ...(probes ? { earlyBody, earlyDeathtouch } : {}),
    land3,
    ramp3,
    onCurve: ready <= cmd.spell.mv,
    turn4: ready <= 4,
    turn6: ready <= 6,
  };
}

module.exports = { parse, cost, pay, any, enters, mulligan, simulate };
