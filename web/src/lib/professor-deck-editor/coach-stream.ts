// JSON remains the default for non-interactive callers. Only public phase
// labels and independently computed counts precede the final verified answer.
export const progressMime="application/x-ndjson";
const phases={
  account:"Reading your question and saved preferences…",
  deck:"Checking the saved deck and card catalog…",
  exchange:"Comparing changes against your deck and protected cards…",
  rules:"Checking the card text and timing…",
  plan:"Reviewing your question against the current list…",
  shopping:"Checking the saved shopping plan and limits…",
  calendar:"Checking the event request…",
  report:"Reviewing the curve, winning lines and recovery plan…",
  verify:"Verifying the answer against the card text…",
  price:"Checking ownership and current shop prices…",
  edit:"Checking the whole change for legality and tradeoffs…",
  repair:"Rechecking a revised suggestion…",
} as const;
export type CoachProgress=(stage:keyof typeof phases,count?:number)=>void;

function phaseLabel(stage:string,count:unknown):string{
  if(!Object.hasOwn(phases,stage))throw Error("Unknown Professor update.");
  const label=phases[stage as keyof typeof phases];
  return typeof count==="number"&&Number.isSafeInteger(count)&&count>0?
    (stage==="edit"?count+(count===1?" swap":" swaps"):count+" cards")+" · "+label:label;
}

export function coachStream(run:(progress:CoachProgress)=>Promise<unknown>,signal:AbortSignal){
  const encode=new TextEncoder();
  let closed=false;
  const stream=new ReadableStream<Uint8Array>({
    start(controller){
      const push=(value:unknown)=>{
        if(!closed&&!signal.aborted)controller.enqueue(encode.encode(JSON.stringify(value)+"\n"));
      };
      const close=()=>{
        if(!closed){closed=true;controller.close()}
        signal.removeEventListener("abort",close);
      };
      if(signal.aborted){close();return}
      signal.addEventListener("abort",close,{once:true});
      const report:CoachProgress=(stage,count)=>{
        if(closed||signal.aborted)throw Error("Professor request cancelled.");
        push({stage,count});
      };
      void Promise.resolve().then(()=>run(report)).then(answer=>push({answer})).catch(()=>{
        push({error:true});
      }).finally(close);
    },
    cancel(){closed=true}
  });
  return new Response(stream,{headers:{"Content-Type":progressMime+"; charset=utf-8",
    "Cache-Control":"private, no-store, no-transform","X-Accel-Buffering":"no"}});
}

export async function readCoachResponse(response:Response,progress:(text:string)=>void){
  if(!response.headers.get("content-type")?.includes(progressMime))return response.json();
  const reader=response.body?.getReader();
  const incomplete="The Professor’s response was interrupted. Please retry.";
  if(!reader)throw Error(incomplete);
  const decoder=new TextDecoder();
  let pending="";
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)throw Error(incomplete);
      pending+=decoder.decode(value,{stream:true});
      let index;
      while((index=pending.indexOf("\n"))!==-1){
        const message=JSON.parse(pending.slice(0,index));
        pending=pending.slice(index+1);
        if(message?.answer&&typeof message.answer.reply==="string")return message.answer;
        if(typeof message?.stage!=="string")throw Error(incomplete);
        progress(phaseLabel(message.stage,message.count));
      }
    }
  }finally{await reader.cancel().catch(()=>{})}
}
