import { useCallback, useEffect, useRef, useState } from "react";

// Only the sound switch creates audio. Closing this report releases the device.
export function useQueueSound(){
  const context=useRef<AudioContext|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>()=>{void context.current?.close();context.current=null},[]);

  const play=useCallback((cue:"pick"|"save"|"back")=>{
    const ctx=context.current;
    if(!ctx||ctx.state!=="running")return;
    function note(audio:AudioContext,hz:number,offset:number,length:number,volume:number){
      const osc=audio.createOscillator(),env=audio.createGain(),start=audio.currentTime+offset;
      osc.frequency.value=hz;
      env.gain.setValueAtTime(0,start);
      env.gain.linearRampToValueAtTime(volume,start+.006);
      env.gain.exponentialRampToValueAtTime(.0001,start+length);
      osc.connect(env).connect(audio.destination);
      osc.start(start);
      osc.stop(start+length+.01);
    }
    if(cue==="save"){
      // Resolve on the frame where the incoming card lands.
      const t=window.matchMedia("(prefers-reduced-motion: reduce)").matches?0:.44;
      note(ctx,523.25,t,.32,.039);
      note(ctx,783.99,t+.065,.47,.026);
    }else{
      note(ctx,cue==="pick"?392:293.66,0,.095,.035);
      note(ctx,196,.006,.075,.025);
    }
  },[]);

  async function toggle(){
    if(context.current){
      void context.current.close();
      context.current=null;
      setEnabled(false);
      return;
    }
    try{
      const audio=new AudioContext();
      context.current=audio;
      await audio.resume();
      if(context.current!==audio)return;
      setEnabled(true);
      play("pick");
    }catch{
      void context.current?.close();
      context.current=null;
      setUnavailable(true);
    }
  }
  return {enabled,unavailable,toggle,play};
}
