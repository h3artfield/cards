export const priceSections = ["Lands","Nonlands","Total"] as const;
type Section = typeof priceSections[number];
export type BudgetDraft = Record<Section, {min:string;max:string}> & {missing:boolean;premium:boolean};
export const emptyBudget: BudgetDraft = {Lands:{min:"",max:""},Nonlands:{min:"",max:""},Total:{min:"",max:""},missing:false,premium:false};
export type Limits = Partial<Record<Section, {min?:number;max?:number}>>;
export type Spend = Record<Section,number>;
export type BudgetReport = {amounts:Spend;limits:Limits;missing:boolean;unknown:string[];excess:Section[];below:Section[];pricedAt:string};
export function budgetInstructions(b:BudgetDraft){
  const rows:string[]=[];
  for(const section of priceSections){
    const {min,max}=b[section];
    if([min,max].some(v=>v!==""&&(!/^\d{1,7}(?:\.\d{1,2})?$/.test(v)||!Number.isFinite(+v))))throw Error("Enter a valid dollar amount for "+section.toLowerCase()+".");
    if(max!=="" && Number(min)>Number(max))throw Error("The "+section.toLowerCase()+" target exceeds its ceiling.");
    if(min||max) rows.push(section+" budget in USD. Aim for "+(min||"0")+", maximum "+(max||"unlimited")+".");
  }
  if(b.Total.max!==""&&Number(b.Lands.min)+Number(b.Nonlands.min)>Number(b.Total.max))throw Error("The two starting targets exceed your total ceiling.");
  if(b.missing)rows.push("Count only missing copies from my binder.");
  if(b.premium)rows.push("Premium optimization requested within the stated limits.");
  return rows;
}
const toCents=(n:number)=>Math.round(n*100);
export function readBudget(rows:readonly string[]=[]){
  const limits:Limits={};
  for(const row of rows){
    if(typeof row!=="string") continue;
    const m=row.match(/^(Lands|Nonlands|Total) budget in USD\. Aim for (\d+(?:\.\d+)?), maximum (\d+(?:\.\d+)?|unlimited)\.$/);
    if(m) limits[m[1] as Section]={min:toCents(Number(m[2])),...(m[3]==="unlimited"?{}:{max:toCents(Number(m[3]))})};
    const legacy=row.match(/^Keep the whole deck under \$(\d+(?:\.\d+)?)\.$/);
    if(legacy)limits.Total={max:toCents(Number(legacy[1]))-1};
  }
  return {limits,missing:rows.includes("Count only missing copies from my binder."),premium:rows.includes("Premium optimization requested within the stated limits.")};
}
export function tallyBudget(settings:ReturnType<typeof readBudget>,items:{name:string;land:boolean;count:number;usd?:number;owned?:number}[],pricedAt:string):BudgetReport {
  const amounts={Lands:0,Nonlands:0,Total:0},unknown:string[]=[];
  for(const item of items){
    const copies=Math.max(0,item.count-(settings.missing?item.owned??0:0));
    if(!copies)continue;
    if(!(item.usd && Number.isFinite(item.usd) && item.usd>0)){unknown.push(item.name);continue;}
    amounts[item.land?"Lands":"Nonlands"]+=copies*toCents(item.usd);
  }
  amounts.Total=amounts.Lands+amounts.Nonlands;
  const {limits,missing}=settings;
  return {amounts,limits,missing,unknown,pricedAt,excess:priceSections.filter(k=>amounts[k]>(limits[k]?.max??Infinity)),below:priceSections.filter(k=>amounts[k]<(limits[k]?.min??0))};
}
