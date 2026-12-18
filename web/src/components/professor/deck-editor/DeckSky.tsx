"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DeckLink } from "@/lib/semantic-visualization/deck-links";
import type { DeckMapCard } from "@/lib/semantic-visualization/deck-links";
import { dragonOutcomes, hellkite, scourge } from "@/lib/semantic-visualization/relationship-tour";
import {interactionLayout} from "@/lib/semantic-visualization/interaction-layout";
import type {Story} from "@/lib/semantic-visualization/compositions";
import { cardClouds } from "@/lib/semantic-visualization/card-clouds";
import { PerspectiveCamera, Vector3, Euler } from "three";

const colors = ["#98eec7", "#70c7ff", "#ff997d", "#cf9aff", "#ffc76c", "#91a1c9"];
const roles = ["Incoming arrow", "Outgoing arrow", "Current sequence"];
type Node = DeckMapCard & { land?: boolean; isCommander?: boolean; roles?: string[] };
export function DeckSky({
  cards,
  links,
  names,
  focus,
  onPin,
  highlights,
  fork = false,
  stories,
}: {
  highlights?: Map<string, number>;
  fork?: boolean;
  stories: Story[];
  cards: Node[];
  links: DeckLink[];
  names: string[];
  focus: string;
  onPin: (name: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    cam = useRef({ yaw: 0, pitch: 0, zoom: 1 });
  const [hint, show] = useState(""),
    [movement, animate] = useState<boolean | null>(null);
  const [cloud,setCloud]=useState("");
  const [close,zoomGroup]=useState(false);
  const [layout,changeLayout]=useState<"effects"|"roles">("effects");
  const graph=useMemo(()=>interactionLayout(cards,links,stories),[cards,links,stories]);
  const spatial=layout==="effects"&&graph.edges.length>0&&graph.points.some(p=>p.name===focus&&p.degree);
  const groups=useMemo(()=>spatial?graph.communities.map(c=>({label:c.label,members:c.members.map(i=>graph.points[i].name)})):cardClouds(cards.filter(c=>c.name!==focus&&!names.includes(c.name))),[cards,focus,names,graph,spatial]);
  const group=groups[Number(cloud)-1];
  const motion = movement ?? false;
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => animate(!reduce.matches);
    const frame = requestAnimationFrame(update);
    reduce.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      reduce.removeEventListener("change", update);
    };
  }, []);
  const pin = useRef(onPin);
  useEffect(() => {
    pin.current = onPin;
  }, [onPin]);
  const route = names.join("\n");
  const repaint = useRef(() => {});

  function reset() {
    cam.current = { yaw: 0, pitch: 0, zoom: 1 };
    repaint.current();
  }
  useEffect(() => {
    cam.current = { yaw: 0, pitch: 0, zoom: 1 };
  }, [route]);
  function zoom(by: number) {
    cam.current.zoom = Math.max(0.72, Math.min(2.4, cam.current.zoom * by));
    repaint.current();
  }
  useEffect(() => {
    const el = canvas.current!,
      g = el.getContext("2d");
    if (!g) return;
    const path = route ? route.split("\n") : [];
    const start = performance.now();
    const currentSlot = path.indexOf(focus);
    const camera = new PerspectiveCamera(44, 1, 0.1, 100);
    camera.position.z = 9;
    camera.updateMatrixWorld();
    const rotation = new Euler();
    let w = 0,
      h = 0,
      raf = 0,
      active = true,
      drag = false,
      last = 0,
      x = 0,
      y = 0,
      distance = 0;
    const featured = new Set(path);
    const coordinates=new Map(graph.points.map(p=>[p.name,p]));
    const current=coordinates.get(focus);
    const detail=close&&spatial&&current?.degree;
    const direct=new Set([focus,...links.filter(l=>l.from===focus||l.to===focus).flatMap(l=>[l.from,l.to]),...path]);
    const local=graph.points.filter(p=>p.degree&&direct.has(p.name));
    const center=local.reduce((v,p)=>v.add(new Vector3(p.x,p.y,p.z)),new Vector3()).multiplyScalar(1/Math.max(1,local.length));
    const radius=Math.max(.05,...local.map(p=>new Vector3(p.x,p.y,p.z).distanceTo(center)));
    const fixed = new Set(graph.points.filter(p=>!p.degree).map(p=>p.name));
    const data = cards.filter(c=>!spatial||(!fixed.has(c.name)&&(!detail||direct.has(c.name)))).map((c, i) => {
      const group = groups.findIndex(cluster=>cluster.members.includes(c.name));
      const members=groups[group]?.members??[];
      const n=members.indexOf(c.name);
      const a=n*2.39996;
      const spread=Math.sqrt((n+1)/(members.length+1));
      const v = new Vector3(Math.cos(a)*spread,Math.sin(a)*spread,Math.cos(a*.76)*1.15);
      return { name: c.name, v, group, slot: path.indexOf(c.name), x: 0, y: 0, z: 0, scale: 1, i };
    });
    const byName = new Map(data.map((p) => [p.name, p]));
    const edges = links.filter((l) => byName.has(l.from) && byName.has(l.to));
    const fan = focus === hellkite && path.includes(scourge)
      ? dragonOutcomes(4,9).filter(item=>byName.has(item.name)).map(item=>({from:focus,to:item.name,reason:item.reason,strength:1}))
      : [];
    const selected = [...fan,...edges.filter(l=>(l.from===focus||l.to===focus)&&!fan.some(item=>item.to===l.to))];
    const outgoing = new Set(selected.filter(l=>l.from===focus).map(l=>l.to));

    const connected = new Set(selected.flatMap((l) => [l.from, l.to]));
    const projected = new Vector3();
    const stars = Array.from({ length: 210 }, (_, i) => [
      Math.abs(Math.sin(i * 732.18)),
      Math.abs(Math.sin(i * 37.63)),
      (i % 7) * 0.12 + 0.15,
    ]);
    const short = (s: string, len: number) => (s.length > len ? s.slice(0, len - 1) + "…" : s);
    function draw(now: number) {
      if (!g || !w || !h) return;
      const small = w < 530;
      const { yaw, pitch, zoom } = cam.current;
      const t = motion && !drag ? (now - start) / 1000 : 0;
      rotation.set(pitch + Math.sin(t*.36)*.09, yaw + Math.sin(t*.24)*(spatial?.6:.16), 0, "YXZ");
      camera.aspect = w / h;
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      g.clearRect(0, 0, w, h);
      for (const [sx, sy, r] of stars) {
        g.fillStyle = "rgba(190,219,255," + (0.18 + r * 0.24) + ")";
        g.fillRect(((sx * 0.99 + yaw * 0.025 + 1) % 1) * w, sy * h, r, r);
      }
      const project = (v: Vector3) => {
        projected.copy(v).applyEuler(rotation).project(camera);
        return { x: ((1 + projected.x) * w) / 2, y: ((1 - projected.y) * h) / 2 };
      };
      const cols=small?2:3;
      const rows=Math.ceil(groups.length/cols);
      const field = groups.map((group,k)=>{
        const row=Math.floor(k/cols);
        const width=Math.min(cols,groups.length-row*cols);
        const x=.055+.89*(k%cols+.5)/width, y=small&&rows===3?[.16,.5,.84][row]:rows===1?.25:row===0?.205:.805;
        const z=-1.8+Math.cos(k*1.7)*.78;
        const span=2*(9-z)*Math.tan(22*Math.PI/180);
        return {...group,center:new Vector3((x-.5)*span*w/h,(.5-y)*span,z),rx:span*w/h/cols*.34,ry:span*(small?.094:.122)};
      });
      for (const p of data) {
        const cloud=field[p.group];
        const v = cloud ? p.v.clone().multiply(new Vector3(cloud.rx,cloud.ry,.55)).add(cloud.center) : new Vector3();
        if(spatial){
          const pos=coordinates.get(p.name)!;
          v.set(pos.x,pos.y,pos.z);
          if(detail)v.sub(center).multiplyScalar(1/radius);
          v.multiplyScalar(3.13*Math.min(1,w/h));
        }else if (p.slot >= 0) {
          const f = path.length === 1 ? 0.5 : p.slot / (path.length - 1);
          const z = 0.45 * Math.sin(f * 5.1);
          // Fold longer lines back and forth so each link joins adjacent positions.
          const folded = path.length >= 5 || (small && path.length >= 4);
          const cols = small ? 2 : 3;
          const row = Math.floor(p.slot / cols);
          const column = row % 2 ? cols - 1 - (p.slot % cols) : p.slot % cols;
          const tx = folded ? (column + 0.5) / cols
            : small ? (p.slot % 2 === 0 ? 0.30 : 0.70) : 0.16 + 0.68 * f;
          const ty = folded ? (row + 0.43) / Math.ceil(path.length / cols)
            : small ? 0.14 + 0.66 * f : 0.54 - 0.08 * f + 0.032 * Math.sin(f * 5.6);
          const span = 2 * (9 - z) * Math.tan((22 * Math.PI) / 180);
          v.set(((tx - 0.5) * span * w) / h, (0.5 - ty) * span, z);
        }
        const pt = project(v);
        p.x = pt.x;
        p.y = pt.y;
        p.z = v.applyEuler(rotation).z;
        p.scale = 9 / (9 - p.z);
      }
      if(spatial && data.length){
        const xs=data.map(p=>p.x),ys=data.map(p=>p.y);
        const left=Math.min(...xs),top=Math.min(...ys);
        const width=Math.max(...xs)-left,height=Math.max(...ys)-top;
        const fit=Math.min(zoom*(w-95)/Math.max(width,1),zoom*(h-124)/Math.max(height,1),1.95);
        for(const p of data){p.x=w/2+(p.x-left-width/2)*fit;p.y=h/2+(p.y-top-height/2)*fit}
      }
      const captions: {x:number;y:number;label:string;tint:string;idx:number}[]=[];
      field.forEach((cloud,k)=>{
        const nodes=data.filter(p=>p.group===k);
        if(spatial && (nodes.length<2||k>=7||detail))return;
        const {x,y}=spatial?{x:nodes.reduce((v,p)=>v+p.x,0)/nodes.length,y:nodes.reduce((v,p)=>v+p.y,0)/nodes.length}:project(cloud.center);
        const rx=Math.max(35,...nodes.map(p=>Math.abs(p.x-x)))+17;
        const ry=Math.max(17,...nodes.map(p=>Math.abs(p.y-y)))+14;
        const tint=colors[k%colors.length];
        g.save();g.translate(x,y);g.scale(rx,ry);
        const mist=g.createRadialGradient(0,0,0,0,0,1.18);
        mist.addColorStop(0,tint+"44");mist.addColorStop(.76,tint+"25");mist.addColorStop(1,tint+"00");
        g.fillStyle=mist;g.fillRect(-1.2,-1.2,2.4,2.4);
        g.restore();
        g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.strokeStyle=tint+"65";g.lineWidth=1;g.stroke();
        captions.push({x,y:y-ry,label:short(cloud.label,small?13:21)+" · "+nodes.length,tint,idx:k});
      });
      function arc(u: (typeof data)[number], v: (typeof data)[number], strong: number) {
        const dx = v.x - u.x,
          dy = v.y - u.y,
          dist = Math.hypot(dx, dy);
        if (dist < 2) return;
        const bend = Math.min(45, dist * (strong === 2 ? 0.09 : 0.16)) * (u.i % 2 ? 1 : -1);
        const cx = (u.x + v.x) / 2 - (dy / dist) * bend,
          cy = (u.y + v.y) / 2 + (dx / dist) * bend;
        const point = (t: number) => ({
          x: (1 - t) ** 2 * u.x + 2 * (1 - t) * t * cx + t * t * v.x,
          y: (1 - t) ** 2 * u.y + 2 * (1 - t) * t * cy + t * t * v.y,
        });
        const advancing = (strong === 1 && u.name === focus) || strong === 2 && (v.slot === currentSlot || (currentSlot === 0 && u.slot === 0 && !fork));
        const completed = strong === 2 && !fork && v.slot < currentSlot;
        g!.beginPath();
        g!.moveTo(u.x, u.y);
        g!.quadraticCurveTo(cx, cy, v.x, v.y);
        g!.lineWidth = advancing ? 3 : strong === 2 ? 1.8 : strong ? 1.1 : 0.65;
        g!.strokeStyle =
          strong === 2
            ? advancing ? "#ffda90" : completed ? "#93e9d3" : "#b69261"
            : strong
              ? u.name === focus
                ? "#86ddff9a"
                : "#88f6c9b0"
              : (colors[u.group%colors.length]??"#ffc76c") + "26";
        g!.stroke();
        if (strong) {
          const p = point(0.64),
            q = point(0.63),
            a = Math.atan2(p.y - q.y, p.x - q.x);
          g!.save();
          g!.translate(p.x, p.y);
          g!.rotate(a);
          g!.beginPath();
          g!.moveTo(7, 0);
          g!.lineTo(-5, -5);
          g!.lineTo(-5, 5);
          g!.closePath();
          g!.fillStyle = strong === 2 ? advancing ? "#ffe0a4" : completed ? "#93e9d3" : "#b69261" : u.name === focus ? "#70c7ff" : "#98eec7";
          g!.fill();
          g!.restore();
          if (advancing && motion) {
            const m = point(Math.min(1, ((now - start) % 1900) / 1300));
            g!.save();
            g!.shadowColor = "#ffb752";
            g!.shadowBlur = 13;
            g!.fillStyle = "#fffce8";
            g!.beginPath();
            g!.arc(m.x, m.y, 3.4, 0, 7);
            g!.fill();
            g!.restore();
          }
        }
      }
      g.globalAlpha = path.length ? 0.25 : 0.55;
      for (const l of edges.slice(0, spatial?300:85)) arc(byName.get(l.from)!, byName.get(l.to)!, 0);
      g.globalAlpha = .86;
      for (const l of selected.slice(0, 26)) arc(byName.get(l.from)!, byName.get(l.to)!, 1);
      g.globalAlpha = 1;
      for (let j = 1; j < path.length; j++) {
        const u = byName.get(path[j - 1]),
          v = byName.get(path[j]);
        if (u && v) {
          if (fork && j === 1) arc(v, u, 2);
          else arc(u, v, 2);
        }
      }
      const sorted = [...data].sort((a, b) => a.z - b.z);
      for (const p of sorted) {
        const on = featured.has(p.name) || p.name === focus;
        const eventRole = highlights?.get(p.name);
        const r = on
          ? 13
          : eventRole
            ? 6
            : highlights
              ? 1.7
              : Math.max(2.2, p.scale * (connected.has(p.name) ? 5 : 3.4));
        const tint = on
          ? "#ffcd82"
          : highlights
            ? ["#394156", "#6ee7d5", "#ddaaff", "#ffffff"][eventRole ?? 0]
            : connected.has(p.name) ? "#fff4d0" : (colors[p.group%colors.length]??"#afbfcd");
        const glow = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.8);
        glow.addColorStop(0, tint + (on ? "7a" : "4a"));
        glow.addColorStop(1, tint + "00");
        g.fillStyle = glow;
        g.fillRect(p.x - r * 4, p.y - r * 4, 8 * r, 8 * r);
        if (!on) {
          const orb = g.createRadialGradient(p.x - r * 0.3, p.y - r * 0.4, 0, p.x, p.y, r);
          orb.addColorStop(0, "#ffffff");
          orb.addColorStop(0.44, tint);
          orb.addColorStop(1, tint + "73");
          g.fillStyle = orb;
          g.beginPath();
          g.arc(p.x, p.y, r, 0, 7);
          g.fill();
        }
      }
      const badges = sorted
        .filter((p) => p.slot >= 0 || p.name === focus)
        .sort((a, b) => Number(a.name === focus) - Number(b.name === focus));
      const rects: { x: number; y: number; w: number; name: string }[] = [];
      for (const p of badges) {
        const current = p.name === focus;
        if (current && motion && path.length > 1) {
          const pulse = ((now - start) % 1900) / 1900;
          g.beginPath();
          g.arc(p.x, p.y, 20 + 11 * pulse, 0, Math.PI * 2);
          g.strokeStyle = "rgba(255,222,158," + 0.8 * (1 - pulse) + ")";
          g.lineWidth = 2;
          g.stroke();
        }
        g.beginPath();
        g.arc(p.x, p.y, current ? 19 : 16, 0, 7);
        g.strokeStyle = current ? "#fff3c2" : "#f4c077";
        g.lineWidth = 1.15;
        g.stroke();
        g.beginPath();
        g.arc(p.x, p.y, 12.5, 0, 7);
        g.fillStyle = current ? "#ffdd9f" : "#1e202b";
        g.fill();
        g.font = "bold 13px system-ui";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = current ? "#121b28" : "#ffdfac";
        g.fillText(p.slot >= 0 ? String(p.slot + 1) : "✦", p.x, p.y);
      }
      const extraBadges=detail?sorted.filter(n=>n.slot<0&&n.name!==focus).slice(0,10):[];
      for (const p of [...badges.reverse(),...extraBadges]) {
        let text = short(p.name.split(" // ")[0].split(",")[0], small ? 19 : 24);
        g.font = "600 " + (small ? 11 : 12) + "px system-ui";
        const maxWidth = path.length >= 4 ? w / (small ? 2 : 3) - 10 : w - 12;
        while (text.length > 2 && g.measureText(text).width + 18 > maxWidth) text = short(text, text.length - 1);
        const width = g.measureText(text).width + 18;
        const left = Math.max(5, Math.min(w - width - 5, p.x - width / 2));
        const fits = (top: number) =>
          top >= 2 &&
          top < h - 28 &&
          !rects.some((r) => Math.abs(r.y - top) < 28 && r.x < left + width && r.x + r.w > left) &&
          !badges.some((n) => Math.abs(n.y - top - 13) < 30 && n.x > left - 14 && n.x < left + width + 14);
        const next = byName.get(path[p.slot + 1]);
        const pointsDown = next && Math.abs(next.x - p.x) < 30 && next.y > p.y;
        const top = (pointsDown ? [p.y - 49, p.y + 23] : [p.y + 23, p.y - 49, p.y + 52, p.y - 78]).find(fits);
        if (top == null || p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue;
        rects.push({ x: left, y: top, w: width, name: p.name });
        g.fillStyle = "#091522f7";
        g.strokeStyle = p.name === focus ? "#ffd587" : p.slot<0 ? outgoing.has(p.name) ? "#70c7ff" : "#98eec7" : "#776142";
        g.beginPath();
        g.roundRect(left, top, width, 25, 6);
        g.fill();
        g.stroke();
        g.fillStyle = "#fff2d3";
        g.fillText(text, left + width / 2, top + 12.5);
      }
      g.font="600 "+(small?"11":"12")+"px system-ui";
      g.textAlign="center";g.textBaseline="middle";
      for(const c of captions){
        const width=Math.ceil(g.measureText(c.label).width)+18;
        const x=Math.max(4,Math.min(w-width-4,c.x-width/2));
        if(c.x<0||c.x>w||c.y>h+10)continue;
        const pos=[c.y-13,c.y+10,c.y-39,c.y+42, c.y+86].map(y=>Math.max(3,Math.min(h-26,y))).find(y=>
          !rects.some(r=>Math.abs(y-r.y)<26 && x<r.x+r.w+3 && x+width>r.x-3) &&
          !badges.some(b=>Math.abs(b.y-y-11)<30&&b.x>x-16&&b.x<x+width+16));
        if(pos==null)continue;
        g.beginPath();g.roundRect(x,pos,width,22,11);g.fillStyle="#09141ff5";g.fill();
        g.strokeStyle=c.tint+"80";g.stroke();g.fillStyle=c.tint;g.fillText(c.label,x+width/2,pos+11);
        rects.push({x,y:pos,w:width,name:"@cloud:"+c.idx});
      }
      labels = rects;
    }
    let labels: { x: number; y: number; w: number; name: string }[] = [];
    const loop = (now: number) => {
      if (now - last > 39) {
        draw(now);
        last = now;
      }
      if (active && motion) raf = requestAnimationFrame(loop);
    };
    const paint = () => draw(performance.now());
    repaint.current = paint;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(),
        d = Math.min(2, devicePixelRatio);
      w = r.width;
      h = r.height;
      el.width = Math.round(w * d);
      el.height = Math.round(h * d);
      g.setTransform(d, 0, 0, d, 0, 0);
      paint();
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      active = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (active) loop(performance.now());
    });
    io.observe(el);
    function hit(e: PointerEvent) {
      const r = el.getBoundingClientRect(),
        px = e.clientX - r.left,
        py = e.clientY - r.top;
      const label = labels.find((l) => px >= l.x && px <= l.x + l.w && py >= l.y && py <= l.y + 25);
      if (label) return label.name;
      return (
        data
          .map((p) => ({ p, d: Math.hypot(px - p.x, py - p.y) }))
          .filter((v) => v.d < (v.p.slot >= 0 ? 19 : 11))
          .sort((a, b) => Number(b.p.slot >= 0) - Number(a.p.slot >= 0) || a.d - b.d)[0]?.p.name ?? ""
      );
    }
    el.onpointerdown = (e) => {
      drag = true;
      x = e.clientX;
      y = e.clientY;
      distance = 0;
      el.setPointerCapture(e.pointerId);
    };
    el.onpointermove = (e) => {
      if (!drag) {
        const value=hit(e);show(value.startsWith("@cloud:")?groups[Number(value.slice(7))]?.label??"":value);
        return;
      }
      const dx = e.clientX - x,
        dy = e.clientY - y;
      distance += Math.abs(dx) + Math.abs(dy);
      x = e.clientX;
      y = e.clientY;
      if (distance > 5) {
        cam.current.yaw += dx * 0.009;
        cam.current.pitch = Math.max(-1.23, Math.min(1.23, cam.current.pitch + dy * 0.009));
        show("");
        paint();
      }
    };
    el.onpointerup = (e) => {
      drag = false;
      const n = hit(e);
      if (distance <= 5 && n) {if(n.startsWith("@cloud:"))setCloud(String(Number(n.slice(7))+1));else pin.current(n); }
      show("");
    };
    el.onpointercancel = () => {
      drag = false;
    };
    el.onpointerleave = () => show("");
    return () => {
      ro.disconnect();
      io.disconnect();
      cancelAnimationFrame(raf);
      el.onpointerdown = el.onpointermove = el.onpointerleave = el.onpointerup = el.onpointercancel = null;
    };
  }, [cards, links, focus, route, motion, fork, highlights, groups,graph,spatial,close]);
  return (
    <div className="sky" data-size={names.length}>
      <div className="sky-geometry">
        <button type="button" aria-pressed={spatial} disabled={!graph.edges.length} onClick={()=>{changeLayout("effects");setCloud("");reset()}}>Interactions</button>
        <button type="button" aria-pressed={!spatial} onClick={()=>{changeLayout("roles");setCloud("");reset()}}>Categories</button>
        {spatial&&<button type="button" aria-pressed={close} onClick={()=>{zoomGroup(!close);setCloud("");reset()}}>{close?"Show all groups":"Focus links"}</button>}
        <span>{spatial ? graph.edges.length+" mapped pairs · "+graph.isolated+" names without a mapped link" : "One main job per name · sequence shown separately"}</span>
      </div>
      <div className="sky-tools">
        <span>{hint ? "Preview · " + hint : "3D · Drag to orbit"}</span>
        <button aria-label="Zoom in" onClick={() => zoom(1.15)}>
          +
        </button>
        <button aria-label="Zoom out" onClick={() => zoom(1 / 1.15)}>
          −
        </button>
        <button onClick={reset}>Reset</button>
        <button aria-pressed={motion} onClick={() => animate(!motion)}>{motion ? "Pause motion" : "Show motion"}</button>
      </div>
      <canvas
        ref={canvas}
        aria-label="Three-dimensional deck graph. Drag to orbit, tap a star to focus a card, or use the card selector."
      />
      <p className="sky-caption">{spatial?"Links pull cards together. Labels show a shared role or a hub and the group size. Select a label for members or focus links for detail.":"Colors group similar jobs. Positions within each cloud are for readability."}</p>
      {close&&spatial&&<div className="sky-cloud-members">{links.filter(l=>l.from===focus||l.to===focus).map(l=><button key={l.from+"-"+l.to} onClick={()=>pin.current(l.from===focus?l.to:l.from)}>{l.from} → {l.to} · {l.reason}</button>)}</div>}
      {spatial&&graph.isolated>0&&<details className="sky-caption"><summary>No mapped interaction · {graph.isolated}</summary><p>These cards may still supply mana, protection or a synergy we missed.</p>{graph.points.filter(p=>!p.degree).map(p=><button key={p.name} onClick={()=>pin.current(p.name)}>{p.name}</button>)}</details>}
      {group && <div className="sky-cloud-members"><button type="button" onClick={()=>setCloud("")}>{group.label} ×</button>{group.members.map(name=><button type="button" key={name} onClick={()=>{setCloud("");pin.current(name)}}>{name}</button>)}</div>}
      <div className="sky-legend">
        {(highlights ? ["Creates event","Uses event","Both"] : roles).map((r, i) => (
          <span key={r}>
            <i style={{ background: (highlights ? ["#6ee7d5","#ddaaff","#ffffff"] : ["#98eec7","#70c7ff","#ffcd82"])[i] }} />
            {r}
          </span>
        ))}
      </div>
    </div>
  );
}
