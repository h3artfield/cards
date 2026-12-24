"use client";
import {priceSections, type BudgetDraft,type BudgetReport} from "@/lib/deck-synthesis/professor-budget";
import "./professor-budget.css";

const dollars=(cents:number)=> (cents/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
export function ProfessorBudget({value,onChange}:{value:BudgetDraft;onChange:(b:BudgetDraft)=>void}){
  return <fieldset className="brew-spend">
    <legend>Build budget <small>USD</small></legend>
    <div className="budget-tabs">
      <button type="button" aria-pressed={!value.missing} onClick={()=>onChange({...value,missing:false})}>Whole deck</button>
      <button type="button" aria-pressed={value.missing} onClick={()=>onChange({...value,missing:true})}>Missing copies</button>
    </div>
    <p>{value.missing?"Count only copies you still need after checking your binder.":"Include your commander, every basic and cards you already own."}</p>
    {priceSections.map(k=>{
      const row=value[k];
      function set(field:"min"|"max",amount:string){onChange({...value,[k]:{...row,[field]:amount}})}
      return <div className="budget-part" key={k}>
        <strong>{k}</strong>
        {(["min","max"] as const).map(field=>{
          const title=field==="min"?"Target":"Limit";
          return <label key={field}>{title}
            <input inputMode="decimal" aria-label={k+" "+title} type="number" min="0" step=".01" placeholder={field==="min"?"Optional":"No limit"} value={row[field]} onChange={e=>set(field,e.target.value)}/>
            <input type="range" aria-label={k+" "+title+" slider"} min="0" step="1" max={Math.max(k==="Total"?1000:500,Math.ceil(Number(row[field])||0))} value={row[field]||0} onChange={e=>set(field,e.target.value)}/>
          </label>
        })}
      </div>
    })}
    <p>Targets guide the build. Limits cap estimated prices. Blank fields leave spending open. Prices vary by printing and condition.</p>
    <label className="budget-option"><input type="checkbox" checked={value.premium} onChange={e=>onChange({...value,premium:e.target.checked})}/> Favor premium upgrades within my limits</label>
  </fieldset>
}
export function BudgetReceipt({data}:{data:BudgetReport}){
  return <section className="brew-spend"><strong>{data.missing?"Missing copies":"Full list"} · estimated USD</strong>
    {priceSections.map(k=><div className="budget-receipt" key={k}><span>{k}</span><b>{dollars(data.amounts[k])}{data.limits[k]?.max!=null&&" / "+dollars(data.limits[k]!.max!)}</b></div>)}
    {data.unknown.length>0&&<p>Partial total. No quote for {data.unknown.join(", ")}.</p>}
    {data.below.length>0&&<p>Below your preferred target for {data.below.join(", ")}.</p>}
    <p>Build estimate · {data.pricedAt.slice(0,10)} · Check current shop prices and printings before buying.</p></section>;
}
