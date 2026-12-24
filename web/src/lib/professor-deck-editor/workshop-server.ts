import { normalizeCardName } from "../collection/owned-index";
import { associations } from "../semantic-visualization/associations-server";
import { blueprint } from "./blueprint";
import {editDistance,normalizeCardNameQuery} from "../inventory/fuzzy-card-name";
import {themesFor,fitLens} from "./deck-fit";
import { workshopPiece } from "./workshop-piece";
import {repairDeckIdentities,isDigitalOnly} from "./repair-identities-server";
import { catalogCandidates } from "./bridge-server";
import { popular, peerEvidence } from "./affinity-server";
import {
  lookupGoldenByName,
  type GoldenCatalogOracleCard,
} from "../../../scripts/lib/load-golden-catalog-index";
import {
  paperMetaForOracle,
  type DeckResolutionCatalog,
} from "../../../scripts/lib/load-deck-resolution-catalog";
import { isPlayableInCommanderFormat } from "../deck-builder/commander-format-legality-snapshot-v1";
import {
  getSemanticMapPoint,
  loadSemanticMapNeighbors,
  semanticMapArtifactsAvailable,
} from "../semantic-visualization/artifact-loader";
import { comboSummaryForDeck } from "../commander-bracket-rubric/v1/combos-server";
import { deckCommandersV1, deckColorIdentityV1, deckCardKeyV1, type EditableDeckV1 } from "./types-v1";
import { jobsOf, type Piece, type Evidence } from "./workshop";

// Stable starting points when the optional nearest-neighbor files are absent.
// Only catalog-resolved paper cards legal in the current identity can reach the editor.
const seeds = [
  "Shamanic Revelation",
  "Garruk's Uprising",
  "Garruk's Packleader",
  "Elemental Bond",
  "Return of the Wildspeaker",
  "Nature's Claim",
  "Snakeskin Veil",
  "Tyvar's Stand",
  "Blacksmith's Skill",
  "Loran's Escape",
  "Galadriel's Dismissal",
  "An Offer You Can't Refuse",
  "Mithril Coat",
  "Raise the Palisade",
  "Kindred Discovery",
  "Herald's Horn",
  "Vanquisher's Banner",
  "Patchwork Banner",
  "Roaming Throne",
  "Realmwalker",
  "Reflections of Littjara",
  "Three Tree City",
  "Beast Within",
  "Fanatical Offering",
  "Talisman of Curiosity",
  "Nature's Lore",
  "Fell the Profane // Fell Mire",
  "Overwhelming Stampede",
  "Command Tower",
  "Exotic Orchard",
  "Path of Ancestry",
  "Myriad Landscape",
  "Evolving Wilds",
  "Terramorphic Expanse",
  "Fabled Passage",
  "Reliquary Tower",
  "Ash Barrens",
  "Arcane Signet",
  "Sol Ring",
  "Mind Stone",
  "Fellwar Stone",
  "Wayfarer's Bauble",
  "Thought Vessel",
  "Worn Powerstone",
  "Hedron Archive",
  "Solemn Simulacrum",
  "Swiftfoot Boots",
  "Lightning Greaves",
  "Skullclamp",
  "Idol of Oblivion",
  "Mask of Memory",
  "Meteor Golem",
  "Introduction to Annihilation",
  "Burnished Hart",
  "Trading Post",
  "Warping Wail",
  "Soul-Guide Lantern",
  "Unstable Obelisk",
  "Codex Shredder",
  "Rampant Growth",
  "Nature's Lore",
  "Cultivate",
  "Kodama's Reach",
  "Farseek",
  "Three Visits",
  "Sakura-Tribe Elder",
  "Harrow",
  "Roiling Regrowth",
  "Exploration",
  "Llanowar Elves",
  "Beast Within",
  "Generous Gift",
  "Return of the Wildspeaker",
  "Guardian Project",
  "Beast Whisperer",
  "Eternal Witness",
  "Regrowth",
  "Heroic Intervention",
  "Tamiyo's Safekeeping",
  "Tireless Tracker",
  "Scute Swarm",
  "Avenger of Zendikar",
  "Evolution Sage",
  "Hardened Scales",
  "Doubling Season",
  "Counterspell",
  "Negate",
  "Arcane Denial",
  "Pongify",
  "Rapid Hybridization",
  "Reality Shift",
  "Opt",
  "Consider",
  "Ponder",
  "Preordain",
  "Fact or Fiction",
  "Mystic Remora",
  "Talrand, Sky Summoner",
  "Archmage Emeritus",
  "Archaeomancer",
  "Slip Out the Back",
  "Swan Song",
  "Ghostly Flicker",
  "Mulldrifter",
  "Tezzeret's Gambit",
  "Night's Whisper",
  "Sign in Blood",
  "Phyrexian Arena",
  "Village Rites",
  "Deadly Dispute",
  "Feed the Swarm",
  "Go for the Throat",
  "Infernal Grasp",
  "Reanimate",
  "Victimize",
  "Animate Dead",
  "Malakir Rebirth // Malakir Mire",
  "Viscera Seer",
  "Zulaport Cutthroat",
  "Blood Artist",
  "Bastion of Remembrance",
  "Reassembling Skeleton",
  "Pitiless Plunderer",
  "Gray Merchant of Asphodel",
  "Mire Triton",
  "Swords to Plowshares",
  "Path to Exile",
  "Stroke of Midnight",
  "Wrath of God",
  "Austere Command",
  "Welcoming Vampire",
  "Tocasia's Welcome",
  "Esper Sentinel",
  "Mentor of the Meek",
  "Flawless Maneuver",
  "Boros Charm",
  "Unbreakable Formation",
  "Sevinne's Reclamation",
  "Sun Titan",
  "Ephemerate",
  "Raise the Alarm",
  "Soul Warden",
  "Ajani's Pridemate",
  "Anointed Procession",
  "Smothering Tithe",
  "Knight of the White Orchid",
  "Chaos Warp",
  "Abrade",
  "Vandalblast",
  "Blasphemous Act",
  "Faithless Looting",
  "Reckless Impulse",
  "Wrenn's Resolve",
  "Big Score",
  "Unexpected Windfall",
  "Goblin Bombardment",
  "Krenko, Mob Boss",
  "Dragon Fodder",
  "Young Pyromancer",
  "Impact Tremors",
  "Reckless Fireweaver",
  "Deflecting Swat",
  "Bolt Bend",
  "Wild Ricochet",
  "Goblin Engineer",
  "Underworld Breach",
  "Bala Ged Recovery // Bala Ged Sanctuary",
];
const faceIndexes = new WeakMap<DeckResolutionCatalog, Map<string, GoldenCatalogOracleCard | null>>();
function uniqueFace(cat: DeckResolutionCatalog, name: string) {
  let index = faceIndexes.get(cat);
  if (!index) {
    index = new Map();
    for (const card of cat.byOracleId.values()) {
      const key = normalizeCardName(card.canonicalName);
      if (key) index.set(key, index.has(key) ? null : card);
    }
    faceIndexes.set(cat, index);
  }
  return index.get(normalizeCardName(name)) ?? null;
}
export async function workshopEvidence(
  deck: EditableDeckV1,
  catalog: DeckResolutionCatalog,
  query = "",
  generating = false,
  owned?: { cards: { name: string; oracleId: string | null }[]; goal: string },
): Promise<Evidence> {
  deck=repairDeckIdentities(deck).deck;
  const colors = new Set(deckColorIdentityV1(deck));
  const active = [
    ...deckCommandersV1(deck).map((c) => ({
      ...c,
      cardKey: deckCardKeyV1(c),
      copies: 1,
      isLand: false,
      lead: true,
    })),
    ...deck.cards.filter((c) => c.board === "mainboard").map((c) => ({ ...c, lead: false })),
  ];
  let mapped = semanticMapArtifactsAvailable();
  function piece(
    c: GoldenCatalogOracleCard | null | undefined,
    name: string,
    key: string,
    quantity = 1,
    isCommander = false,
    land = false,
  ): Piece {
    let roles: string[] = [];
    if (mapped && c)
      try {
        roles = getSemanticMapPoint(c.oracleId)?.derivedRoles ?? [];
      } catch {
        mapped = false;
      }
    return workshopPiece(c, name, key, quantity, isCommander, land, roles);
  }
  const lookup = (c: { name: string; oracleId: string | null }) => {
    if(c.oracleId&&catalog.byOracleId.has(c.oracleId))return catalog.byOracleId.get(c.oracleId);
    const found=lookupGoldenByName(catalog,c.name)??uniqueFace(catalog,c.name);
    if(!found||!["art_series","token","double_faced_token","emblem","front_card"].includes(found.layout??""))return found;
    const matches=[...catalog.byOracleId.values()].filter(row=>row.canonicalName===c.name&&
      isPlayableInCommanderFormat(row)&&paperMetaForOracle(catalog,row.oracleId).paperEligible);
    return matches.length===1?matches[0]:null;
  };
  const cards = active.filter(c=>!isDigitalOnly(lookup(c)?.oracleId)).map((c) => {
    const ref=lookup(c);
    return piece(ref,c.name,c.cardKey,c.copies,c.lead,c.isLand);
  });
  const peers = peerEvidence(cards);
  for (const c of cards) c.peer = peers.get(c.oracleId);
  const used = new Set([
    ...cards.map((c) => c.oracleId),
    ...deck.cards.filter((c) => c.board === "cut").map((c) => lookup(c)?.oracleId),
  ]);
  const pool = new Map<string, Piece>();
  function add(c: GoldenCatalogOracleCard | null | undefined, near?: string, benchKey?: string) {
    if (
      !c ||
      !/\b(?:artifact|battle|creature|enchantment|instant|land|planeswalker|sorcery)\b/i.test(
        c.typeLine?.split(/—|\/\//)[0] ?? "",
      ) ||
      used.has(c.oracleId) ||
      c.colorIdentity.some((color) => !colors.has(color)) ||
      !c.typeLine
    )
      return;
    const existing = pool.get(c.oracleId);
    if (existing) {
      if (near && !existing.near) existing.near = near;
      return;
    }
    if (
      isDigitalOnly(c.oracleId) || !isPlayableInCommanderFormat(c) ||
      !paperMetaForOracle(catalog, c.oracleId).paperEligible ||
      ["token", "emblem", "art_series"].includes(c.layout ?? "")
    )
      return;
    pool.set(c.oracleId, {
      ...piece(
        c,
        c.canonicalName,
        benchKey ?? deckCardKeyV1({ name: c.canonicalName, oracleId: c.oracleId }),
      ),
      peer: peers.get(c.oracleId),
      near,
      bench: !!benchKey,
    });
  }
  for (const row of deck.cards.filter((c) => c.board === "considering")) {
    const card = lookup(row);
    if (row.copies === 1) add(card, undefined, row.cardKey);
    else if (card) used.add(card.oracleId);
  }
  if(!query&&!owned){
    const unresolved=cards.filter(c=>c.unknown&&!c.isCommander&&c.quantity===1&&c.name.length>=6&&c.name.length<=120).slice(0,5);
    for(const missing of unresolved){
      const key=normalizeCardNameQuery(missing.name);
      const max=key.length>12?2:1;
      const choices:GoldenCatalogOracleCard[]=[];
      for(const c of catalog.byOracleId.values()){
        if(Math.abs(c.canonicalName.length-missing.name.length)>max+2||
          c.colorIdentity.some(color=>!colors.has(color))||used.has(c.oracleId))continue;
        const candidate=normalizeCardNameQuery(c.canonicalName);
        if(Math.abs(candidate.length-key.length)>max||candidate[0]!==key[0]||
          editDistance(candidate,key)>max||!isPlayableInCommanderFormat(c)||!paperMetaForOracle(catalog,c.oracleId).paperEligible)continue;
        choices.push(c);
        if(choices.length>1)break;
      }
      if(choices.length===1){
        const c=choices[0],cardKey=deckCardKeyV1({name:c.canonicalName,oracleId:c.oracleId});
        if(!deck.cards.some(row=>row.cardKey===cardKey))missing.correction={
          name:c.canonicalName,oracleId:c.oracleId,key:cardKey,land:/\bLand\b/.test(c.typeLine.split("//")[0])
        };
      }
    }
  }
  if (query) {
    const q = query.toLowerCase();
    for (const c of catalog.byOracleId.values()) {
      if (c.canonicalName.toLowerCase() === q || c.canonicalName.toLowerCase().split(" // ")[0] === q) {
        add(c);
        break;
      }
    }
  } else {
    const { bridges, feeders, payoffs, support } = catalogCandidates(catalog, cards, colors);
    function collect(hits: typeof bridges, limit: number, perLink: number) {
      const picked = new Map<string, number>();
      const start = pool.size;
      for (const { c, link } of hits) {
        const count = picked.get(link) ?? 0;
        if (count >= perLink) continue;
        const size = pool.size;
        add(c);
        if (pool.size > size) picked.set(link, count + 1);
        if (pool.size - start >= limit) break;
      }
    }
    collect(bridges, 20, 3);
    collect(feeders, generating ? 48 : 16, generating ? 16 : 5);
    collect(payoffs, generating ? 48 : 16, generating ? 16 : 5);
    collect(support, generating ? 40 : 15, generating ? 8 : 3);
    // Include same-plan candidates even if they are absent from popular lists
    // and the nearest-neighbour index. add() enforces paper, identity and legality.
    if(!owned){
      const brief=deck.fitBrief??deck.fitSuggestion??themesFor(cards).initial;
      const lens=fitLens(cards,brief);
      if(lens.active){
        const visualIds=(lens.strict||brief.art||brief.sets)?
          (await import("./visual-library")).printingCandidates(brief):undefined;
        const picks:{c:GoldenCatalogOracleCard;rank:number}[]=[];
        for(const c of catalog.byOracleId.values()){
          if(used.has(c.oracleId)||pool.has(c.oracleId)||!c.typeLine||c.colorIdentity.some(k=>!colors.has(k))||
            /\b(?:Land|Token|Emblem)\b/.test(c.typeLine.split("//")[0])||
            (brief.mode==="type"&&!/Creature/.test(c.typeLine)))continue;
          const probe:Piece={name:c.canonicalName,oracleId:c.oracleId,typeLine:c.typeLine,oracleText:c.oracleText??"",
            quantity:1,isCommander:false,land:false,mv:c.manaValue??null,key:c.oracleId,roles:[]};
          const direct=lens.grade(probe)===1;
          if(!direct&&!visualIds?.has(c.oracleId))continue;
          const rank=Number(direct)*16+Number(visualIds?.has(c.oracleId))*8+
            Math.min(60,peers.get(c.oracleId)?.score??0)+jobsOf(probe).length*8+
            Math.min(15,Math.log1p(popular(c.oracleId)||0)*2)-(probe.mv??6);
          picks.push({c,rank});
        }
        const start=pool.size;
        for(const {c} of picks.sort((a,b)=>b.rank-a.rank||a.c.canonicalName.localeCompare(b.c.canonicalName))){
          add(c);
          if(pool.size-start>=18)break;
        }
      }
    }
    const initial = pool.size;
    for (const [id] of [...peers].sort((a, b) => b[1].score - a[1].score)) {
      add(catalog.byOracleId.get(id));
      if (pool.size - initial >= 55) break;
    }
    if (generating) {
      const candidates = [...catalog.byOracleId.values()]
        .filter((c) => c.typeLine && c.colorIdentity.every((k) => colors.has(k)))
        .sort(
          (a, b) =>
            popular(b.oracleId) - popular(a.oracleId) ||
            (a.manaValue ?? 7) - (b.manaValue ?? 7) ||
            a.canonicalName.localeCompare(b.canonicalName),
        );
      // Retrieve from the long tail of the catalogue before looking at generic staples.
      const { goals } = blueprint(cards);
      for (const { test, goal } of goals) {
        let found = 0;
        for (const c of candidates) {
          if (
            !test({ typeLine: c.typeLine, oracleText: c.oracleText ?? "", mv: c.manaValue ?? null }) ||
            /\bLand\b/.test(c.typeLine.split("//")[0])
          )
            continue;
          add(c);
          if (pool.has(c.oracleId) && ++found >= goal + 20) break;
        }
      }
      let spells = 0,
        lands = 0;
      for (const card of candidates) {
        if (!popular(card.oracleId)) break;
        const land = /\bLand\b/.test(card.typeLine);
        if (land ? lands >= 105 : spells >= 240) continue;
        const before = pool.size;
        add(card);
        if (pool.size > before) {
          if (land) lands++;
          else spells++;
        }
        if (lands >= 105 && spells >= 240) break;
      }
    }
    seeds.forEach((n) => add(lookupGoldenByName(catalog, n) ?? undefined));
    if (mapped)
      try {
        const neighbors = await loadSemanticMapNeighbors();
        for (const c of cards.filter((c) => !c.land)) {
          let added = 0;
          for (const next of neighbors.get(c.oracleId) ?? []) {
            const before = pool.size;
            add(catalog.byOracleId.get(next.oracleId), c.name);
            if (pool.size > before && ++added >= (c.isCommander ? 8 : 2)) break;
          }
        }
      } catch {
        /* Bench and curated cards still work without the optional index. */
      }
  }
  if (owned) {
    const ids = new Set<string>();
    for (const row of owned.cards) {
      const card = lookup(row);
      if (!card || ids.has(card.oracleId)) continue;
      ids.add(card.oracleId);
      add(card);
    }
    for (const id of pool.keys()) if (!ids.has(id)) pool.delete(id);
  }
  let options = [...pool.values()].filter(
    (c) =>
      !query ||
      c.name.toLowerCase() === query.toLowerCase() ||
      c.name.toLowerCase().split(" // ")[0] === query.toLowerCase(),
  );
  if (owned) {
    const rank = (c: Piece) =>
      Number(!!c.peer?.direct) * 50 +
      Math.min(40, c.peer?.score ?? 0) +
      Number(!!c.near) * 8 +
      Number(c.bench) * 10 +
      Number((c.mv ?? 8) <= 3) * 5 +
      Number(jobsOf(c).some((j) => j === owned.goal)) * 80;
    options = options
      .map((c) => ({ c, r: rank(c) }))
      .sort((a, b) => b.r - a.r)
      .slice(0, 300)
      .map((v) => v.c);
  }
  let pairs: string[][] | null = null;
  try {
    const report = await comboSummaryForDeck({ cards: [...cards, ...options].filter((c) => c.oracleId) });
    pairs = (report.comboSets ?? [])
      .filter((s) => s.cardCount === 2 && !s.requiresUnsatisfiedTemplate)
      .map((s) => s.cards.map((c) => c.name));
  } catch {
    /* Distinguish unknown combo coverage from a clean report. */
  }
  return {
    cards,
    pool: options,
    pairs,
    archive: associations(cards.filter((c) => !c.land && !c.isCommander).map((c) => c.name)),
    revision: deck.revision,
  };
}
