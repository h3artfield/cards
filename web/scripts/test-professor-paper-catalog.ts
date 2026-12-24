import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CommanderPickerV1 } from "../src/components/professor/CommanderPickerV1";
import { catalogCardFromScryfall } from "../src/lib/deck-builder/scryfall-catalog";
import { buildCatalogOracleCard } from "../src/lib/deck-builder/catalog-oracle-card";
import type { DeckResolutionCatalog } from "./lib/load-deck-resolution-catalog";
import { deriveCommanderClassification } from "../src/lib/deck-builder/commander-classification";
import { isPlayableInCommanderFormat } from "../src/lib/deck-builder/commander-format-legality-snapshot-v1";
import { inventoryItemIsSoleCommanderCandidate } from "../src/lib/deck-builder/commander-pool-eligibility";
import { sortProfessorCommanderResultsV1 } from "../src/lib/deck-synthesis/professor-commander-picker-sort-v1";
import { paperCatalog, reconcileProfessorCommanders } from "../src/lib/deck-builder/paper-catalog";
import { getCommanderSearchCatalogRuntime } from "../src/lib/deck-synthesis/professor-commander-search-catalog-v1";
import { buildProfessorCommanderIndexForTest, searchProfessorCommanderIndexForTest } from "../src/lib/deck-synthesis/professor-commander-search-service-v1";
import { resolveCommanderBlueprintFromCatalogV417 } from "../src/lib/deck-synthesis/professor-commander-catalog-v4-17-v1";
import { searchDeckEditorCardsV1 } from "../src/lib/professor-deck-editor/card-search-v1";
import { atlasOverview } from "../src/lib/semantic-visualization/atlas-data";
import { readAtlas } from "../src/lib/semantic-visualization/atlas-compare";
import { loadSemanticMapClusters, loadSemanticMapManifest, loadSemanticMapNeighbors, loadSemanticMapPoints } from "../src/lib/semantic-visualization/artifact-loader";

async function main() {
  const {paper,commanders,supplemental,version} = paperCatalog();
  const catalog = reconcileProfessorCommanders({
    byOracleId:new Map(), byOracleTextHash:new Map(), byNormalizedName:new Map(),
    officialAliasByNormalizedName:new Map(),paperByOracleId:new Map(),
  } as DeckResolutionCatalog);
  const picker = await getCommanderSearchCatalogRuntime();
  const html = renderToStaticMarkup(createElement(CommanderPickerV1, {slug:"local",value:null,onChange:()=>{}}));
  assert.match(html, /t:spacecraft/);
  const index = buildProfessorCommanderIndexForTest(picker,[]);
  const query = (q:string) => searchProfessorCommanderIndexForTest(index,q);
  const standalone = new Set<string>();
  for (const card of commanders.values()) {
    const front = card.typeLine.split("//")[0]!;
    const paired = /\bBackground\b/.test(front) && !/\bCreature\b/.test(front);
    assert.equal(inventoryItemIsSoleCommanderCandidate({catalogOracleId:card.oracleId} as never),!paired,card.canonicalName);
    if (paired) {
      assert(!picker.byOracleId.has(card.oracleId),card.canonicalName);
      continue;
    }
    standalone.add(card.oracleId);
    assert(picker.byOracleId.has(card.oracleId),card.canonicalName);
    const blueprint = resolveCommanderBlueprintFromCatalogV417({catalog,commanderName:card.canonicalName});
    assert.equal(blueprint.oracleId,card.oracleId,card.canonicalName);
    if (/\b(Vehicle|Spacecraft)\b/.test(front)) {
      assert(blueprint.printedPower && blueprint.printedToughness,card.canonicalName);
      const result = query(card.canonicalName).results[0]!;
      assert.equal(result.oracleId,card.oracleId);
      assert.equal(result.printedStats,blueprint.printedPower+"/"+blueprint.printedToughness);
      const printing = catalogCardFromScryfall({id:card.printingIds[0],oracle_id:card.oracleId,name:card.canonicalName,
        type_line:card.typeLine,power:blueprint.printedPower,toughness:blueprint.printedToughness,legalities:card.legalities});
      assert(printing && buildCatalogOracleCard({catalog:printing})?.commanderClassification?.canBeSoleCommander);
    }
  }
  assert.equal(query("is:commander").total,standalone.size);
  // The workshop allows cards for the deck and a compatible second leader.
  const eligible = searchDeckEditorCardsV1({catalog,query:"is:commander game:paper legal:commander",commanderColorIdentity:[]});
  assert.equal(eligible.totalMatches,commanders.size);
  for (const type of ["Vehicle","Spacecraft"]) {
    const expected = [...commanders.values()].filter(c=>c.typeLine.split("//")[0]!.includes(type)).length;
    assert(expected>0);
    const q = "is:commander game:paper legal:commander t:"+type;
    assert.equal(query(q).total,expected);
    assert.equal(sortProfessorCommanderResultsV1(query(q).results, "alphabetical", q).length,expected);
    assert.equal(searchDeckEditorCardsV1({catalog,query:q,commanderColorIdentity:[]}).totalMatches,expected);
  }
  for (const name of ["Grist, the Hunger Tide", "Faceless One", "Amy Pond", "Magar of the Magic Strings", "Adun Oakenshield", "Homer, the Hermit"]) {
    assert.equal(query(name).results[0]?.name,name);
  }
  const ship = {name:"Test", typeLine:"Legendary Artifact — Spacecraft", colorIdentity:[], legalities:{commander:"legal"}};
  assert(!deriveCommanderClassification(ship).canBeSoleCommander);
  assert(deriveCommanderClassification({...ship,power:"0",toughness:"*"}).canBeSoleCommander);
  assert(!deriveCommanderClassification({...ship,typeLine:"Artifact — Vehicle",power:"2",toughness:"3"}).canBeSoleCommander);
  assert(!deriveCommanderClassification({...ship,typeLine:"Land // Legendary Creature — Elf"}).canBeSoleCommander);
  const points = loadSemanticMapPoints();
  const ids = new Set(points.map(p=>p.oracleId));
  assert.equal(catalog.byOracleId.size, commanders.size + supplemental.size);
  for (const [id,card] of supplemental) {
    assert(ids.has(id) && paper.has(id), card.canonicalName);
    assert(!picker.byOracleId.has(id), card.canonicalName);
    assert.equal(card.legalities.commander, "legal");
    assert(isPlayableInCommanderFormat(card), card.canonicalName);
    assert(!["token","double_faced_token","emblem","art_series","planar","scheme","vanguard","reversible_card"].includes(card.layout??""));
    assert(catalog.paperByOracleId.get(id)?.paperEligible, card.canonicalName);
  }
  assert.equal(ids.size,points.length);
  assert.deepEqual(new Set(points.filter(p=>p.commanderEligible).map(p=>p.oracleId)),standalone);
  assert.equal(loadSemanticMapManifest().populationCount,points.length);
  assert.equal(loadSemanticMapClusters().reduce((sum,c)=>sum+c.size,0),points.length);
  assert(points.every(p=>paper.has(p.oracleId)));
  const client = readAtlas(JSON.parse(JSON.stringify(atlasOverview())));
  assert.deepEqual(new Set(client.byId.keys()),ids);
  const neighbors = await loadSemanticMapNeighbors();
  for (const [id,near] of neighbors) {
    assert(ids.has(id));
    if (atlasOverview().metrics) assert.equal(near.length,20);
    assert(near.every(n=>ids.has(n.oracleId)));
  }
  console.log(version,standalone.size,"standalone commanders,",commanders.size-standalone.size,"pair-only,",supplemental.size,"other legal additions,",ids.size,"paper points,",neighbors.size,"neighbor lists");
}
void main().catch(error=>{console.error(error);process.exitCode=1});
