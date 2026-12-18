import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const assets = "C:/Users/h3art/.cursor/projects/c-Users-h3art-PycharmProjects-cards/assets";
const outDir = path.resolve("public/quest-board/lodge");

const files = [
  ["lodge-window.jpg", "window.png"],
  ["lodge-banners.jpg", "banners.png"],
  ["lodge-ivy.jpg", "ivy.png"],
  ["lodge-shelf.jpg", "shelf.png"],
  ["lodge-wizard.jpg", "wizard.png"],
  ["lodge-barrels.jpg", "barrels.png"],
  ["lodge-cards.jpg", "cards.png"],
  ["lodge-mug.jpg", "mug.png"],
];

function keyColor(data, width, height, channels) {
  const points = [
    [2, 2],
    [width - 3, 2],
    [2, height - 3],
    [width - 3, height - 3],
  ];
  let r = 0;
  let g = 0;
  let b = 0;
  for (const [x, y] of points) {
    const i = (y * width + x) * channels;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return [r / 4, g / 4, b / 4];
}

function contentBox(data, width, height, channels) {
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      if (data[i + 3] < 16) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const pad = 1;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  return {
    left,
    top,
    width: Math.max(1, Math.min(width, maxX + pad + 1) - left),
    height: Math.max(1, Math.min(height, maxY + pad + 1) - top),
  };
}

function punch(data, info) {
  const { width, height, channels } = info;
  const bg = keyColor(data, width, height, channels);
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const distance = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
    const magenta = r > 145 && b > 110 && g < 160 && r + b > g * 2.1;
    if (distance < 86 || magenta) data[i + 3] = 0;
  }
  for (let pass = 0; pass < 3; pass += 1) {
    const copy = Buffer.from(data);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const i = (y * width + x) * channels;
        if (copy[i + 3] === 0) continue;
        let open = 0;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          if (copy[((y + dy) * width + (x + dx)) * channels + 3] === 0) open += 1;
        }
        const r = copy[i];
        const g = copy[i + 1];
        const b = copy[i + 2];
        if (open > 0 && r > 160 && b > 80 && g < 170 && r > g + 30) data[i + 3] = 0;
      }
    }
  }
  return contentBox(data, width, height, channels);
}

async function writeKeyed(file, name) {
  const { data, info } = await sharp(path.join(assets, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = punch(data, info);
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract(box)
    .png()
    .toFile(path.join(outDir, name));
}

function wood() {
  const width = 128;
  const height = 32;
  const data = Buffer.alloc(width * height * 4);
  const grain = [
    [92, 52, 28],
    [122, 72, 38],
    [78, 44, 24],
    [146, 90, 48],
    [64, 36, 20],
    [108, 64, 34],
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const plank = y < 16 ? 0 : 1;
      const localY = y - plank * 16;
      let color = grain[(x * 3 + localY * 5 + plank * 2) % grain.length];
      if (localY === 0) color = [196, 142, 78];
      if (localY === 1) color = [168, 112, 60];
      if (localY >= 14) color = [36, 20, 12];
      if ((x + plank * 40) % 64 === 8 && localY > 4 && localY < 11) color = [48, 48, 52];
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toFile(path.join(outDir, "wood-plank.png"));
}

await mkdir(outDir, { recursive: true });
for (const [source, name] of files) {
  await writeKeyed(source, name);
  console.log(name);
}
const meta = await sharp(path.join(outDir, "banners.png")).metadata();
const slice = Math.floor((meta.width ?? 0) / 3);
for (const [index, name] of ["banner-star.png", "banner-paw.png", "banner-crown.png"].entries()) {
  const piece = await sharp(path.join(outDir, "banners.png"))
    .extract({
      left: index * slice,
      top: 0,
      width: index === 2 ? (meta.width ?? 0) - slice * 2 : slice,
      height: meta.height ?? 1,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = contentBox(piece.data, piece.info.width, piece.info.height, piece.info.channels);
  await sharp(piece.data, { raw: { width: piece.info.width, height: piece.info.height, channels: 4 } })
    .extract(box)
    .png()
    .toFile(path.join(outDir, name));
  console.log(name);
}
await wood();
console.log("wood-plank.png");

const sheetNames = [
  "window.png",
  "banner-star.png",
  "banner-paw.png",
  "banner-crown.png",
  "ivy.png",
  "shelf.png",
  "cards.png",
  "mug.png",
  "wizard.png",
  "barrels.png",
  "wood-plank.png",
];
const cell = 180;
const cols = 4;
const rows = Math.ceil(sheetNames.length / cols);
const composites = [];
for (const [index, name] of sheetNames.entries()) {
  const fitted = await sharp(path.join(outDir, name)).resize(cell - 20, cell - 20, { fit: "inside" }).png().toBuffer();
  const fittedMeta = await sharp(fitted).metadata();
  composites.push({
    input: fitted,
    left: (index % cols) * cell + Math.floor((cell - (fittedMeta.width ?? 0)) / 2),
    top: Math.floor(index / cols) * cell + Math.floor((cell - (fittedMeta.height ?? 0)) / 2),
  });
}
await sharp({
  create: { width: cols * cell, height: rows * cell, channels: 4, background: { r: 28, g: 22, b: 40, alpha: 1 } },
})
  .composite(composites)
  .png()
  .toFile(path.join(outDir, "sheet.png"));
console.log("sheet.png");
