"use client";
import {useEffect,useRef,useState} from "react";
import {useCart} from "@/hooks/useCart";
import {loadShelfCart} from "@/lib/professor-deck-editor/shelf-cart";
import {cartNeedsPickup,cartSubtotal,addCartLine} from "@/lib/store-inventory/cart";
import {MAX_CHECKOUT_LINES} from "@/lib/store-inventory/validate-cart";
import {CartPanel} from "@/components/store-inventory/CartPanel";
import {ShopPrinting,printLabel} from "@/components/store-inventory/ShopPrinting";
import "./shelf-cart-review.css";

type Snapshot=Awaited<ReturnType<typeof loadShelfCart>>;
export function ShelfCartReview({slug,separate=false,limit,onSharing}:{slug:string;separate?:boolean;limit?:number;onSharing?:(separate:boolean)=>void}){
  const cart=useCart(slug);
  const [split,change]=useState(separate);
  const [version,refresh]=useState(0);
  const [data,set]=useState<Snapshot>();
  const [chosen,select]=useState<Set<string>>();
  const [status,note]=useState("");
  const [busy,wait]=useState(false);
  const [added,finish]=useState(false);
  const request=useRef<AbortController|null>(null);
  const lines=cart.lines;
  useEffect(()=>{
    if(added)return;
    const ctl=new AbortController();
    request.current=ctl;
    loadShelfCart(slug,lines,split,ctl.signal).then(result=>{
      if(!ctl.signal.aborted){set(result);note("");wait(false)}
    }).catch(e=>{if(!ctl.signal.aborted){set(undefined);note(e.message);wait(false)}});
    return ()=>{ctl.abort();request.current?.abort()};
  },[slug,lines,split,version,added]);

  const q=data?.quote;
  const available=q?[...q.items,...q.later]:[];
  const selected=chosen?available.filter(item=>chosen.has(item.inventoryItemId)):q?.items??[];
  const preview=selected.reduce((all,c)=>addCartLine(all,c),lines);
  const count=selected.reduce((sum,c)=>sum+c.quantity,0);
  const cents=selected.reduce((sum,c)=>sum+c.quantity*Math.round(100*c.unitPrice),0);
  const over=limit!=null&&Math.round(cartSubtotal(preview)*100)>Math.round(limit*100);
  const ids=new Set(selected.map(item=>item.inventoryItemId));
  const full=preview.length>=MAX_CHECKOUT_LINES;

  async function confirm(){
    if(!data||busy||!count||added||over||preview.length>MAX_CHECKOUT_LINES)return;
    const ctl=new AbortController();
    request.current=ctl;
    wait(true);note("");
    const before=cart.getLines();
    try{
      const fresh=await loadShelfCart(slug,before,split,ctl.signal);
      if(ctl.signal.aborted)return;
      if(before!==cart.getLines()||data.stamp!==fresh.stamp){
        set(fresh);note("Your lists, binder, cart or shop stock changed. Review the updated selection.");
        return;
      }
      const verified=[...fresh.quote.items,...fresh.quote.later].filter(c=>ids.has(c.inventoryItemId));
      const combined=verified.reduce((all,c)=>addCartLine(all,c),before);
      if(combined.length>MAX_CHECKOUT_LINES||limit!=null&&Math.round(cartSubtotal(combined)*100)>Math.round(limit*100)){
        note("Review the current cart and spending limit before adding more.");
        return;
      }
      if(!await cart.addMany(verified))throw Error("Review your updated cart and try again.");
      finish(true);
    }catch(e){
      if(!ctl.signal.aborted){set(undefined);note(e instanceof Error?e.message:"Couldn’t verify the order. Please retry.")}
    }finally{if(!ctl.signal.aborted)wait(false)}
  }
  if(added)return <><p role="status">Added {count} {count===1?"card":"cards"}. No purchase or hold has been made.</p><CartPanel slug={slug}/></>;
  function printings(rows:Snapshot["quote"]["items"]){
    return <ul>{rows.map(item=><li key={item.inventoryItemId}>
      <input type="checkbox" aria-label={"Include "+item.name+" "+printLabel(item)} checked={ids.has(item.inventoryItemId)}
        disabled={busy||(full&&!ids.has(item.inventoryItemId)&&!lines.some(l=>l.inventoryItemId===item.inventoryItemId))}
        onChange={e=>{
          const next=new Set(ids);
          if(e.target.checked)next.add(item.inventoryItemId);else next.delete(item.inventoryItemId);
          select(next);
        }}/>
      <ShopPrinting slug={slug} line={item} stock={data?.inventory[item.name]} />
      <div><b>{item.quantity} × {item.name}</b><small>{printLabel(item)}</small></div>
      <strong>${(item.unitPrice*item.quantity).toFixed(2)}</strong>
    </li>)}</ul>
  }
  return <section className="shelf-quote" aria-label="All decks cart preview">
    <strong>Missing across my decks</strong>
    <label><input type="checkbox" checked={split} disabled={busy} onChange={e=>{note("");select(undefined);set(undefined);change(e.target.checked);onSharing?.(e.target.checked)}}/>
      Count separate copies for each deck</label>
    <small>{split?"Each deck gets its own copies.":"Shared cards count once, using the most copies needed by any one deck."}</small>
    {status&&<p role="alert">{status}</p>}
    {!q&&!status&&<p role="status">Checking your decks, binder and shop stock…</p>}
    {!q&&status&&<button type="button" onClick={()=>{note("");refresh(v=>v+1)}}>Retry</button>}
    {q&&<>
      <p role="status">{!q.decks?"No saved decks at this shop.":!q.missing?"Your binder covers all "+q.decks+" decks.":
        q.decks+" decks checked · "+q.missing+" missing · "+q.covered+" already in cart · "+q.unavailable+" unavailable"}</p>
      {!!q.deferred&&<p>{q.count+q.deferred-count} copies outside this selection. Checkout allows {MAX_CHECKOUT_LINES} listings. Uncheck a listing to make room for another.</p>}
      {available.length>0&&<>
        <button type="button" className="shelf-toggle" disabled={busy} onClick={()=>select(count?new Set():undefined)}>
          {count?"Clear selection":q.deferred?"Select first batch":"Select all"}
        </button>
        {printings(available)}
        <p>{count} to add · ${(cents/100).toFixed(2)} before tax{limit!=null&&" · $"+limit.toFixed(2)+" cart limit"}</p>
        {preview&&lines.length>0&&<p>Full cart subtotal · ${cartSubtotal(preview).toFixed(2)}</p>}
        {preview&&cartNeedsPickup(preview)&&<p>This cart requires store pickup.</p>}
        {over?<p role="alert">These copies and your existing cart exceed your limit. Uncheck cards to lower the subtotal. Nothing was added.</p>:
          <button type="button" className="shelf-quote-go" disabled={busy||!count} onClick={confirm}>
            {busy?"Rechecking…":"Add "+count+" to cart · $"+(cents/100).toFixed(2)}</button>}
      </>}
      {!q.count&&q.missing>0&&!q.deferred&&<p>{q.covered===q.missing?"All missing copies are already in your cart.":"No additional missing copies are available here."}</p>}
    </>}
  </section>
}
