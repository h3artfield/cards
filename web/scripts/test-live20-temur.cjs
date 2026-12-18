// Offline Miirym workshop rehearsal. From web: node scripts/test-live20-temur.cjs 10000 --generated
// --generated includes only exported 21–40 cases. 18b is always opt-in.
// A clone can enter as Miirym, trigger her, and be subject to the legend rule.
// Track these entries separately from printed Dragons and printed Birds.
// Keep 2–4 land sevens, one free mulligan then London to five, multiplayer draw T1.
// Shared slots + independent fisher-yates per seed. Paired gains/losses compare to 00.
// Goal: resolve commander, then first relevant entry, cast or landfall by turn nine. Opponents
// do not interact. No win claim. Stops just after first payoff, including one
// immediately available Hoard draw. No enemy creatures to copy with Mockingbird.
// Optimistic Orchard and Fellwar, pay for shocks, three opponents. Tribal lands
// name the deck's tribe. Greedy payments, no attack triggers, mana tax, life,
// optional bounce, commander removal or unsupported text. Elf scaling counts
// current Elf bodies only. No Marwyn counter growth, Heritage Druid, GSZ,
// Springbloom Druid or Harbinger tutor. The Elf estimate measures first landfall,
// not the size of the resulting army or the chance of surviving a board wipe.
// Cantrips: Ponder, Preordain, Brainstorm and Top. No miracle, loot or Sylvan Library.
// answer: independent T3 main-phase removal or bounce window against Rest in Peace.
// counterHeld: untapped counter available after T3 play, excluding Pact. H tests
// pass with one when possible and target a counterable zero-MV opposing sorcery
// such as Crashing Footfalls. No next-turn Mana Drain bonus. Arcane Denial draw
// counted at next upkeep. No combat, opposing resources or spell resolution simulated.
// early: payable matching creature in hand by T2, not necessarily cast. proc is
// nontoken Dragon entry (including type conversion), Bird/Beast spell copy, or Thranduil landfall respectively.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const root = path.resolve(__dirname, "../.cache/live-20"),
  out = path.join(root, "paired");
fs.mkdirSync(out, { recursive: true });
const N = +(process.argv[2] || 10000);
// --draw14 compares draw engines through the entire seventh turn rather than
// stopping on the first copy. Every modeled draw is inserted in the hand.
const drawMode = process.argv.includes("--draw14");
const uprising = "Garruk's Uprising",
  ascendancy = "Temur Ascendancy";
const powerById = new Map();
if (drawMode) {
  const source = path.resolve(
    __dirname,
    "../.cache/scryfall-bulk/oracle_cards-2026-11-03T10-02-04-085+00-00.jsonl.gz",
  );
  for (const line of require("node:zlib").gunzipSync(fs.readFileSync(source)).toString().trim().split("\n")) {
    const c = JSON.parse(line);
    if (c.power != null) powerById.set(c.oracle_id, Number(c.power));
  }
}
assert(Number.isInteger(N) && N > 1);
const names = ["00", "13", "14", "15", "16", "17", "18", "19", "20"],
  read = (id) => JSON.parse(fs.readFileSync(path.join(root, "decks", id + ".json")));
const U = 1,
  R = 2,
  G = 4,
  C = 8,
  all = 7,
  UG = 5;
const mask = { U, R, G, C },
  bits = (arr) => arr.reduce((a, k) => a | (mask[k] || 0), 0);
const mana = {
  "Sarkhan, Fireblood": [all, all],
  "Gwenna, Eyes of Gaea": [all, all],
  "Somberwald Sage": [G, G, G],
  "Delighted Halfling": [all],
  "Sol Ring": [C, C],
  "Fellwar Stone": [all],
  "Arcane Signet": [all],
  "Dragon's Hoard": [all],
  "Elvish Mystic": [G],
  "Llanowar Elves": [G],
  "Fyndhorn Elves": [G],
  "Arbor Elf": [G],
  "Circle of Dreams Druid": [G],
  "Gilded Goose": [all],
  "Bloom Tender": [G],
  "Birds of Paradise": [all],
  "Talisman of Curiosity": [UG | C],
  "Talisman of Creativity": [U | R | C],
  "Talisman of Impulse": [G | R | C],
  "Cursed Mirror": [R],
  "Elvish Harbinger": [all],
  "Canopy Tactician": [G, G, G],
  "Elvish Archdruid": [G],
  "Priest of Titania": [G],
  "Marwyn, the Nurturer": [G],
  "Wirewood Channeler": [all],
};
const filter = [
    "Farseek",
    "Three Visits",
    "Nature's Lore",
    "Rampant Growth",
    "Sakura-Tribe Elder",
    "Cultivate",
    "Kodama's Reach",
    "Skyshroud Claim",
  ],
  top = "Sensei's Divining Top",
  servant = "Dragonlord's Servant",
  hoard = "Dragon's Hoard",
  barb = "Reckless Barbarian";
const cantrips = ["Ponder", "Brainstorm", "Preordain"];
const leyline = "Leyline of Transformation",
  nexus = "Maskwood Nexus",
  graft = "Xenograft",
  adaptation = "Arcane Adaptation";
const converters = new Set([leyline, nexus, graft, adaptation]);
const engine = new Set([
  ...(drawMode ? [uprising, ascendancy] : []),
  ...converters,
  ...cantrips,
  ...Object.keys(mana),
  ...filter,
  "Izzet Signet",
  "Simic Signet",
  "Gruul Signet",
  "Urza's Incubator",
  "Swashbuckler Extraordinaire",
  "Herald's Horn",
  "Dragonspeaker Shaman",
  "Orb of Dragonkind",
  "Exploration",
  "Azusa, Lost but Seeking",
  "Coiling Oracle",
  "Elvish Rejuvenator",
  "Elvish Visionary",
  "Tireless Provisioner",
  "Lotus Cobra",
  servant,
  barb,
  top,
  "Warden of Evos Isle",
]);
const counts = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
// Search by actual basic land types, not colors produced. No Plains or Swamp
// targets in the Temur or Simic samples, so each off-color fetch has one route.
const searches = {
  "Misty Rainforest": G | U,
  "Scalding Tarn": U | R,
  "Wooded Foothills": R | G,
  "Verdant Catacombs": G,
  "Windswept Heath": G,
  "Arid Mesa": R,
  "Bloodstained Mire": R,
  "Flooded Strand": U,
  "Polluted Delta": U,
};
const tagged = (name, tribe) =>
  ["Cavern of Souls", "Secluded Courtyard", "Unclaimed Territory"].includes(name)
    ? tribe
    : ["Haven of the Spirit Dragon", "Maelstrom of the Spirit Dragon"].includes(name)
      ? "Dragon"
      : "";
function prepare(row) {
  const name = row.name,
    pips = [];
  let gen = 0;
  for (const [, k] of (row.manaCost || "").matchAll(/\{([^}]+)\}/g)) {
    if (k === "X") gen++;
    else if (/^\d+$/.test(k)) gen += +k;
    else {
      let b = bits(k.split("/"));
      assert(b, k);
      pips.push(b);
    }
  }
  const type = row.typeLine.split("//")[0];
  return {
    ...row,
    power: powerById.get(row.oracleId),
    name,
    pips,
    gen,
    creature: type.includes("Creature"),
    legend: type.includes("Legendary"),
    dragon: /\bDragon\b/.test(type) && type.includes("Creature"),
    clone: ["Spark Double", "Sakashima of a Thousand Faces", "Clever Impersonator", "Mockingbird"].includes(
      name,
    ),
    entersDragon: name === "Roaming Throne" || name === "Amoeboid Changeling",
    elf: /\bElf\b/.test(type),
    bird: /\bBird\b/.test(type),
    beast: /\bBeast\b/.test(type),
    fly: /\bFlying\b/i.test(row.oracleText),
    mana: bits(row.produces ?? []),
    basic: /Basic Land/.test(type),
    forest: /Forest/.test(type),
    redblue: /Island|Mountain/.test(type),
    island: type.includes("Island"),
    mountain: type.includes("Mountain"),
    landTypes:
      (type.includes("Mountain") ? R : 0) |
      (type.includes("Forest") ? G : 0) |
      (type.includes("Island") ? U : 0),
    engine: engine.has(name),
  };
}
const parse = (id) => {
  const d = read(id).map(prepare),
    cmd = d.find((c) => c.isCommander);
  assert.equal(d.filter((c) => c.isCommander).length, 1);
  assert(
    ["Miirym, Sentinel Wyrm", "Tawnos, the Toymaker", "Thranduil, Sindarin Liege // Silvan Rally"].includes(
      cmd.name,
    ),
    "Define commander-specific trigger for " + cmd.name,
  );
  const main = d
    .filter((c) => !c.isCommander)
    .flatMap((c) => Array(c.quantity).fill(c))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  assert.equal(main.length, 99);
  return {
    cmd,
    main,
    tribe: cmd.elf ? "Elf" : main.some((c) => c.dragon) ? "Dragon" : "Bird",
    colors: cmd.dragon ? all : UG,
  };
};
// Optional experiments (including 18b) must be named explicitly.
const generated = process.argv.includes("--generated");
const missing = [];
if (generated)
  for (let i = 21; i <= 40; i++) {
    const id = String(i);
    if (fs.existsSync(path.join(root, "decks", id + ".json"))) names.push(id);
    else missing.push(id);
  }
if (generated) console.log("Missing exports", missing.join(",") || "none");
for (const id of process.argv.slice(3).filter((s) => !["--generated", "--draw14"].includes(s))) {
  assert(/^[a-zA-Z0-9_-]+$/.test(id), "case id");
  if (!names.includes(id)) names.push(id);
}
if (drawMode) names.splice(0, names.length, "00", "14", "14s");
const inputIds = names.slice();
const datasets = names.map(parse),
  base = datasets[0];

// Sensitivity probes are alternatives, never cumulative changes.
for (const [id, removed, added] of [
  ["A13", "Rapacious Dragon", servant],
  ["A14", "Rapacious Dragon", hoard],
  ["A15", "Vandalblast", "Beast Within"],
  ["B15", "Rapacious Dragon", "Beast Within"],
  ["C15", "Swiftfoot Boots", "Beast Within"],
  ["A17", "Rapacious Dragon", "Birds of Paradise"],
  ["D15", "Astral Dragon", "Beast Within"],
  ["B13", "Astral Dragon", servant],
]) {
  const x = datasets.flatMap((d) => d.main).find((c) => c.name === added);
  if (!x || !base.main.some((c) => c.name === removed) || base.main.some((c) => c === x)) continue;
  names.push(id);
  datasets.push({ ...base, main: base.main.map((c) => (c.name === removed ? x : c)) });
}
if (names.includes("18b")) {
  const b = datasets[names.indexOf("18b")];
  const held = base.main.filter((c) => ["Ponder", "Preordain"].includes(c.name));
  const skip = ["Crookclaw Elder", "Murder of Crows"];
  if (
    held.length === 2 &&
    skip.every((n) => b.main.some((c) => c.name === n)) &&
    !b.main.some((c) => held.some((a) => c.name === a.name))
  ) {
    names.push("C18");
    datasets.push({
      ...b,
      main: b.main.map((c) => (skip.includes(c.name) ? held[skip.indexOf(c.name)] : c)),
    });
  }
}
// Same opposing sorcery branch for every deck. Hold and spend one available counter on T3.
if (drawMode) {
  names.length = datasets.length = 3;
  assert.equal(datasets[0].main.filter((c) => c.dragon && c.power >= 4).length, 19);
  assert.equal(datasets[0].main.find((c) => c.name === "Rapacious Dragon")?.power, 3);
  assert.equal(datasets[2].main.find((c) => c.name === "Atsushi, the Blazing Sky")?.power, 4);
  assert.equal(datasets[2].main.find((c) => c.name === "Twinflame Tyrant")?.power, 3);
  for (const d of datasets) {
    assert.equal(d.cmd.power, 6);
    for (const c of d.main.filter((x) => x.creature)) assert(Number.isFinite(c.power), c.name);
  }
} else
  for (const idx of [0, 7, 8, names.indexOf("39"), names.indexOf("40")].filter((i) => i >= 0)) {
    names.push("H" + names[idx]);
    datasets.push({ ...datasets[idx], hold: true });
  }
function align(d) {
  const slots = base.main.slice(),
    pool = d.main.slice(),
    removed = [];
  slots.forEach((c, i) => {
    const k = pool.findIndex((p) => p.name === c.name);
    if (k >= 0) slots[i] = pool.splice(k, 1)[0];
    else removed.push(i);
  });
  for (const i of removed) {
    let k = pool.findIndex((c) => c.land === slots[i].land);
    slots[i] = pool.splice(Math.max(0, k), 1)[0];
  }
  return slots;
}
function shuffle(a, random) {
  for (let j = a.length - 1; j > 0; j--) {
    const i = random(j + 1);
    [a[j], a[i]] = [a[i], a[j]];
  }
  return a;
}
function start(d, random) {
  for (let m = 0; m <= 3; m++) {
    const lib = shuffle(d.slots.slice(), random),
      hand = lib.splice(-7),
      nl = () => hand.filter((c) => c.land).length;
    if (m < 3 && (nl() < 2 || nl() > 4)) continue;
    for (let j = 1; j < m; j++) {
      const bad = (c) => (c.land ? (nl() > 3 ? 100 - counts[c.mana] : -1) : c.mv - (c.engine ? 3 : 0));
      const worst = hand.reduce((a, b) => (bad(a) > bad(b) ? a : b));
      lib.unshift(hand.splice(hand.indexOf(worst), 1)[0]);
    }
    return { lib, hand };
  }
}
function game(d, seed, log) {
  let z = seed;
  const random = (n) => {
    z = (Math.imul(z, 1664525) + 1013904223) >>> 0;
    return Math.floor((z * n) / 4294967296);
  };
  const { lib, hand } = start(d, random),
    lands = [],
    board = [],
    { cmd, colors, tribe } = d;
  let conversion = 99,
    follow = null,
    convertedAt = null;
  let reacted = false,
    hoardCounter = false,
    counterHeld = false,
    hoardFirst = false;
  let t = 0,
    cast = 99,
    trigger = 99,
    charges = 0,
    hoardDraw = false,
    answer = false,
    early = false,
    third = false,
    topUse = false;
  const say = log ? (x) => log.push(t + " " + x) : null;
  function fetch(pred, forced = false) {
    const rank = (x) => value(x) - (x.name === "Ketria Triome" && !forced && t > 1 ? 12 : 0);
    const a = lib.filter(pred).sort((a, b) => rank(b) - rank(a))[0];
    if (!a) return null;
    lib.splice(lib.indexOf(a), 1);
    shuffle(lib, random);
    return a;
  }
  const has = (n) => board.some((b) => b.name === n);
  const draws = {
    onEnchantment: 0,
    onCommander: 0,
    onOriginal: 0,
    onToken: 0,
    viaHoard: 0,
    viaAscendancy: 0,
  };
  function gain(channel) {
    draws[channel]++;
    hand.push(lib.pop());
    if (say) say("draw " + channel);
  }
  function creatureEntry(c, token = false) {
    if (!drawMode || !c.creature) return;
    if (has(hoard) && c.dragon) {
      charges++;
      hoardCounter = true;
    }
    if (c.power < 4) return;
    if (has(uprising)) gain(c.isCommander ? "onCommander" : token ? "onToken" : "onOriginal");
    if (has(ascendancy)) gain("viaAscendancy");
  }
  let treasures = 0,
    food = 0;
  function value(c) {
    const present = lands.reduce((s, x) => s | x.mana, 0);
    return (
      6 * counts[c.mana & colors & ~present] +
      counts[c.mana & colors] +
      (c.name === "Prismatic Vista" || searches[c.name] ? 5 : 0) -
      (c.name === "Reflecting Pool" && !lands.length ? 24 : 0)
    );
  }
  function source(c) {
    let m = c.mana;
    if (c.name === "Flooded Grove") m = C; // Conservative: no filter activation.
    if (c.name === "Command Tower") m = colors;
    if (c.name === "Three Tree City") m = C; // No net mana at two or fewer bodies.
    if (c.name === "Riverpyre Verge" && !lands.some((x) => x.redblue)) m = R;
    if (c.name === "Reflecting Pool") m = lands.reduce((s, x) => (x === c ? s : s | x.mana), 0);
    if (lands.some((x) => x.name === "Yavimaya, Cradle of Growth")) m |= G;
    return { m, tag: tagged(c.name, tribe), legend: c.name === "Plaza of Heroes", name: c.name };
  }
  const native = (c) => (cmd.dragon ? c.dragon : cmd.elf ? c.elf : c.bird || c.beast);
  const isTarget = (c) => native(c) || (cmd.dragon && (c.entersDragon || (conversion <= t && c.creature)));
  // Apply only on the kept hand. Later draws require payment.
  const free = hand.findIndex((c) => c.name === leyline);
  if (free >= 0) {
    board.push(hand.splice(free, 1)[0]);
    conversion = 0;
    convertedAt = leyline;
    if (say) say("pregame Leyline for Dragon");
  }
  for (t = 1; t <= (drawMode ? 7 : 9); t++) {
    hand.push(lib.pop());
    let drops = 0;
    const tapped = new Set(),
      cobra = [];
    function enter(c, forced = false) {
      if (!c) return;
      c = { ...c }; // identical basics can differ in tapped state.
      if (cmd.elf && cast <= t) trigger = Math.min(trigger, t);
      if (has("Tireless Provisioner")) treasures++;
      if (has("Lotus Cobra")) cobra.push({ m: all });
      if ((["Fabled Passage", "Prismatic Vista"].includes(c.name) || searches[c.name]) && !forced) {
        const target = fetch((x) => (searches[c.name] ? !!(x.landTypes & searches[c.name]) : x.basic));
        enter(target, c.name === "Fabled Passage" && lands.length < 3);
        return;
      }
      if (c.name.startsWith("Barkchannel Pathway"))
        c = { ...c, mana: lands.some((x) => x.mana === G) ? U : G };
      if (
        forced ||
        ["Path of Ancestry", "Ketria Triome", "Frontier Bivouac"].includes(c.name) ||
        (c.name === "Rootbound Crag" && !lands.some((x) => x.forest || x.mountain)) ||
        (c.name === "Sulfur Falls" && !lands.some((x) => x.redblue)) ||
        c.name === "Mosswort Bridge" ||
        (["Lair of the Hydra", "Hall of Storm Giants"].includes(c.name) && lands.length >= 2) ||
        (["Dreamroot Cascade", "Rockfall Vale", "Stormcarved Coast"].includes(c.name) && lands.length < 2) ||
        (c.name === "Game Trail" && !hand.some((x) => x.forest || x.mountain)) ||
        (c.name === "Hinterland Harbor" && !lands.some((x) => x.forest || x.island)) ||
        (["Botanical Sanctum", "Copperline Gorge"].includes(c.name) && lands.length > 2)
      )
        tapped.add(c);
      lands.push(c);
      if (say) say(c.name + (tapped.has(c) ? " tapped" : ""));
    }
    function drop() {
      const c = hand.filter((x) => x.land).sort((a, b) => value(b) - value(a))[0];
      if (!c) return false;
      hand.splice(hand.indexOf(c), 1);
      drops++;
      enter(c);
      return true;
    }
    drop();
    if (t === 3) third = lands.length >= 3;
    let pool = lands
      .filter((x) => !tapped.has(x))
      .map(source)
      .filter((x) => x.m);
    pool.push(...cobra.splice(0), ...Array.from({ length: treasures }, () => ({ name: "Treasure", m: all })));
    const add = (c) => {
      let units = mana[c.name];
      if (c.name === "Gilded Goose" && !food) return;
      if (c.name === "Bloom Tender" && (cast <= t || board.some((x) => x.pips.includes(U)))) units = [U, G];
      if (c.name === "Arbor Elf") {
        const forest = lands.find((x) => x.forest);
        if (!forest) return;
        units = [forest.mana];
      }
      if (c.name === "Circle of Dreams Druid")
        units = Array(board.filter((x) => x.creature).length + (cast <= t ? 1 : 0)).fill(G);
      if (c.name === "Arcane Signet") units = [colors];
      if (["Priest of Titania", "Elvish Archdruid", "Wirewood Channeler"].includes(c.name))
        units = Array(board.filter((v) => v.elf).length + (cast <= t && cmd.elf ? 1 : 0)).fill(units[0]);
      if (units) {
        const group = { n: units.length };
        pool.push(...units.map((m) => ({ m, name: c.name, group })));
      }
    };
    for (const c of board) add(c);
    let orb = has("Orb of Dragonkind"),
      signet = has("Izzet Signet") || has("Simic Signet") || has("Gruul Signet"),
      topTapped = false;

    function payment(c) {
      const dragonSpell =
        c.dragon ||
        c.name === "Amoeboid Changeling" ||
        !!(c.creature && convertedAt && convertedAt !== graft);
      if (c.name === "Fierce Guardianship" && cast <= t) return { rest: pool };
      const discount =
        Number(dragonSpell && has(servant)) +
        2 * Number(dragonSpell && has("Dragonspeaker Shaman")) +
        2 * Number(dragonSpell && has("Urza's Incubator")) +
        Number(c.fly && c.creature && has("Warden of Evos Isle")) +
        Number((cmd.dragon ? dragonSpell : c.bird) && has("Herald's Horn"));
      const fee = Math.max(0, c.gen - discount),
        req = fee + c.pips.length;
      if (pool.length + Number(signet) + Number(orb && dragonSpell) + 2 * Number(has(barb)) < req) return;
      function direct(units) {
        if (units.length < req) return;
        const available = units
          .map((x, i) => ({
            i,
            m:
              x.name === "Delighted Halfling" && !c.legend
                ? C
                : x.legend
                  ? c.legend
                    ? all
                    : cast <= t
                      ? colors
                      : C
                  : x.tag &&
                      !(x.tag === "Dragon"
                        ? c.dragon || (c.creature && convertedAt && convertedAt !== graft)
                        : x.tag === "Bird"
                          ? c.bird || (c.creature && has(nexus))
                          : c.elf)
                    ? C
                    : x.m,
          }))
          .filter(
            ({ i }) =>
              !(units[i].name === "Sarkhan, Fireblood" && !dragonSpell) &&
              !(["Gwenna, Eyes of Gaea", "Somberwald Sage"].includes(units[i].name) && !c.creature),
          )
          .sort((a, b) => counts[a.m] - counts[b.m]);
        if (available.length < req) return;
        for (const pip of c.pips) {
          const k = available.findIndex((x) => x.m & pip);
          if (k < 0) return;
          available.splice(k, 1);
        }
        return available.slice(fee).map((x) => units[x.i]);
      }
      for (const sacrifice of has(barb) ? [false, true] : [false]) {
        const temp = sacrifice ? [...pool, { m: R }, { m: R }] : pool;
        let rest = direct(temp);
        if (rest) return { rest, sacrifice };
        if ((signet || (orb && dragonSpell)) && temp.length && temp.length + 1 >= req)
          for (let i = 0; i < temp.length; i++) {
            if (["Sarkhan, Fireblood", "Gwenna, Eyes of Gaea", "Somberwald Sage"].includes(temp[i].name))
              continue;
            rest = direct([
              ...temp.filter((_, j) => i !== j),
              { m: signet ? (has("Gruul Signet") ? G : U) : all },
              { m: signet ? (has("Simic Signet") ? G : R) : all },
            ]);
            if (rest) return { rest, sacrifice, filter: signet, orb: !signet };
          }
      }
    }
    function spend(p) {
      if (pool.some((x) => x.name === "Gilded Goose") && !p.rest.some((x) => x.name === "Gilded Goose"))
        food--;
      pool = p.rest;
      treasures = pool.filter((x) => x.name === "Treasure").length;
      if (p.filter) signet = false;
      if (p.orb) orb = false;
      if (p.sacrifice)
        board.splice(
          board.findIndex((c) => c.name === barb),
          1,
        );
    }
    // Separate counterfactual: an opposing enchantment (Rest in Peace) is already on the board.
    // Measure main-phase removal/bounce before committing mana to development.
    const answers = [
      "Cyclonic Rift",
      "Chaos Warp",
      "Beast Within",
      "Nature's Claim",
      "Krosan Grip",
      "Return to Nature",
    ];
    if (t === 3) answer = hand.some((c) => answers.includes(c.name) && payment(c));
    if (t <= 2 && hand.some((c) => !c.land && c.creature && isTarget(c) && payment(c))) early = true;
    const counters = [
      "Fierce Guardianship",
      "Counterspell",
      "Mana Drain",
      "Arcane Denial",
      "An Offer You Can't Refuse",
      "Swan Song",
      "Negate",
    ];
    if (t === 3 && d.hold) {
      const reaction = hand.find((x) => counters.includes(x.name) && payment(x));
      if (reaction) {
        if (say) say("Pass and counter with " + reaction.name);
        spend(payment(reaction));
        hand.splice(hand.indexOf(reaction), 1);
        reacted = true;
        counterHeld = true;
        if (reaction.name === "Arcane Denial") hand.push(lib.pop());
        continue;
      }
    }
    for (let k = 0; k < 15; k++) {
      let c, p;
      if (cast === 99 && (p = payment(cmd))) {
        spend(p);
        cast = t;
        if (say) say("commander");
        if (drawMode) creatureEntry(cmd);
        if (!drawMode && cmd.dragon && has(hoard)) {
          charges++;
          if (t <= 7) hoardCounter = true;
        }
        continue;
      }
      if ((drawMode || trigger === 99) && cast <= t && !cmd.elf) {
        c = hand
          .filter((x) => isTarget(x) || (cmd.dragon && x.clone))
          .map((x) =>
            x.name === "Mockingbird" && !isTarget(x)
              ? { ...x, gen: 5 + Number(has("Warden of Evos Isle")), mv: 6 }
              : x,
          )
          .sort((a, b) => Number(!isTarget(a)) - Number(!isTarget(b)) || a.mv - b.mv)
          .find((x) => (p = payment(x)));
        if (c) {
          if (trigger === 99) {
            trigger = t;
            follow = c;
          }
          spend(p);
          if (drawMode) {
            hand.splice(hand.indexOf(c), 1);
            if (say) say(c.name + " + token at power " + c.power);
            creatureEntry(c);
            creatureEntry(c, true);
            board.push(c);
            continue;
          }
          if (c.dragon && has(hoard) && t <= 7) {
            hoardCounter = true;
            if (pool.some((x) => x.name === hoard)) hoardDraw = true;
          }
          if (say) say("follow-up " + c.name);
          break;
        }
      }
      if (trigger < 99 && !drawMode) break;
      function addLand(action) {
        const before = lands.length,
          prior = treasures;
        action();
        for (const x of lands.slice(before)) if (!tapped.has(x) && source(x).m) pool.push(source(x));
        pool.push(
          ...cobra.splice(0),
          ...Array.from({ length: treasures - prior }, () => ({ name: "Treasure", m: all })),
        );
      }
      if (
        drops < 1 + Number(has("Exploration")) + 2 * Number(has("Azusa, Lost but Seeking")) &&
        hand.some((x) => x.land)
      ) {
        addLand(drop);
        continue;
      }
      const priority = (x) =>
        x.name === "Sol Ring" ? 100 : x.name === top ? 0 : x.name === barb ? 2 : 11 - x.mv;
      c = hand
        .filter((x) => x.engine && (!converters.has(x.name) || !convertedAt))
        .sort((a, b) => priority(b) - priority(a))
        .find((x) => (p = payment(x)));
      if (c) {
        if (say) say(c.name);
        spend(p);
        hand.splice(hand.indexOf(c), 1);
        if (cantrips.includes(c.name)) {
          const needLand = !hand.some((x) => x.land) && cast === 99;
          const rank = (x) =>
            x.land
              ? needLand
                ? 99
                : 0
              : cast <= t && isTarget(x)
                ? 80 - (x.mv ?? 0)
                : x.engine
                  ? 50 - (x.mv ?? 0)
                  : isTarget(x)
                    ? 20 - (x.mv ?? 0)
                    : 0;
          if (c.name === "Brainstorm") {
            hand.push(...lib.splice(-3));
            hand.sort((a, b) => rank(a) - rank(b));
            lib.push(...hand.splice(0, 2));
          } else if (c.name === "Ponder") {
            const look = lib.splice(-3);
            look.sort((a, b) => rank(a) - rank(b));
            lib.push(...look);
            if (rank(look[2]) === 0) shuffle(lib, random);
            hand.push(lib.pop());
          } else {
            const look = lib.splice(-2);
            look.sort((a, b) => rank(a) - rank(b));
            for (const x of look)
              if (rank(x)) lib.push(x);
              else lib.unshift(x);
            hand.push(lib.pop());
          }
        } else if (filter.includes(c.name)) {
          const extra = ["Cultivate", "Kodama's Reach"].includes(c.name);
          const forced = extra || ["Farseek", "Rampant Growth", "Sakura-Tribe Elder"].includes(c.name);
          for (let j = 0; j < (c.name === "Skyshroud Claim" ? 2 : 1); j++) {
            const x = fetch((l) => (c.name === "Farseek" ? l.redblue : forced ? l.basic : l.forest), forced);
            if (x) addLand(() => enter(x, forced));
          }
          if (extra) {
            const x = fetch((l) => l.basic);
            if (x) hand.push(x);
          }
        } else {
          board.push(c);
          if (drawMode) {
            creatureEntry(c);
            if (c.name === uprising && (cast <= t || board.some((x) => x.creature && x.power >= 4)))
              gain("onEnchantment");
          }
          if (c.name === "Orb of Dragonkind") orb = true;
          if (c.name === "Swashbuckler Extraordinaire") {
            treasures++;
            pool.push({ m: all, name: "Treasure" });
          }
          if (c.name === "Elvish Visionary") hand.push(lib.pop());
          if (c.name === "Coiling Oracle") {
            const x = lib.pop();
            if (x.land) addLand(() => enter(x));
            else hand.push(x);
          }
          if (c.name === "Elvish Rejuvenator") {
            const look = lib.splice(-5),
              x = look.find((l) => l.land);
            if (x) {
              look.splice(look.indexOf(x), 1);
              addLand(() => enter(x, true));
            }
            lib.unshift(...shuffle(look, random));
          }
          if (converters.has(c.name)) {
            conversion = t;
            convertedAt = c.name;
          }
          if (["Izzet Signet", "Simic Signet", "Gruul Signet"].includes(c.name)) signet = true;
          if (c.name === "Gilded Goose") food++;
          if (!c.creature) add(c);
        }
        continue;
      }
      const h = pool.findIndex((x) => x.name === hoard);
      if (h !== -1 && charges > 0) {
        pool.splice(h, 1);
        charges--;
        if (t <= 7) {
          hoardFirst = true;
          hoardDraw = true;
        }
        if (drawMode) gain("viaHoard");
        else hand.push(lib.pop());
        if (say && !drawMode) say("draw via Hoard");
        continue;
      }
      if (!topTapped && has(top) && t < 9 && pool.length) {
        if (pool.shift().name === "Gilded Goose") food--;
        const look = lib.splice(-3);
        const needLand = !hand.some((x) => x.land) && cast === 99;
        const rank = (x) =>
          x.land
            ? needLand
              ? 99
              : 0
            : cast <= t && isTarget(x)
              ? 80 - x.mv
              : x.engine
                ? 50 - x.mv
                : isTarget(x)
                  ? 20 - x.mv
                  : 0;
        look.sort((a, b) => rank(a) - rank(b));
        lib.push(...look);
        topTapped = true;
        if (t <= 7) topUse = true;
        if (say) say("Top sets " + look.at(-1).name);
        continue;
      }
      break;
    }
    if (t === 3) {
      // Single-use sacrifices and leftovers from partially spent multi-mana taps
      // cannot float from main phase into a later turn.
      pool = pool.filter(
        (x) =>
          x.name &&
          x.name !== "Sarkhan, Fireblood" &&
          (!x.group || pool.filter((y) => y.group === x.group).length === x.group.n),
      );
      counterHeld = hand.some((x) => counters.includes(x.name) && payment(x));
    }
    if (trigger !== 99 && !drawMode) break;
  }
  if (drawMode) {
    const added = draws.onEnchantment + draws.onCommander + draws.onOriginal + draws.onToken + draws.viaHoard;
    const total = added + draws.viaAscendancy;
    assert.equal(draws.onOriginal, draws.onToken);
    assert(draws.onEnchantment + draws.onCommander <= 1);
    return {
      ...draws,
      added,
      total,
      played: +(has(hoard) || has(uprising)),
      drew: +(added > 0),
      multiple: +(added >= 2),
      cmd5: +(cast <= 5),
      copy7: +(trigger <= 7),
    };
  }
  return {
    printedDragon7: cmd.dragon && trigger <= 7 && follow?.dragon === true,
    cloneOnly7: cmd.dragon && trigger <= 7 && follow?.clone === true && !isTarget(follow),
    birdEntry7: cmd.dragon && trigger <= 7 && follow?.bird === true && convertedAt !== null,
    pregame: conversion === 0,
    converter7: conversion <= 7,
    proc9: trigger <= 9,
    asEnters7: cmd.dragon && trigger <= 7 && follow?.entersDragon === true,
    converted7:
      cmd.dragon &&
      trigger <= 7 &&
      !!follow &&
      !native(follow) &&
      !follow.entersDragon &&
      convertedAt !== null,
    reacted,
    counterHeld,
    hoardFirst,
    hoardCounter,
    land3: third,
    early,
    answer,
    cmd4: cast <= 4,
    cmd5: cast <= 5,
    cmd6: cast <= 6,
    proc6: trigger <= 6,
    proc7: trigger <= 7,
    hoardDraw,
    topUse,
  };
}
const seed = (i) => (0xd531271a ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
let baseline;
const results = {};
const history = new Map();
if (drawMode) {
  for (const [i, d] of datasets.entries()) {
    d.slots = align(d);
    const games = Array.from({ length: N }, (_, j) => game(d, seed(j)));
    const summary = {};
    for (const key of Object.keys(games[0])) summary[key] = games.reduce((s, x) => s + x[key], 0) / N;
    const difference = {};
    for (const [ref, group] of history) {
      const paired = games.map((x, j) => x.total - group[j].total);
      const mean = paired.reduce((a, b) => a + b, 0) / N;
      difference[ref] = {
        mean,
        halfWidth: 1.96 * Math.sqrt(paired.reduce((s, v) => s + (v - mean) ** 2, 0) / (N * (N - 1))),
      };
    }
    history.set(names[i], games);
    const sample = games.findIndex((x) => x.onToken || x.viaHoard);
    const trace = [];
    if (sample >= 0) game(d, seed(sample), trace);
    results[names[i]] = {
      summary,
      difference,
      trace,
      exampleSeed: sample >= 0 ? seed(sample) : null,
      sourceHash: require("node:crypto")
        .createHash("sha256")
        .update(JSON.stringify(read(names[i])))
        .digest("hex"),
      eligible: d.main.filter((c) => c.dragon && c.power >= 4).map((c) => c.name),
    };
    console.log(names[i], summary, difference);
  }
  fs.writeFileSync(
    path.join(out, "draw14-" + N + ".json"),
    JSON.stringify(
      {
        N,
        scope:
          "Cards drawn through turn seven from Uprising or Hoard plus shared Temur Ascendancy. The commander-first pilot spends mana on the cheapest Dragon before a new draw engine. No combat, other triggered card effects, interaction, removal or win estimates. Uprising uses printed power, base token copies and no modifiers. Hoard taps only if not spent on mana. No Ureni, Lathliss or Astral Dragon secondary token effects.",
        results,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}
function comparison(games, reference, key) {
  let sum = 0,
    gain = 0,
    loss = 0;
  for (const [i, g] of games.entries()) {
    if (g[key]) sum++;
    if (g[key] && !reference[i][key]) gain++;
    if (!g[key] && reference[i][key]) loss++;
  }
  const delta = (gain - loss) / N,
    halfWidth = 1.96 * Math.sqrt(((gain + loss) / N - delta * delta) / (N - 1));
  return { pct: (100 * sum) / N, delta: 100 * delta, halfWidth: 100 * halfWidth, gain, loss };
}
for (const [idx, d] of datasets.entries()) {
  const id = names[idx];
  d.slots = align(d);
  const games = Array.from({ length: N }, (_, i) => game(d, seed(i)));
  if (!baseline) baseline = games;
  const stats = {},
    alt = {};
  const versus = /^[ABCDH]\d\d$/.test(id) ? id.slice(1) : null;
  if (inputIds.includes(id)) history.set(id, games);
  assert(games.every((g) => !g.proc6 || g.proc7));
  assert(games.every((g) => !g.proc7 || g.proc9));
  assert(games.every((g) => !g.hoardDraw || g.hoardCounter));
  if (d.cmd.dragon)
    assert(
      games.every(
        (g) =>
          Number(g.proc7) ===
          [g.printedDragon7, g.cloneOnly7, g.asEnters7, g.converted7].filter(Boolean).length,
      ),
    );
  assert.deepEqual(d.slots.map((c) => c.name).sort(), d.main.map((c) => c.name).sort());
  for (const key of Object.keys(games[0])) {
    stats[key] = comparison(games, baseline, key);
    if (versus && history.has(versus)) alt[key] = comparison(games, history.get(versus), key);
  }
  const examples = {};
  for (const k of ["answer", "cmd5", "proc7"])
    for (const up of [true, false]) {
      const i = games.findIndex((g, i) => g[k] === up && baseline[i][k] !== up);
      if (i < 0) continue;
      const before = [],
        after = [];
      game(base, seed(i), before);
      game(d, seed(i), after);
      examples[k + (up ? "Gain" : "Loss")] = { seed: seed(i), before, after };
    }
  results[id] = {
    stats,
    examples,
    ...(versus ? { versus, alt } : {}),
    commander: d.cmd.name,
    lands: d.main.filter((c) => c.land).length,
    printedDragons: d.main.filter((c) => c.dragon).length,
    unmodeledManaOrTutor: d.main
      .filter(
        (c) =>
          !c.land &&
          !c.engine &&
          /search your library|add (?:\{|[a-z]+ mana|an amount)|cost [^{.]*\{\d+\} less/i.test(c.oracleText),
      )
      .map((c) => c.name),
  };
  console.log(
    id,
    Object.entries(stats)
      .filter(([k]) => ["answer", "counterHeld", "proc6", "proc7", "proc9", "cmd5"].includes(k))
      .map(([k, m]) => k + "=" + m.pct.toFixed(2))
      .join(" "),
  );
}
fs.writeFileSync(
  path.join(out, (generated ? "generated-" : "temur-") + N + ".json"),
  JSON.stringify(
    {
      N,
      missing,
      scope:
        "First relevant entry, spell or landfall by turn. No attack or end-step conversion. No win estimate.",
      exclusions: [
        "No commander removal or board wipes",
        "No tutor chains to creatures",
        "No clone targets other than own Miirym",
        "No spells cheated into play or blink loops",
        "No optional combat or treasure payoffs",
        "No activation of Standardize after entry",
        "No Pact of Negation or deflection counted as held counters",
        "No mana filter on Flooded Grove",
        "No turn-three channel or pitch answers to resolved enchantments",
      ],
      sourceHashes: Object.fromEntries(
        inputIds.map((n) => [
          n,
          require("node:crypto")
            .createHash("sha256")
            .update(JSON.stringify(read(n)))
            .digest("hex"),
        ]),
      ),
      results,
    },
    null,
    2,
  ),
);
