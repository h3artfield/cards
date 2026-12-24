import {artGroups,parseBrief,setCodes,type Brief} from "../professor-deck-editor/fit-brief";
import {gameChangerOracleIdSet,loadCommanderGameChangerSnapshot} from "../commander-strategy/model-c/game-changer-snapshot-v1";
import {loadPlayRateIndex} from "../deck-swap/v1/play-rate-server";
import {isProfessorSolDirectedBracketPowerRankingEnabled} from "./professor-sol-directed-gui-flag-v1-1-1";
import {artistName,engineMatch,engineNames} from "../professor-deck-editor/fit-patterns";
import {tableProfile} from "../professor-deck-editor/fit-table";
import {feature,library,motifMatch,subject} from "../professor-deck-editor/visual-library";
import {familyFor,countedKinds,creatureType,families} from "../semantic-visualization/creature-language";
import {parseDeckSetRestrictions} from "./professor-sol-directed-deck-preferences-parse-v1-1-1";
import type {CanonicalCardFactsV11,ArchitectRawPlanV11,SolDirectedConstructedDeckV11} from "./professor-sol-directed-types-v1-1";
import type {SolDirectedBuildUserInputsV111} from "./professor-sol-directed-build-types-v1-1-1";

export type FitPick={basis:string;print?:string;estimate?:boolean;bonus:number};
export type BuildFitPolicy={brief:Brief;priority:string;roleBonus:number;guidance:string};
type Inputs=Pick<SolDirectedBuildUserInputsV111,"fitPriority"|"fitRequest"|"bracket"|"deckTheme"|"deckPreferences">;
type Card=Pick<CanonicalCardFactsV11,"oracleId"|"name">&{typeLine?:string;oracleText?:string};
const clean=(s:string)=>s.trim().toLowerCase().normalize("NFKC");
const table=(b:number)=>b===1||b===2||b===4||b===5?b:3;
const parse=(value:unknown)=>parseBrief(JSON.stringify(value??null));
export function buildPower(bracket:Brief["table"]|null){
  if(!bracket||!isProfessorSolDirectedBracketPowerRankingEnabled())return {bracketPowerRankingEnabled:false};
  return {bracketPowerRankingEnabled:true,gameChangerOracleIds:gameChangerOracleIdSet(loadCommanderGameChangerSnapshot()),
    playRateByOracleId:new Map(Object.entries(loadPlayRateIndex().cards).map(([id,stat])=>[id,stat.rate]))};
}

export function planFit(plan:ArchitectRawPlanV11,input:Inputs,oracleText=""){
  const b=table(input.bracket);
  const userTheme=input.deckTheme.trim();
  const kinds=userTheme?[]:countedKinds(oracleText);
  const family=familyFor(userTheme)??families.filter(f=>kinds.length>=2&&kinds.every(k=>f.types.includes(k))).sort((a,b)=>a.types.length-b.types.length)[0];
  const kind=creatureType(userTheme);
  const proposal=parse(plan.fitCheck);
  const engine=engineNames.find(name=>clean(name)===clean(userTheme));
  const requested=parse(input.fitRequest);
  const explicit=input.fitPriority==="theme"||!!userTheme||!!requested;
  let brief:Brief|null=requested??proposal;
  if(!requested&&engine)brief={title:engine,mode:"engine",terms:engine};
  if(!requested&&!proposal&&kind)brief={title:userTheme,mode:"type",terms:kind,art:clean(kind)};
  if(!requested&&family&&(!!userTheme||!proposal||["type","plan"].includes(proposal.mode)))
    brief={title:family.title,mode:"type",terms:family.title,art:family.art};
  if(input.fitPriority==="performance"||(!explicit&&b>=4)||brief?.mode==="performance"&&!explicit)
    brief={title:"Play to win",mode:"performance",terms:""};
  if(!brief||brief.mode==="performance"&&input.fitPriority==="theme"&&!requested){
    brief={title:userTheme.slice(0,120)||"Game plan",mode:"plan",terms:""};
  }
  brief={...brief,title:brief.title||brief.terms||brief.art||brief.sets||"Game plan",table:b};
  const profile=tableProfile(b);
  // These are ranking points within an already functional role, never an eligibility test.
  // Upper tables prefer a matching print of the same card. Even a requested theme must
  // preserve the actual win line and legal table requirements.
  const off=brief.mode==="performance";
  const priority=off?"play to win":input.fitPriority==="theme"?"theme first":explicit?"player theme":"suggested theme";
  const roleBonus=off?0:([0,12,8,4,1,0][b]+(input.fitPriority==="theme"?[0,4,4,3,1,0][b]:0))*(explicit?1:.5);
  const guidance=off?
    "Ignore art and aesthetic fit. Honor named cards, strategy, budget and restrictions. Optimize functional choices within this bracket.":
    profile.aim+" "+(b>=4?"Prefer alternate editions of the same cards. Preserve speed, protection and reliable wins.":
    "Prefer evidenced theme matches among cards serving the required role. Preserve mana, interaction and win conditions.")+
    " Explain specific choices and conflicts. Print codes are optional alternatives. Never assume a printing is selected, owned, in budget or in stock. Visual estimates require confirmation. Images do not establish rules or creature types.";
  const policy:BuildFitPolicy={brief,priority,roleBonus,guidance};
  plan.fitCheck=brief;
  plan.fitPolicy=policy;
  return policy;
}
export function buildFitMatcher(policy:BuildFitPolicy,preferences?:string){
  const brief=policy.brief;
  if(brief.mode==="performance")return;
  const groups=brief.art?artGroups(brief.art):[];
  const sets=setCodes(brief.sets);
  const restrictions=parseDeckSetRestrictions(preferences??"");
  const terms=brief.terms.split(",").flatMap(t=>brief.mode==="type"?familyFor(t)?.types??[creatureType(t)??t]:[t]).map(clean).filter(Boolean);
  const useArt=!!(groups.length||sets.length||["artist","style","palette"].includes(brief.mode));
  const index=useArt?library():null;
  const cache=new Map<string,FitPick|undefined>();
  return (c:Card):FitPick|undefined=>{
    if(cache.has(c.oracleId))return cache.get(c.oracleId);
    let pick:FitPick|undefined;
    const type=(c.typeLine??"").split("//")[0].split("—")[1]?.trim().split(/\s+/)??[];
    const kind=brief.mode==="type"&&type.find(t=>terms.includes(clean(t)));
    if(kind)pick={basis:"Printed subtype "+kind,bonus:policy.roleBonus};
    if(brief.mode==="engine"&&engineMatch(brief.terms,{oracleText:c.oracleText??""}))
      pick={basis:"Rules text · "+brief.terms,bonus:policy.roleBonus};
    if(brief.mode==="text"&&terms.some(t=>(" "+clean([c.name,c.typeLine,c.oracleText].join(" ")).replace(/[^\p{L}\p{N}]+/gu," ")+" ").includes(" "+t+" ")))
      pick={basis:"Matching words",bonus:policy.roleBonus};
    if(index){
      const faces=index.byName.get(clean(c.name).replaceAll("’","'"))??[];
      for(const r of faces){
        if(r[1]!==c.oracleId||r[5]!=="front"||r[8]!=="en")continue;
        if(restrictions&&!restrictions.restrictToSetCodes.has(r[3].toLowerCase())&&!restrictions.setNamePatterns.some(p=>p.test(r[9])))continue;
        const art=index.arts[r[6]];
        const motif=subject(art);
        const factual=brief.mode==="artist"&&artistName(brief.terms)===artistName(r[7])?"Artist "+r[7]:
          sets.includes(r[3])?"Edition "+r[3]:"";
        const reason=factual||(feature(art,brief)?brief.mode+" "+brief.terms:motifMatch(motif,groups)?"possible "+motif:"");
        if(!reason)continue;
        if(pick?.print&&(!factual||!pick.estimate))continue;
        pick={basis:(kind?"Printed subtype "+kind+" / ":"")+reason,print:r[3]+" #"+r[4],
          ...(!factual?{estimate:true}:{}),bonus:policy.roleBonus*(kind||factual?1:.5)};
      }
    }
    cache.set(c.oracleId,pick);
    return pick;
  };
}

// Recheck the actual list after each repair. The grading model must not mistake
// the constructor's unused menu for cards or editions that made the final cut.
export function deckFitEvidence(plan:ArchitectRawPlanV11,deck:SolDirectedConstructedDeckV11,
  cards:Card[],preferences?:string){
  const policy=plan.fitPolicy as BuildFitPolicy|undefined;
  if(!policy)return;
  const match=buildFitMatcher(policy,preferences);
  if(!match)return {policy};
  const ids=new Set([deck.commander.oracleId,...deck.nonlands.map(c=>c.oracleId)]);
  const lands=new Set(deck.lands.map(c=>c.name));
  const matches=cards.flatMap(c=>{
    if(!ids.has(c.oracleId)&&!lands.has(c.name))return [];
    const hit=match(c);
    return hit?[{name:c.name,...hit}]:[];
  });
  return {policy,distinctMatches:matches.length,examples:matches.slice(0,12)};
}
