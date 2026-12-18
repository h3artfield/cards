"use client";

import { useEffect, useRef } from "react";

/**
 * The Game Lodge at night: a cabin with a lit window under stars and northern lights, pines,
 * mist and embers drifting up. The owner's own design (the "Lodge at Night" concept), drawn live
 * by one fragment shader on a canvas that sits behind the page. The shader is the design's own,
 * with one addition (uLift) so the scene can sit lower on a phone.
 *
 * It is decoration. Without WebGL2 nothing is drawn and the page keeps its plain dark ground;
 * with "reduce motion" on it draws one still frame; it stops while the tab is hidden.
 */
const VERTEX = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID<<1&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 outColor;
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uMouse;
uniform vec3 uSky;
uniform vec3 uAurora;
uniform vec3 uFire;
uniform float uGlow;
uniform float uNorth;
uniform float uEmbers;
uniform float uLantern;
uniform float uLift;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm3(vec2 p) {
  float v = 0.0, a = 0.5; mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = r * p * 2.02; a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  uv.y += uLift;
  float asp = uResolution.x / uResolution.y;
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y);
  vec2 m = vec2((uMouse.x - 0.5) * asp, uMouse.y + uLift);
  float t = uTime;

  // sky
  vec3 col = mix(uSky * 1.9 + vec3(0.02, 0.03, 0.05), uSky * 0.35, smoothstep(0.0, 1.0, uv.y));
  col += uFire * 0.14 * uGlow * exp(-max(uv.y - 0.3, 0.0) * 6.0);

  // stars
  vec2 sg = p * 90.0;
  vec2 si = floor(sg);
  vec2 sf = fract(sg) - 0.5;
  float sh = hash(si);
  float star = step(0.93, sh) * exp(-dot(sf, sf) * 60.0) * (0.55 + 0.45 * sin(t * (0.6 + sh * 1.5) + sh * 40.0));
  col += vec3(0.9, 0.92, 1.0) * star * smoothstep(0.35, 0.8, uv.y);

  // northern lights
  float au = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float base = 0.6 + 0.1 * fi + 0.14 * (noise(vec2(p.x * 0.9 + fi * 3.1 + t * 0.03, t * 0.02 + fi)) - 0.5);
    float y = uv.y - base;
    float rays = 0.55 + 0.6 * fbm3(vec2(p.x * 7.0 + fi * 9.0 - t * 0.05, t * 0.04 + fi));
    au += smoothstep(-0.05, 0.1, y) * exp(-max(y, 0.0) / 0.16) * rays * (0.6 - 0.2 * fi);
  }
  col += uAurora * au * 0.6 * uNorth;

  // the lodge sits right of center
  float fx = 0.27 * asp;
  float gy = 0.2 + 0.03 * sin(fx * 2.0 + 1.0);
  vec2 fpos = vec2(fx, gy + 0.015);

  // mountains, far to near
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float h = 0.46 - 0.11 * fi + (0.2 - 0.04 * fi) * (fbm3(vec2(p.x * (1.1 + 0.7 * fi) + fi * 17.3, fi * 4.1)) - 0.35);
    float mask = 1.0 - smoothstep(h - 0.004, h + 0.004, uv.y);
    vec3 mc = uSky * (0.85 - 0.28 * fi);
    mc += uFire * 0.1 * uGlow * exp(-abs(p.x - fx) * 1.6) * exp(-max(h - uv.y, 0.0) * 5.0) * (0.4 + 0.3 * fi);
    col = mix(col, mc, mask);
  }

  // mist in the valley
  float mist = fbm3(vec2(p.x * 1.5 - t * 0.04, uv.y * 4.0 + t * 0.02)) * exp(-abs(uv.y - 0.25) * 10.0);
  col += (uSky * 1.6 + uFire * 0.12 * uGlow) * mist * 0.5;

  // pines and ground
  float tx = p.x * 14.0;
  float ti = floor(tx);
  float tf = fract(tx) - 0.5;
  float th = (0.05 + 0.09 * hash(vec2(ti, 3.0))) * smoothstep(0.05, 0.14, abs((ti + 0.5) / 14.0 - fx));
  float ground = 0.2 + 0.03 * sin(p.x * 2.0 + 1.0);
  float tree = ground + th * (1.0 - abs(tf) * 2.2);
  float dark = 1.0 - smoothstep(tree - 0.003, tree + 0.003, uv.y);
  col = mix(col, vec3(0.012, 0.014, 0.02), dark);

  // cabin with lit window and door
  vec2 c = p - vec2(fx, gy - 0.004);
  float body = step(abs(c.x), 0.04) * step(0.0, c.y) * step(c.y, 0.03);
  float roof = step(0.03, c.y) * step(c.y, 0.03 + 0.032 * (1.0 - abs(c.x) / 0.052));
  col = mix(col, vec3(0.02, 0.016, 0.016), max(body, roof));
  float flick = 0.82 + 0.18 * noise(vec2(t * 1.3, 2.0));
  float win = step(abs(c.x - 0.016), 0.009) * step(abs(c.y - 0.016), 0.007) + step(abs(c.x + 0.014), 0.006) * step(abs(c.y - 0.011), 0.011);
  col += (uFire * 1.6 + vec3(0.5, 0.35, 0.1)) * win * flick * uGlow;

  // firelight
  float fd = length((p - fpos) * vec2(1.0, 1.4));
  col += uFire * uGlow * flick * (0.7 * exp(-fd * 9.0) + 0.22 * exp(-fd * 2.5));

  // lantern at the pointer
  float md = length(p - m);
  col += uFire * 0.2 * uLantern * exp(-md * 5.0);

  // embers
  float em = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float sc = 16.0 + 10.0 * fi;
    vec2 q = p * sc;
    q.y -= t * (0.5 + 0.25 * fi);
    q.x += 0.6 * sin(q.y * 0.35 + t * 0.3 + fi * 2.0);
    vec2 ci = floor(q);
    vec2 cf = fract(q) - 0.5;
    float r = hash(ci + fi * 31.0);
    vec2 off = vec2(r - 0.5, fract(r * 7.3) - 0.5) * 0.6;
    float d = length(cf - off);
    float life = 0.5 + 0.5 * sin(t * (0.8 + r) + r * 30.0);
    em += step(0.72, r) * exp(-d * d * 180.0) * life;
  }
  float nearFire = exp(-length(p - fpos) * 1.8);
  float nearM = exp(-md * 3.0) * uLantern;
  col += (uFire * 1.4 + vec3(0.3, 0.2, 0.05)) * em * uEmbers * (0.08 + nearFire + nearM) * smoothstep(0.15, 0.3, uv.y);

  col = 1.0 - exp(-col * 1.3);
  col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) * 0.02;
  outColor = vec4(col, 1.0);
}
`;

/** The look, as the design set it. Colours are linear 0..1 RGB. */
const LOOK = {
  uSky: [0x14 / 255, 0x1a / 255, 0x2e / 255],
  uAurora: [0x3e / 255, 0x8e / 255, 0x87 / 255],
  uFire: [0xf2 / 255, 0x91 / 255, 0x3d / 255],
  uGlow: 1,
  uNorth: 0.8,
  uEmbers: 1,
  uLantern: 0.7,
} as const;

/** About two million pixels at most, however large or sharp the screen: a background must not cost a frame rate. */
const PIXEL_BUDGET = 2.0736e6;
const FRAME_MS = 33;

export function LodgeNightSky() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;

    const compile = (kind: number, source: string) => {
      const shader = gl.createShader(kind);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
    };
    const vertex = compile(gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    const at = (name: string) => gl.getUniformLocation(program, name);
    for (const [name, value] of Object.entries(LOOK)) {
      if (typeof value === "number") gl.uniform1f(at(name), value);
      else gl.uniform3fv(at(name), value as unknown as number[]);
    }
    const uTime = at("uTime");
    const uResolution = at("uResolution");
    const uMouse = at("uMouse");
    const uLift = at("uLift");
    canvas.dataset.live = "1";

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = 0;
    let time = 12;
    let lost = false;
    let pointerInside = false;
    let aim: [number, number] = [0.5, 0.5];
    let mouse: [number, number] = [0.5, 0.5];

    const size = () => {
      const cw = canvas.clientWidth || 1;
      const ch = canvas.clientHeight || 1;
      const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(PIXEL_BUDGET / (cw * ch)));
      const w = Math.max(2, Math.round(cw * scale));
      const h = Math.max(2, Math.round(ch * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uResolution, w, h);
      // On a tall, narrow screen the buttons reach down to where the cabin stands. Lower the whole
      // scene a little there, so the lodge and its pines show in the strip under them.
      const aspect = cw / ch;
      gl.uniform1f(uLift, aspect < 0.8 ? 0.13 : aspect < 1.25 ? 0.06 : 0);
    };

    const draw = (dt: number) => {
      if (!calm.matches) time += dt;
      // With no pointer on the page the lantern wanders slowly by itself.
      if (!pointerInside) aim = [0.5 + 0.3 * Math.sin(time * 0.37), 0.5 + 0.24 * Math.sin(time * 0.53 + 1.1)];
      const k = 1 - Math.pow(0.86, dt * 60);
      mouse = [mouse[0] + (aim[0] - mouse[0]) * k, mouse[1] + (aim[1] - mouse[1]) * k];
      size();
      gl.uniform1f(uTime, time);
      gl.uniform2f(uMouse, mouse[0], mouse[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (lost || now - last < FRAME_MS) return;
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      draw(dt);
    };
    const start = () => {
      if (raf || lost || document.hidden || document.documentElement.dataset.storefront === "light") return;
      if (calm.matches) return draw(0);
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const onVisible = () => (document.hidden ? stop() : start());
    const onMotion = () => {
      stop();
      start();
    };
    const onResize = () => {
      if (calm.matches && !lost && document.documentElement.dataset.storefront !== "light") draw(0);
    };
    const onMove = (e: PointerEvent) => {
      pointerInside = true;
      aim = [e.clientX / (window.innerWidth || 1), 1 - e.clientY / (window.innerHeight || 1)];
    };
    const onLeave = () => {
      pointerInside = false;
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      stop();
      delete canvas.dataset.live;
    };

    if (document.documentElement.dataset.storefront !== "light") draw(0);
    start();
    window.addEventListener("tgl-storefront-theme", onMotion);
    document.addEventListener("visibilitychange", onVisible);
    calm.addEventListener("change", onMotion);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      stop();
      window.removeEventListener("tgl-storefront-theme", onMotion);
      document.removeEventListener("visibilitychange", onVisible);
      calm.removeEventListener("change", onMotion);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return <canvas ref={ref} className="lodge-night-sky" aria-hidden="true" />;
}
