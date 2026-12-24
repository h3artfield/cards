"use client";

import { useEffect, useMemo, useRef } from "react";
import { deckColorIdentityV1 } from "@/lib/professor-deck-editor/types-v1";
import { deckSmoke, smokeSeams } from "@/lib/professor-deck-editor/deck-smoke";
import type { Evidence } from "@/lib/professor-deck-editor/workshop";
import { livePieces } from "./visual-library";
import type { DeckEditorDeck } from "./types";
import "./commander-fog.css";

// One light per color. Black absorbs the adjacent lights, colorless in silver.
const lights: Record<string,string> = {
  W: "ffe8ab", U: "239fff", B: "000000", R: "ff5030", G: "19db85", C: "b6c9db",
};
const vertex = `
  attribute vec2 point;
  varying vec2 uv;
  void main(){uv = point*.5+.5; gl_Position = vec4(point,0.,1.);}
`;

const fragment = `
  precision highp float;
  varying vec2 uv;
  uniform sampler2D grain;
  uniform float time, aspect;
  uniform vec3 lamp[5];
  uniform vec2 seam[5];
  uniform int count;

  // The two channels are neighboring slices of a seamless volume.
  float noise(vec3 p) {
    vec3 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 n=texture2D(grain,(i.xy+vec2(37.,17.)*i.z+f.xy+.5)/256.).rg;
    return mix(n.x,n.y,f.z);
  }
  float cloud(vec3 p) {
    mat2 twist=mat2(.8,.6,-.6,.8);
    float value=0., weight=.54;
    for(int i=0;i<5;i++){
      value+=weight*noise(p);
      p.xy=twist*p.xy*2.06+vec2(13.,5.);
      p.z=p.z*1.6+3.;
      weight*=.49;
    }
    return value;
  }
  // Every horizontal slice visits each plume exactly once. The shared
  // current moves the whole group, while each seam has its own billows.
  // Full waves and paired noise samples have zero mean over the height.
  float ripple(float y, float scale, float t) {
    vec2 ring=vec2(cos(y),sin(y))*scale;
    return noise(vec3(ring,t))-noise(vec3(-ring,t));
  }
  float current(float y, float t) {
    return .39*sin(y-t*.17+.32)+.13*sin(2.*y+t*.13-1.2)
          +.052*sin(4.*y-t*.31)+.085*ripple(y,4.,t*.22)
          +.038*ripple(y,11.,t*.31)+.015*ripple(y,22.,t*.38);
  }
  float boundary(vec2 stop, float y, float flow, float t) {
    float edge=stop.x;
    float phase=13.*edge;
    float swell=.105*sin(2.*y+phase-t*.24)+.043*sin(3.*y-phase-t*.13)
                +.026*sin(7.*y+phase+t*.29)+.017*ripple(y+phase,6.,t*.25);
    // The displacement slope stays below .8*.71 + 2*.191 = .95.
    float travel=.8*min(.36,min(edge,1.-edge));
    return edge+travel*flow+min(stop.y,.31)*swell;
  }

  void main() {
    vec2 plane=(uv-.5)*vec2(max(1.,aspect),max(1.,1./aspect));
    vec3 p=vec3(plane*2.85,2.+time*.045);
    p.y-=time*.042;
    vec2 drift=vec2(cloud(p+11.),cloud(p*1.21-7.))-.5;
    // Backlit, rising folds and a nearer layer moving at a different velocity.
    vec3 fold=p+vec3(drift*2.35,0.);
    float mass=cloud(fold+vec3(2.,time*.019,4.));
    float veil=cloud(fold*1.64+vec3(0.,-time*.058,mass*3.));
    float wisp=1.-smoothstep(.01,.14,abs(veil-.51));
    float rim=1.-smoothstep(.0,.17,abs(mass-.54));
    // The shared bend is monotone. Limit local motion to a fraction
    // of the smaller neighbor, then feather only between touching colors.
    vec3 hue=vec3(0.), spill=vec3(0.);
    float soot=0.;
    float y=6.2831853*uv.y;
    float flow=current(y,time);
    float low=0., high=1., remaining=1.;
    if(count>1)high=boundary(seam[0],y,flow,time);
    for(int i=0;i<5;i++){
      if(i>=count)break;
      float next=1., beyond=0.;
      if(i+1<count){
        if(i<3 && i+2<count)next=boundary(seam[i+1],y,flow,time);
        float fade=min(.086,.46*min(high-low,next-high));
        beyond=smoothstep(high-fade,high+fade,uv.x);
      }
      float influence=remaining-beyond;
      hue+=lamp[i]*influence;
      float gap=max(0.,max(uv.x-high,low-uv.x));
      spill+=lamp[i]*max(0.,1.-gap*14.);
      low=high;
      high=next;
      remaining=beyond;
      if(lamp[i].r<.03 && lamp[i].g<.03)soot+=influence;
    }

    float glow=.88+.11*cos(uv.y*6.28+drift.x*2.);
    if(count==1)glow=.75+.2*cos(uv.x*6.28);
    float scatter=smoothstep(.28,.79,mass)*(.46+.51*veil)+.23*rim*wisp;
    vec3 color=vec3(.014,.032,.064)+hue*glow*(.15+scatter);
    color+=hue*.28*pow(rim*wisp,2.)*glow;
    if(soot>0.){
      float density=smoothstep(.26,.62,mass*.76+veil*.24);
      float through=(1.-density)*(.09+.18*wisp);
      if(count==1)color=vec3(.066,.074,.085)*(1.-density);
      else color+=soot*(through*spill-vec3(.012,.028,.055));
    }
    gl_FragColor=vec4(color,1.);
  }
`;

// No GPU or a lost context: draw a small, still version with the same
// connected, ordered colors and a gentle bend in the shared boundaries.
function stillFog(colors:string[], points:number[][]) {
  const tile=document.createElement("canvas");
  tile.width=240;
  tile.height=180;
  const ctx=tile.getContext("2d");
  if(!ctx)return "none";
  const frame=ctx.createImageData(tile.width,tile.height);
  const rgb=colors.map(hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)));
  const wave=(v:number)=>Math.sin(v*2*Math.PI);
  for(let y=0;y<tile.height;y++)for(let x=0;x<tile.width;x++){
    const u=(x+.5)/tile.width,v=(y+.5)/tile.height;
    const bend=.37*wave(v+.11)+.15*wave(2*v)+.04*wave(5*v);
    const glow=.55+.18*wave(3*u+v)+.09*wave(6*v-u);
    const offset=(y*tile.width+x)*4;
    let remaining=1;
    for(let i=0;i<points.length;i++){
      const [edge,span]=points[i];
      const stop=edge+edge*(1-edge)*bend+.14*span*wave(v*3+edge*2);
      const beyond=span?Math.max(0,Math.min(1,.5+(u-stop)/(.6*span))):0;
      const coverage=remaining-beyond;
      for(let c=0;c<3;c++)frame.data[offset+c]+=glow*coverage*rgb[i][c];
      remaining=beyond;
    }
    frame.data[offset+3]=255;
  }
  ctx.putImageData(frame,0,0);
  return "url("+tile.toDataURL()+")";
}

function vapor(canvas: HTMLCanvasElement, colors: string[], points: number[][]) {
  const gl=canvas.getContext("webgl",{alpha:false,antialias:false,depth:false,powerPreference:"low-power"});
  if(!gl)return;
  const program=gl.createProgram();
  if(!program)return;
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
    const shader=gl.createShader(type);
    if(!shader)continue;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);return;}
  gl.useProgram(program);
  const vertices=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const a=gl.getAttribLocation(program,"point");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
  const texture=gl.createTexture(), pixels=new Uint8Array(256*256*4);
  let seed=7721;
  for(let i=0;i<pixels.length;i+=4){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    pixels[i]=seed>>>24;
  }
  for(let y=0;y<256;y++)for(let x=0;x<256;x++)
    pixels[(y*256+x)*4+1]=pixels[(((y+17)&255)*256+((x+37)&255))*4];
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  const uniform=(name:string)=>gl.getUniformLocation(program,name);
  gl.uniform1i(uniform("count"),colors.length);
  gl.uniform3fv(uniform("lamp[0]"),colors.flatMap(hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255)));
  gl.uniform2fv(uniform("seam[0]"),points.flat());
  const time=uniform("time"), aspect=uniform("aspect");
  return {
    frame(t:number){
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.uniform1f(aspect,canvas.width/canvas.height);
      gl.uniform1f(time,t);
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
    dispose(){gl.deleteTexture(texture);gl.deleteBuffer(vertices);gl.deleteProgram(program);}
  };
}

export function CommanderFog({deck,evidence}:{deck:DeckEditorDeck; evidence:Evidence|null}){
  const mix=useMemo(()=>deckSmoke(
    livePieces(deck,evidence?[...evidence.cards,...evidence.pool]:[]),
    deckColorIdentityV1(deck)
  ),[deck,evidence]);
  const identity=mix.map(m=>m.color).join("");
  const weights=mix.map(m=>m.share).join(",");
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const canvas=ref.current!;
    const colors=[...identity].map(c=>lights[c]);
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");
    let renderer:ReturnType<typeof vapor>, id=0, last=0, elapsed=0;
    function animate(now:number){
      if(now-last>=40||!last){
        if(last)elapsed+=Math.min(100,now-last)/1000;
        renderer?.frame(elapsed);
        last=now;
        canvas.style.visibility="visible";
      }
      if(!reduced.matches)id=requestAnimationFrame(animate);
    }
    function refresh(){
      cancelAnimationFrame(id);
      last=0;
      if(!renderer||document.hidden)return;
      const width=canvas.clientWidth,height=canvas.clientHeight;
      const scale=Math.min(.68,Math.sqrt(420000/Math.max(1,width*height)));
      canvas.width=Math.max(1,Math.round(width*scale));
      canvas.height=Math.max(1,Math.round(height*scale));
      id=requestAnimationFrame(animate);
    }
    const boundaries=smokeSeams(weights.split(",").map((s,i)=>({color:identity[i],share:Number(s)})));
    function fallback(){
      canvas.style.visibility="hidden";
      canvas.parentElement!.style.backgroundImage=stillFog(colors,boundaries);
    }
    function start(){
      renderer=vapor(canvas,colors,boundaries);
      if(!renderer)return fallback();
      canvas.parentElement!.style.backgroundImage="none";
      refresh();
    }
    function lost(e:Event){e.preventDefault();cancelAnimationFrame(id);renderer=undefined;fallback();}
    start();
    const resize=new ResizeObserver(refresh);
    resize.observe(canvas);
    document.addEventListener("visibilitychange",refresh);
    reduced.addEventListener("change",refresh);
    canvas.addEventListener("webglcontextlost",lost);
    canvas.addEventListener("webglcontextrestored",start);
    return ()=>{
      cancelAnimationFrame(id);
      resize.disconnect();
      renderer?.dispose();
      document.removeEventListener("visibilitychange",refresh);
      reduced.removeEventListener("change",refresh);
      canvas.removeEventListener("webglcontextlost",lost);
      canvas.removeEventListener("webglcontextrestored",start);
    };
  },[identity,weights]);
  return <div aria-hidden="true" className="commander-fog" data-identity={identity} data-shares={weights}>
    <canvas ref={ref}/>
  </div>;
}
