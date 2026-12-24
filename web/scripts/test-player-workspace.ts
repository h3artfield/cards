import {strict as assert} from "node:assert";
import {test} from "node:test";
import {emptyWorkspace, type PlayerFields} from "../src/lib/player-workspace";
import {validField, mergeField} from "../src/lib/player-workspace-store";
import {emptyRules} from "../src/lib/professor-deck-editor/coach-goals";
import {emptyBudget} from "../src/lib/deck-synthesis/professor-budget";

const commander={slug:"homer",name:"Homer, the Hermit"};
const card={inventoryItemId:"abc",name:"Hedron Crab",colorIdentity:["U"]};
const account: Partial<PlayerFields> = {
  theme:"light",display:"Fans",copies:"expanded",group:"Artist",sort:"mana",binder:"artist",
  order:["deck-1"],folders:{folders:[{id:"a",name:"Mill"}],membership:{"deck-1":"a"}},
  shelf:{sort:"owned",ascending:false},sale:["item-1"],
  cart:[{...card,unitPrice:3.1,quantity:2,maxQuantity:3,imageUrl:"https://cards.scryfall.io/test.png"}],
  pile:[{...card,qty:3}],
  start:{commander,mode:"manual",deckName:"Example",decklist:"1 Hedron Crab",question:"What fits?"},
  around:{commander,seeds:[{name:card.name,oracleId:"id",colorIdentity:["U"]}],target:3},
  setup:{commander,bracket:3,playstyleId:"",customTheme:"Sea",fitPriority:"theme",
    professorChoosesThemes:false,selectedThemeIds:["mill"],commanderStyleId:"",winPreferenceId:"",
    deckPreferencesText:"",budget:emptyBudget,preferSemanticIds:[],avoidSemanticIds:[],
    setupMode:"build",importText:"",builder:"professor"}
};
const deck: Partial<PlayerFields> = {
  pins:{ids:["abc"],until:2000000},plan:{...emptyRules(),comparison:{revision:4,refs:[{out:"Island",add:"Forest"}]}},
  style:{goal:"Balance",lane:"Sweepers",budget:"30",locked:["Hedron Crab"]},
  games:[{turn:8,players:4,won:true,lesson:"Solved",version:"v1",at:"now"}],
  watch:{version:"v1",at:"now",notices:["news"],floor:3,prices:{abc:1.2}}
};
test("account settings and deck records can't cross scopes",()=>{
  for(const sample of [account,deck]) for(const [key,value] of Object.entries(sample)){
    assert.equal(validField(sample===deck,key,value),true,key);
    assert.equal(validField(sample!==deck,key,value),false,key);
  }
});
test("invalid values, unsafe links and arbitrary fields cannot become saved settings",()=>{
  for(const [key,value] of Object.entries({
    customerId:"other",__invalid:true,group:"oops",sale:[{}],around:{commander,target:8,seeds:[]},
    cart:[{...account.cart![0],imageUrl:"javascript:alert()"}],setup:{...account.setup,budget:{}},
    start:{...account.start,decklist:"x".repeat(110000)}
  }))assert.equal(validField(false,key,value),false,key);
  assert.equal(validField(true,"games",[{...deck.games![0],turn:0}]),false);
});
test("saving unrelated fields is independent, stale replacements and stale revival fail",()=>{
  const a=mergeField(emptyWorkspace(),"binder","artist",0)!;
  const b=mergeField(a,"start",account.start,0)!;
  const c=mergeField(b,"start",null,1)!;
  assert.equal(c.values.binder,"artist");
  assert.equal(c.values.start,null);
  assert.equal(mergeField(c,"start",account.start,0),null);
  assert.equal(mergeField(c,"binder","newest",0),null);
  assert.equal(mergeField(c,"binder","type",1)?.values.binder,"type");
});
