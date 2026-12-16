import * as T from "three";

// Single-ink version of the mountain and cabin paths in brand/favicon-logo.svg.
// Transparent cuts let the grain show through the brand.
export function lodgeBrand() {
  const canvas = document.createElement("canvas");
  canvas.width = 2160;
  canvas.height = 300;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ctx.strokeStyle = "#ffda9c";
  ctx.save();
  ctx.translate(18, 6);
  ctx.scale(4.5, 4.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(32, 32, 26, 0, Math.PI * 2);
  ctx.clip();
  ctx.stroke();
  ctx.fill(new Path2D("M5 43L24 18L32 30L40 16L59 43V58H5Z"));
  ctx.globalCompositeOperation = "destination-out";
  ctx.stroke(new Path2D("M10 40L20 26L28 38M34 32L38 24L54 40"));
  ctx.lineWidth = 1.6;
  ctx.stroke(new Path2D("M22 44V37L32 30L42 37V44Z"));
  ctx.fillRect(29, 38, 6, 6);
  ctx.restore();
  // Match the stamp and heading in one ink, with a full-height divider.
  ctx.fillRect(361, 34, 5, 232);
  ctx.font = '900 244px "Rockwell Extra Bold", Rockwell, Georgia, serif';
  const title = "LODGE BOARD";
  const metrics = ctx.measureText(title);
  ctx.translate(432, 149);
  ctx.scale(1710 / metrics.width, 213 / (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent));
  ctx.fillText(title, 0, (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshLambertMaterial({ map, transparent: true, opacity: 0.92, depthWrite: false });
}

export function plaidRunner() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ac3730";
  ctx.fillRect(0, 0, 512, 512);
  for (let axis = 0; axis < 2; axis++) {
    for (let x = 0; x < 512; x += 128) {
      ctx.fillStyle = "#100d16aa";
      ctx.fillRect(x, 0, 64, 512);
      ctx.fillStyle = "#e8cf992e";
      ctx.fillRect(x + 94, 0, 3, 512);
    }
    ctx.translate(512, 0);
    ctx.rotate(Math.PI / 2);
  }
  for (let i = 0; i < 512; i += 4) {
    ctx.fillStyle = "#140e1640";
    ctx.fillRect(i, 0, 1, 512);
    ctx.fillRect(0, i, 512, 1);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(2, 2);
  return new T.MeshLambertMaterial({ map });
}

// Reuse the paper grain from the blank center notice. The edge is cut into
// the mesh so curled corners and pin shadows respond to the shop lights.
export function lodgeParchment(board: HTMLImageElement, calendar = false) {
  const w = calendar ? 876 : 842,
    h = calendar ? 510 : 148;
  const canvas = document.createElement("canvas");
  canvas.width = w * 2;
  canvas.height = h * 2;
  const c = canvas.getContext("2d")!;
  c.scale(2, 2);
  for (let i = 0; i < 4; i++) {
    c.save();
    c.translate(((i + (i % 2)) * w) / 4, 0);
    if (i % 2) c.scale(-1, 1);
    c.drawImage(
      board,
      board.width * 0.386,
      board.height * 0.317,
      board.width * 0.223,
      board.height * 0.202,
      0,
      0,
      w / 4,
      h,
    );
    c.restore();
  }
  if (calendar) {
    c.fillStyle = "#ffd79150";
    c.fillRect(0, 0, w, h);
  }
  const wash = c.createLinearGradient(0, 0, 0, h);
  for (const [at, ink] of [
    [0, "#642607bb"],
    [0.06, "#b4602133"],
    [0.4, "#ffdf9826"],
    [0.9, "#ba752623"],
    [1, "#521906b0"],
  ] as const)
    wash.addColorStop(at, ink);
  c.fillStyle = wash;
  c.fillRect(0, 0, w, h);
  // Painted sprigs and berries leave the center free for changing titles.
  for (const sx of [1, -1])
    for (const sy of [1, -1]) {
      c.save();
      c.translate(sx > 0 ? 0 : w, sy > 0 ? 0 : h);
      const scale = calendar ? 0.84 : 1;
      c.scale(sx * scale, sy * scale);
      c.strokeStyle = "#75432499";
      c.lineWidth = 1.4;
      c.stroke(new Path2D("M13 58 Q13 27 34 17 Q52 9 102 12 L220 13"));
      c.stroke(new Path2D("M19 66 Q23 23 68 25 Q91 27 113 18"));
      for (const [x, y, angle, length] of [
        [22, 54, 1.4, 20],
        [27, 43, 2.55, 18],
        [31, 37, -1.46, 17],
        [37, 31, 0.66, 24],
        [45, 28, -0.99, 20],
        [54, 26, 0.54, 23],
        [65, 25, -0.49, 21],
        [78, 25, 0.31, 20],
        [91, 23, -0.34, 20],
      ]) {
        c.save();
        c.translate(x, y);
        c.rotate(angle + sx * sy * 0.055);
        c.scale(length / 22, 1);
        c.fillStyle = "#304630df";
        c.fill(new Path2D("M0 0 Q8 -8 23 -1 Q12 7 0 0"));
        c.fillStyle = "#839452c9";
        c.fill(new Path2D("M1 0 Q9 -6 22 -1 Q11 -2 1 0"));
        c.restore();
      }
      for (const [x, y] of [
        [33, 44],
        [42, 48],
        [42, 39],
      ]) {
        c.fillStyle = "#912927";
        c.beginPath();
        c.arc(x, y, 4.8, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#e38152";
        c.beginPath();
        c.arc(x - 1.3, y - 1.6, 1.6, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#935418";
      c.fill(new Path2D("M123 11 L125 17 L132 19 L125 21 L123 27 L121 21 L114 19 L121 17 Z"));
      c.restore();
    }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const paper = new T.MeshLambertMaterial({ map });
  if (calendar) {
    paper.emissiveMap = map;
    paper.emissive.setRGB(0.32, 0.27, 0.21);
  }
  const geometry = new T.PlaneGeometry(w, h, 180, 32);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i);
    const edgeX = Math.exp((Math.abs(x) - w / 2) / 12);
    const edgeY = Math.exp((Math.abs(y) - h / 2) / 10);
    const ripple = Math.sin(i * 37.7) + 0.64 * Math.cos(i * 11.3);
    p.setXYZ(
      i,
      x + edgeX * ripple * 1.55,
      y + edgeY * (ripple * 1.4 + 1.2 * Math.cos(0.057 * x)),
      edgeX * edgeY * 6 + edgeY * (1.6 + Math.sin(0.048 * x)) + 0.45 * Math.cos(0.033 * x),
    );
  }
  geometry.computeVertexNormals();
  return { geometry, paper };
}
