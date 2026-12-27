/**
 * Clean ANVI logo and every icon made from it. The only artwork we have
 * (docs/brand/anvi-logo-source.png) is a flat RGB picture: a «transparency»
 * checkerboard is painted around the disc and inside its white ring, and the
 * disc is slightly taller than wide. This script crops the disc, makes it a true
 * circle, turns the painted background into real transparency and the ring
 * and letters into plain white, then writes:
 *   public/logo.png, icon-512/192.png, favicon-32x32/16x16.png,
 *   apple-touch-icon.png (iPhone has no transparency: navy tile), src/app/favicon.ico
 *
 *   node scripts/generate-logo.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "docs", "brand", "anvi-logo-source.png");
const NAVY = "#14213d";
const MASTER = 1024;

/** 0 = neutral (white / painted checkerboard), 1 = gold; edges in between. */
const goldness = (r, g, b) => Math.min(1, Math.max(0, (Math.max(r, g, b) - Math.min(r, g, b) - 14) / 50));

async function master() {
  const { data, info } = await sharp(source).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let [x0, x1, y0, y1] = [w, 0, h, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (goldness(data[i], data[i + 1], data[i + 2]) < 0.5) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    // Everything neutral becomes plain white: no trace of the checkerboard.
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (goldness(data[i], data[i + 1], data[i + 2]) === 0) data[i] = data[i + 1] = data[i + 2] = 255;
    }
  }
  const disc = await sharp(data, { raw: { width: w, height: h, channels: 3 } })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .resize(MASTER, MASTER, { fit: "fill", kernel: "lanczos3" })
    .png()
    .toBuffer();
  // 3 px inside the gold edge, so no light pixel of the old background stays.
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MASTER}" height="${MASTER}"><circle cx="${MASTER / 2}" cy="${MASTER / 2}" r="${MASTER / 2 - 3}" fill="#fff"/></svg>`,
  );
  return sharp(disc).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

/** ICO holding PNG images (every browser since IE 11). */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const p = 6 + i * 16;
    head.writeUInt8(size % 256, p);
    head.writeUInt8(size % 256, p + 1);
    head.writeUInt16LE(1, p + 4);
    head.writeUInt16LE(32, p + 6);
    head.writeUInt32LE(png.length, p + 8);
    head.writeUInt32LE(offset, p + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.png)]);
}

const logo = await master();
const png = (size) => sharp(logo).resize(size, size, { kernel: "lanczos3" }).png(size > 64 ? { palette: true, quality: 95, effort: 10 } : { compressionLevel: 9 }).toBuffer();
const write = (rel, buf) => {
  fs.writeFileSync(path.join(root, rel), buf);
  console.log("wrote", rel, buf.length);
};

write("public/logo.png", await png(512));
write("public/icon-512.png", await png(512));
write("public/icon-192.png", await png(192));
write("public/favicon-32x32.png", await png(32));
write("public/favicon-16x16.png", await png(16));
write("src/app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await png(size) })))));
write(
  "public/apple-touch-icon.png",
  await sharp({ create: { width: 180, height: 180, channels: 3, background: NAVY } })
    .composite([{ input: await png(156), left: 12, top: 12 }])
    .png({ compressionLevel: 9 })
    .toBuffer(),
);
