#!/usr/bin/env node
/**
 * Genera public/layers/panel.webp: el panel morado texturizado que va detrás del avatar.
 * Es procedural (color base + manchas suaves + grano + un par de líneas diagonales), así que no arrastra restos de
 * ninguna ilustración. Llega hasta el borde inferior del lienzo para que no quede un hueco oscuro sobre el hombro.
 *
 *   node scripts/make_panel.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "layers", "panel.webp");
const W = 1672, H = 941, N = W * H;
/** Paralelogramo del panel (px de lienzo). Los dos lados siguen la inclinación original hasta el borde inferior. */
const POLY = [[812, 150], [1494, 157], [1389, 941], [730, 941]];
const BASE = [74, 66, 104]; // morado grisáceo del panel original
const SEED_NOTE = "el ruido es aleatorio: cada ejecución da una textura ligeramente distinta";

const noise = async (w, h, sigma) => {
  const { data, info } = await sharp({ create: { width: w, height: h, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma } } })
    .resize(W, H, { kernel: "cubic", fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = (data[i * info.channels] - 128) / 128;
  return out;
};

const blots = await noise(28, 16, 40); // manchas grandes
const mid = await noise(210, 118, 34); // desgaste medio
const grain = await noise(W, H, 26); // grano fino

const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${body}</svg>`);
const maskBuf = await sharp(svg(`<polygon points="${POLY.map((p) => p.join(",")).join(" ")}" fill="#fff"/>`)).blur(0.6).ensureAlpha().extractChannel("alpha").raw().toBuffer();
// líneas diagonales claras, como pliegues del panel
const linesBuf = await sharp(svg(`<g stroke="#fff" fill="none"><path d="M1240 760 L1445 520" stroke-width="2.2" opacity=".55"/><path d="M790 330 L905 150" stroke-width="1.6" opacity=".3"/><path d="M1445 520 L1389 941 L1240 760 Z" fill="#fff" stroke="none" opacity=".07"/></g>`))
  .ensureAlpha().extractChannel("alpha").raw().toBuffer();

const rgba = new Uint8Array(N * 4);
for (let i = 0; i < N; i++) {
  if (!maskBuf[i]) continue;
  const y = (i / W) | 0;
  const shade = 1 + blots[i] * 0.22 + mid[i] * 0.1 + grain[i] * 0.09 - (y / H) * 0.12; // un poco más oscuro hacia abajo
  const l = linesBuf[i] / 255;
  for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.max(0, Math.min(255, Math.round(BASE[c] * shade + (190 - BASE[c] * shade) * l)));
  rgba[i * 4 + 3] = maskBuf[i];
}
await sharp(Buffer.from(rgba), { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 92, effort: 6 }).toFile(OUT);
console.log("Panel generado en", OUT, `(${SEED_NOTE})`);
