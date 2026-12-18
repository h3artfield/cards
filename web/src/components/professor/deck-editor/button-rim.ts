// A single shared texture, masked to the outside pixel of the active control.
const vertex = "attribute vec2 corner; void main(){gl_Position=vec4(corner,0.,1.);}";
const fragment = `
precision mediump float;
uniform float t;
uniform vec3 accent;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(192.,64.);
  float u = uv.x + .18 * uv.y;
  float sweep = (u - mix(-.32,1.48,t));
  float gleam = exp(-sweep*sweep*52.);
  vec3 brass = vec3(.73,.47,.24);
  vec3 opal = vec3(.48,.81,.76);
  vec3 metal = mix(mix(brass,opal,smoothstep(.52,1.13,u)),accent,.78);
  gl_FragColor = vec4(mix(metal,vec3(1.,.96,.80),gleam),1.);
}`;

function makeRim() {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 64;
  const gl = canvas.getContext("webgl", {
    alpha: false,
    depth: false,
    antialias: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = gl.createProgram();
  if (!program) return null;
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  };
  compile(gl.VERTEX_SHADER, vertex);
  compile(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const v = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(v);
  gl.vertexAttribPointer(v, 2, gl.FLOAT, false, 0, 0);

  const time = gl.getUniformLocation(program, "t");
  const accent = gl.getUniformLocation(program, "accent");
  const rim = document.createElement("span");
  rim.className = "pw-rim";
  rim.setAttribute("aria-hidden", "true");
  rim.append(canvas);
  let frame = 0;
  let start = 0;
  function render(now: number) {
    if (!rim.isConnected || gl!.isContextLost()) return;
    const progress = Math.max(0, Math.min(1, (now - start) / 820));
    gl!.uniform1f(time, progress);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    if (progress < 1) frame = requestAnimationFrame(render);
  }
  function stop() {
    cancelAnimationFrame(frame);
    rim.remove();
  }
  return {
    attach(button: HTMLElement) {
      if (rim.parentElement === button) return;
      stop();
      const hue = getComputedStyle(button).getPropertyValue("--tone").trim();
      const rgb = /^#[0-9a-f]{6}$/i.test(hue) ? Number.parseInt(hue.slice(1), 16) : 0xd5b77f;
      gl.uniform3f(accent, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
      button.append(rim);
      start = performance.now();
      frame = requestAnimationFrame(render);
    },
    stop,
    dispose() {
      stop();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

// Only named controls are eligible. A card is also a button.
export function lightControls(workshop: Element) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let rim: ReturnType<typeof makeRim> | undefined;
  const control = (node: EventTarget | null) =>
    node instanceof Element
      ? node.closest<HTMLElement>(
          ".dr-tabs button,.dr-readout button,button.pw-primary,.vd-tools button:not(.vd-search button)",
        )
      : null;
  function enter(event: PointerEvent | FocusEvent) {
    if (
      !CSS.supports("mask-composite", "exclude") ||
      motion.matches ||
      ("pointerType" in event && event.pointerType === "touch")
    )
      return;
    const button = control(event.target);
    if (
      !button ||
      button.matches(":disabled,.vd-tile") ||
      (!("pointerType" in event) && !button.matches(":focus-visible"))
    )
      return;
    if (rim === undefined) rim = makeRim();
    rim?.attach(button);
  }
  function leave(event: PointerEvent | FocusEvent) {
    if (control(event.target) !== control(event.relatedTarget)) stop();
  }
  function stop() {
    rim?.stop();
  }
  const scope = workshop as HTMLElement;
  scope.addEventListener("pointerover", enter);
  scope.addEventListener("pointerout", leave);
  scope.addEventListener("focusin", enter);
  scope.addEventListener("focusout", leave);
  motion.addEventListener("change", stop);
  return () => {
    scope.removeEventListener("pointerover", enter);
    scope.removeEventListener("pointerout", leave);
    scope.removeEventListener("focusin", enter);
    scope.removeEventListener("focusout", leave);
    motion.removeEventListener("change", stop);
    rim?.dispose();
  };
}
