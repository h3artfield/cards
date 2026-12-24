"use client";
import {useMemo,useSyncExternalStore} from "react";
import { useCustomer } from "@/context/CustomerContext";
import {emptyWorkspace, type PlayerFields, type Field, type PlayerSnapshot} from "@/lib/player-workspace";

type State = {values: Partial<PlayerFields>; ready:boolean; saving:boolean; error:string};
const initial:State={values:{},ready:false,saving:false,error:""};
const server = () => initial;
type Mutation = {key:Field; change:(old:unknown)=>unknown; migrate:boolean};
type Update<K extends Field> = PlayerFields[K] | ((old:PlayerFields[K]|undefined)=>PlayerFields[K]);
const sessions = new Map<string,ReturnType<typeof session>>();

function session(slug:string,owner:string,deckId:string) {
  const path="/api/store/"+encodeURIComponent(slug)+"/player-workspace"+(deckId?"?deckId="+encodeURIComponent(deckId):"");
  const headers={"Content-Type":"application/json","x-player-id":owner};
  const listeners=new Set<()=>void>();
  let state=initial, confirmed=emptyWorkspace(), reading=false, writing=false, waiting:Mutation[]=[];
  function publish(next:Partial<State>) {
    state={...state,...next};
    for(const notify of listeners)notify();
  }
  const optimistic=()=>waiting.reduce((values,m)=>({...values,[m.key]:m.change(values[m.key])}),confirmed.values);
  function fail(message:string){
    waiting=[];
    publish({values:confirmed.values,saving:false,error:message});
    window.dispatchEvent(new CustomEvent("player-save-error",{detail:message}));
  }
  async function read(){
    if(reading||writing||!owner)return;
    reading=true;
    try {
      const response=await fetch(path,{headers,cache:"no-store"});
      if(!response.ok)throw Error();
      const data:PlayerSnapshot=await response.json();
      if(!data.values||!data.versions)throw Error();
      confirmed=data;
      waiting=waiting.filter(m=>!m.migrate || !confirmed.versions[m.key]);
      publish({ready:true,values:optimistic(),saving:waiting.length>0,error:""});
    } catch {
      fail("Could not load your saved settings. Reconnect and refresh before editing.");
    } finally {
      reading=false;
      if(waiting.length)void flush();
    }
  }
  async function flush(){
    if(writing||reading||!state.ready)return;
    writing=true;
    try{
      while(waiting.length){
        const job=waiting[0],key=job.key;
        // Bulk add / reserve can change dozens of lines in one event. Fold
        // adjacent updates into a single write, preserving the order of clicks.
        let batch=1;
        let value=job.change(confirmed.values[key]);
        while(!job.migrate && waiting[batch]?.key===key && !waiting[batch].migrate) {
          value=waiting[batch++].change(value);
        }
        const version=confirmed.versions[key]??0;
        const body=JSON.stringify({key,value,version});
        const response=await fetch(path,{method:"PATCH",headers,body,keepalive:body.length<16000});
        if(response.status===409){
          const latest:PlayerSnapshot=await response.json();
          if(!latest.values||!latest.versions)throw Error();
          // Advance only the conflicted field. Other queued edits must still
          // compare against the versions the player actually saw.
          confirmed={values:{...confirmed.values,[key]:latest.values[key]},versions:{...confirmed.versions,[key]:latest.versions[key]}};
          waiting=waiting.filter(m=>m.key!==key);
          publish({values:optimistic()});
          if(!job.migrate){
            const message="A newer change was saved on another device. Review the refreshed selection and try again.";
            publish({error:message});
            window.dispatchEvent(new CustomEvent("player-save-error",{detail:message}));
          }
          continue;
        }
        if(!response.ok || (await response.json()).version!==version+1){
          if(job.migrate && (response.status===400 || response.status===413)){
            waiting.shift();
            publish({values:optimistic()});
            window.dispatchEvent(new CustomEvent("player-save-error",{detail:"An older setting couldn’t be imported. Your other changes can still be saved."}));
            continue;
          }
          throw Error();
        }
        confirmed={versions:{...confirmed.versions,[key]:version+1},values:{...confirmed.values,[key]:value}};
        waiting.splice(0,batch);
      }
      publish({saving:false});
    }catch{
      fail("Your last change couldn’t be saved. Check your connection and try again.");
    }finally{writing=false}
  }
  function put<K extends Field>(key:K,value:Update<K>,migrate=false){
    if(migrate && (state.values[key]!==undefined || confirmed.versions[key]))return false;
    const change=(old:unknown)=>typeof value==="function"?value(old as PlayerFields[K]|undefined):value;
    const next=change(state.values[key]);
    if(!owner){
      publish({values:{...state.values,[key]:next}});
      return false;
    }
    waiting.push({key,change,migrate});
    publish({values:{...state.values,[key]:next},saving:true,error:""});
    if(!state.ready)void read();else if(!writing)queueMicrotask(flush);
    return true;
  }
  function settled():Promise<boolean>{
    if(!state.saving)return Promise.resolve(!state.error);
    return new Promise(resolve=>{
      const finish=()=>{
        if(state.saving)return;
        listeners.delete(finish);
        if(!listeners.size)window.removeEventListener("focus",read);
        resolve(!state.error);
      };
      listeners.add(finish);
    });
  }
  return {
    get:()=>state,put,settled,
    subscribe(notify:()=>void){
      listeners.add(notify);
      if(listeners.size===1){
        if(owner){void read();window.addEventListener("focus",read)}
        else publish({ready:true});
      }
      return ()=>{
        listeners.delete(notify);
        if(!listeners.size)window.removeEventListener("focus",read);
      };
    }
  };
}

export function usePlayerWorkspace(slug:string,deckId="",deckOwner?:string) {
  const {customer,loading}=useCustomer();
  const owner=slug && (deckOwner===undefined || deckOwner===customer?.id) ? customer?.id??"" : "";
  const channel=useMemo(()=>{
    const id=JSON.stringify([slug,owner,deckId]);
    if(typeof window==="undefined" || !owner)return session(slug,"",deckId);
    // Drop inactive account snapshots when a different player signs in.
    for(const [other,previous] of sessions){
      if(JSON.parse(other)[1]!==owner && !previous.get().saving)sessions.delete(other);
    }
    if(!sessions.has(id))sessions.set(id,session(slug,owner,deckId));
    return sessions.get(id)!;
  },[slug,owner,deckId]);
  const state=useSyncExternalStore(channel.subscribe,channel.get,server);
  return {...state,owner,loading,ready:state.ready && (!!owner || !loading || deckOwner===""),put:channel.put,current:channel.get,settled:channel.settled};
}
export type Workspace=ReturnType<typeof usePlayerWorkspace>;
