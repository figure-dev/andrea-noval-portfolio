#!/usr/bin/env node
/**
 * Genera las capas del avatar a partir de avatar-sheet.png: una lámina con la MISMA pose dos veces, a la izquierda la
 * cara normal y a la derecha la enfadada (se muestra unos segundos al hacer clic en el avatar).
 * NO toca panel.webp (el panel morado sale de scripts/make_panel.mjs).
 *
 *   node scripts/make_avatar_layers.mjs [carpeta-debug]
 *
 * Salida en public/layers/: head.webp, head-angry.webp, torso.webp, torso-rim.webp, iris-{l,r}.webp, iris-{l,r}-angry.webp y
 * earring-l.webp (el colgante, recortado a su tamaño: se balancea aparte de la cabeza);
 * public/avatar-static.webp (el avatar entero en una imagen fija, para la sección de contacto);
 * src/config/avatar-eyes.json (párpados y recorrido de los iris de cada cara) y src/config/avatar-earrings.json (sitio
 * y punto de giro del colgante). Los dos JSON los lee src/config/layers.ts.
 *
 * Cómo recorta: el personaje va rodeado de un reborde morado y una línea negra pura; el fondo es casi negro, pero no
 * del todo. Se "inunda" el fondo desde el borde y lo que no se alcanza es el personaje.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHEET = path.join(ROOT, "avatar-sheet.png");
const DEBUG = process.argv[2] ? path.resolve(process.argv[2]) : null;
const OUT = path.join(ROOT, "public", "layers");
const EYES_JSON = path.join(ROOT, "src", "config", "avatar-eyes.json");
const EARRINGS_JSON = path.join(ROOT, "src", "config", "avatar-earrings.json");

const CANVAS = { w: 1672, h: 941 }; // lienzo lógico de la web (src/config/layers.ts)
/** Las capas se exportan K veces más grandes que el lienzo para que no se vean blandas en pantallas grandes. */
const K = 1.4;
const W = Math.round(CANVAS.w * K), H = Math.round(CANVAS.h * K), N = W * H;
// Si cambias SCALE o PLACE, cámbialos también en `ill` (src/config/layers.ts)
const SCALE = 1.03; // px de ilustración → px de lienzo
const PLACE = { x: 730, y: 30 }; // dónde cae el (0,0) de la ilustración en el lienzo
const EAR_LINE_PX = Math.round(4 * K); // grosor de la línea negra que rodea el metal de los pendientes

/** Lila de la web (--accent en src/styles/global.css): sustituye al morado del dibujo (reborde, rayo, marcas). */
const ACCENT = [0x6a, 0x63, 0xcc];
/** Grosor del reborde (px exportados). El de la lámina es fino y desigual: se quita y se pinta otro, de grosor constante. */
const RIM_PX = 9.5 * K;

/** Trozo de la lámina que ocupa cada cara. El de la enfadada está elegido para que cuello y pendientes coincidan. */
const SIZE = 887;
const POSES = {
  calm: { x: 0, y: 0, extras: [[40, 230], [122, 335]] }, // extras: adornos sueltos (las dos rayitas)
  angry: { x: 893, y: 2, extras: [[715, 480], [815, 612]] }, // (el rayo)
};

// Regiones en px de la ILUSTRACIÓN (cada cara, 887x887). Generosas: el color afina el borde.
const REGIONS = {
  // La camiseta va POR DELANTE de la cabeza: el cuello se mete por dentro y al girar no se ve ninguna costura.
  // Por el escote el polígono se mete un poco en la piel; la piel se descarta por color.
  torso: [[40, 900], [40, 830], [150, 745], [200, 739], [260, 719], [285, 711], [305, 705], [327, 695], [324, 712], [330, 720], [370, 740], [410, 753], [445, 758], [475, 749], [488, 732], [496, 716], [503, 700], [507, 690], [503, 671], [540, 673], [600, 666], [690, 655], [820, 780], [820, 900]],
  // lo que se pinta de la cabeza por debajo del escote (escondido tras la camiseta): piel y, a los lados, línea negra
  neckSkin: [[319, 722], [326, 722], [345, 733], [370, 744], [410, 757], [445, 762], [475, 753], [490, 735], [499, 716], [501, 706], [506, 706], [504, 735], [490, 775], [450, 795], [400, 790], [345, 765], [322, 740]],
  neckLine: [[314, 700], [345, 690], [345, 750], [318, 735]],
  neckLineR: [[490, 665], [511, 665], [511, 720], [490, 725]],
  // fondo del hueco entre el último mechón y el hombro: se cierra en negro, si no al girar asoma una mota lila suelta
  gapEnd: [[302, 705], [317, 704], [304, 713], [326, 714], [326, 694], [312, 697]],
  // línea del hombro bajo ese hueco: es camiseta aunque sea tan fina como una punta de pelo
  shoulderLine: [[284, 715], [325, 701], [325, 745], [284, 745]],
  skinSample: [[380, 715], [430, 745]],
  eyes: { "iris-l": [[330, 335], [512, 465]], "iris-r": [[552, 380], [670, 490]] },
  // Colgante (eslabón + pincho, lo que cuelga del aro). El borde de ARRIBA de la caja es la línea de corte, justo bajo
  // el aro: de ahí cuelga y sobre ese punto se balancea. El aro se queda en la cabeza.
  earrings: { "earring-l": [[238, 535], [280, 604]] },
};
/** Eslabón por el que cuelga: centro x, medio ancho y alto (px de ilustración). Evita llevarse un trozo del aro. */
const LINK = { x: 259.5, half: 4, h: 5 };
/** Ojos (px de ilustración): medio ancho del iris (en proporción al ancho del ojo), medio alto, línea negra del iris y franja de sombra que deja el párpado sobre el blanco. */
const EYE = { irisW: 0.29, irisH: 53, rim: 7, shade: 5.5, rest: -0.7 }; // rest: mirada (-1..1) que corresponde al dibujo; = eyeRestGaze
/** Azul grisáceo del iris, tomado de la referencia. Se aplica a ambas poses y a ambos ojos. */
const IRIS_COLOR = [0x9f, 0xc4, 0xd8];

/** Pupila de cada cara, en proporción al iris (0 = sin pupila). */
const PUPIL = { calm: 0.42, angry: 0.42 };

/**
 * Piercing de la nariz (nostril): centro en cada cara y radio, en px de ilustración. Va montado en la aleta y
 * solo se ve la mitad de fuera: el resto queda dentro de la nariz. No está en la lámina: se dibuja aquí, con el mismo metal que los pendientes.
 * `null` = sin piercing.
 */
const NOSE_RING = { calm: [546, 457], angry: [556, 478], r: 6 };
/**
 * Aleta de la nariz de la cara normal. En la lámina ahí solo hay una línea y el aro quedaría flotando en la mejilla, así
 * que se le pinta la misma sombra que ya tiene la enfadada.
 */
const NOSE_WING = { path: "M537 461 Q540 455.5 548 456 Q558 459 574 455 Q570 467 553.5 476.5 Q548 469 537 461Z", color: "#cf7a60" };

/** px de ilustración → px de las capas exportadas */
const U = SCALE * K;
const C = ([x, y]) => [Math.round((PLACE.x + x * SCALE) * K), Math.round((PLACE.y + y * SCALE) * K)];

// ------------------------------------------------------------------ utilidades de máscara
const idx = (x, y) => y * W + x;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

async function polyMask(...polys) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/>${polys
    .map((p) => `<polygon points="${p.map((q) => q.join(",")).join(" ")}" fill="#fff"/>`)
    .join("")}</svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer({ resolveWithObject: true });
  const m = new Uint8Array(N);
  for (let i = 0; i < N; i++) m[i] = data[i * info.channels] > 127 ? 1 : 0;
  return m;
}

/** Píxeles alcanzables desde el borde del lienzo pasando solo por `pass`. */
function floodFromBorder(pass) {
  const out = new Uint8Array(N);
  const stack = [];
  const push = (i) => { if (pass[i] && !out[i]) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(idx(x, 0)); push(idx(x, H - 1)); }
  for (let y = 0; y < H; y++) { push(idx(0, y)); push(idx(W - 1, y)); }
  while (stack.length) {
    const i = stack.pop(), x = i % W;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (i >= W) push(i - W);
    if (i < N - W) push(i + W);
  }
  return out;
}

function largestComponent(m) {
  const lab = new Int32Array(N);
  let best = 0, bestSize = 0, n = 0;
  const stack = [];
  for (let s = 0; s < N; s++) {
    if (!m[s] || lab[s]) continue;
    n++; let size = 0; lab[s] = n; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % W; size++;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j >= 0 && j < N && m[j] && !lab[j]) { lab[j] = n; stack.push(j); }
      }
    }
    if (size > bestSize) { bestSize = size; best = n; }
  }
  const out = new Uint8Array(N);
  for (let i = 0; i < N; i++) out[i] = lab[i] === best ? 1 : 0;
  return out;
}

const not = (m) => m.map((v) => (v ? 0 : 1));
const and = (a, b) => a.map((v, i) => (v && b[i] ? 1 : 0));
const or = (a, b) => a.map((v, i) => (v || b[i] ? 1 : 0));
const fillHoles = (m) => not(floodFromBorder(not(m)));

/** Dilatación (r > 0) o erosión (r < 0) cuadrada, separable. Fuera del lienzo no hay nada que erosione. */
function morph(m, r) {
  if (r === 0) return m;
  const want = r > 0 ? 1 : 0, R = Math.abs(r);
  const pass = (src, step, len, lines) => {
    const dst = new Uint8Array(N);
    const before = new Int32Array(len);
    for (let l = 0; l < lines; l++) {
      const base = step === 1 ? l * W : l;
      let last = -1e9;
      for (let k = 0; k < len; k++) { if (src[base + k * step] === want) last = k; before[k] = k - last; }
      last = 1e9;
      for (let k = len - 1; k >= 0; k--) {
        if (src[base + k * step] === want) last = k;
        dst[base + k * step] = Math.min(before[k], last - k) <= R ? want : 1 - want;
      }
    }
    return dst;
  };
  return pass(pass(m, 1, W, H), W, H, W);
}

/** Máscara binaria → alfa 0..255 suavizado. */
async function soft(m, sigma = 0.8) {
  const buf = Buffer.from(m.map((v) => v * 255));
  const { data, info } = await sharp(buf, { raw: { width: W, height: H, channels: 1 } }).blur(sigma).raw().toBuffer({ resolveWithObject: true });
  const out = new Uint8Array(N);
  for (let i = 0; i < N; i++) out[i] = data[i * info.channels];
  return out;
}

const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };
const medianColor = (rgb, ids) => [0, 1, 2].map((c) => median(ids.map((i) => rgb[i * 3 + c])));

/** Máscara de un rectángulo (px de ilustración). */
function boxMask(box) {
  const [[x0, y0], [x1, y1]] = box.map(C), m = new Uint8Array(N);
  for (let y = y0; y <= Math.min(H - 1, y1); y++) for (let x = x0; x <= x1; x++) m[idx(x, y)] = 1;
  return m;
}

const raw4 = { raw: { width: W, height: H, channels: 4 } };
const toWebp = (rgba, name) => sharp(Buffer.from(rgba), raw4).webp({ quality: 95, effort: 6 }).toFile(path.join(OUT, name));

// ------------------------------------------------------------------ una cara: cargar, clasificar y recortar
async function buildPose({ x, y, extras }) {
  const meta = await sharp(SHEET).metadata();
  const w = Math.min(SIZE, meta.width - x), h = Math.min(SIZE, meta.height - y);
  const crop = await sharp(SHEET).removeAlpha().extract({ left: x, top: y, width: w, height: h })
    .extend({ right: SIZE - w, bottom: SIZE - h, extendWith: "copy" }).png().toBuffer();
  const side = Math.round(SIZE * U), [ox, oy] = C([0, 0]);
  const big = await sharp(crop).resize(side, side, { kernel: "lanczos3" }).extract({ left: 0, top: 0, width: side, height: Math.min(side, H - oy) }).png().toBuffer();
  const place = async (blur) => {
    const img = blur ? await sharp(big).blur(blur).png().toBuffer() : big;
    return new Uint8Array(await sharp({ create: { width: W, height: H, channels: 3, background: "#070708" } }).composite([{ input: img, left: ox, top: oy }]).removeAlpha().raw().toBuffer());
  };
  const rgb = await place(0), cls = await place(0.7); // para pintar / para clasificar (menos ruido)

  const purple = new Uint8Array(N), black = new Uint8Array(N), sclera = new Uint8Array(N), blue = new Uint8Array(N), skin = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = cls[i * 3], g = cls[i * 3 + 1], b = cls[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    purple[i] = b - g > 22 && r > g + 8 && b > r ? 1 : 0;
    black[i] = mx <= 3 ? 1 : 0;
    blue[i] = b > r + 45 && g > r + 18 ? 1 : 0;
    sclera[i] = mn > 120 && mx - mn < 45 ? 1 : 0;
    skin[i] = r > 110 && r > b + 35 && g > b ? 1 : 0;
  }
  // Morado del dibujo → lila de la web. t = cuánto morado hay en cada píxel (en los bordes suavizados, una parte), así
  // solo se cambia esa parte y el suavizado se conserva. El azul de los ojos no entra porque tiene más verde que rojo.
  const core = morph(purple, -2), ids = [];
  for (let i = 0; i < N; i++) if (core[i]) ids.push(i);
  const P = medianColor(rgb, ids), near = morph(purple, 3);
  for (let i = 0; i < N; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    if (!near[i] || r <= g || b <= g) continue;
    const t = Math.min(1, (b - g) / (P[2] - P[1]));
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.max(0, Math.min(255, Math.round(rgb[i * 3 + c] + t * (ACCENT[c] - P[c]))));
  }
  console.log("morado del dibujo", P, "→", ACCENT);
  // silueta: la barrera (morado + negro) se engorda 2 px para tapar poros y luego el fondo recupera esos 2 px
  // (de lo negro solo cuenta la línea gruesa del contorno: las motas sueltas son ruido del fondo). El borde de abajo
  // de la ilustración se tapia, porque ahí la camiseta está cortada y el fondo se colaría dentro.
  const floor = boxMask([[99, SIZE - 8], [756, SIZE + 8]]);
  const wall = or(or(purple, morph(morph(black, -3), 3)), floor);
  let outside = floodFromBorder(not(morph(wall, 2)));
  outside = and(morph(outside, 3), not(purple));
  const solid = largestComponent(morph(morph(not(outside), -1), 1));
  const deco = and(purple, boxMask(extras));
  return { rgb, purple, sclera, blue, skin, solid, deco };
}

/** Dilatación redonda: todo lo que queda a r px o menos de la máscara. */
function grow(m, r) {
  const out = Uint8Array.from(m), R = Math.floor(r);
  const half = Array.from({ length: 2 * R + 1 }, (_, k) => Math.floor(Math.sqrt(r * r - (k - R) ** 2)));
  for (let i = 0; i < N; i++) {
    const x = i % W, y = (i / W) | 0;
    if (!m[i] || (x > 0 && m[i - 1] && x < W - 1 && m[i + 1] && y > 0 && m[i - W] && y < H - 1 && m[i + W])) continue; // solo el borde
    for (let dy = -R; dy <= R; dy++) {
      if (y + dy < 0 || y + dy >= H) continue;
      const h = half[dy + R], row = (y + dy) * W;
      out.fill(1, row + Math.max(0, x - h), row + Math.min(W - 1, x + h) + 1);
    }
  }
  return out;
}

/** El reborde: la silueta engordada RIM_PX y con los dientecillos del contorno alisados. */
const withRim = async (m) => or(m, (await soft(grow(m, RIM_PX), 3)).map((v) => (v > 127 ? 1 : 0)));

/** El personaje sin el reborde de la lámina: se entra desde el fondo comiendo morado (y 1 px de su suavizado). */
const withoutRim = (pose) => largestComponent(not(floodFromBorder(or(not(pose.solid), morph(pose.purple, 1)))));

/** Pinta de lila lo que queda fuera de `body` (el reborde), fundido con el dibujo en la unión. */
async function paintRim(body, rgb) {
  const a = await soft(body, 0.8), out = Uint8Array.from(rgb);
  for (let i = 0; i < N; i++) {
    if (a[i] === 255) continue;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round((rgb[i * 3 + c] * a[i] + ACCENT[c] * (255 - a[i])) / 255);
  }
  return out;
}

async function layer(mask, rgb) {
  const a = await soft(mask, 0.8), out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    if (!a[i]) continue;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = rgb[i * 3 + c];
    out[i * 4 + 3] = a[i];
  }
  return out;
}

const torsoPoly = await polyMask(REGIONS.torso.map(C));
const neckSkin = await polyMask(REGIONS.neckSkin.map(C));
const neckLine = await polyMask(REGIONS.neckLine.map(C), REGIONS.neckLineR.map(C));
const gapEnd = await polyMask(REGIONS.gapEnd.map(C));
const shoulderLine = await polyMask(REGIONS.shoulderLine.map(C));

/** Cabeza: todo lo que no es camiseta, más el trozo de cuello que queda escondido detrás de ella. */
async function headLayer(pose, rgb) {
  const [[x0, y0], [x1, y1]] = REGIONS.skinSample.map(C), ids = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) ids.push(idx(x, y));
  const skin = medianColor(pose.rgb, ids), out = await paintRim(pose.body, rgb);
  const own = headMask(pose);
  const line = or(and(and(neckLine, torsoMask), not(own)), gapEnd), tint = await soft(neckSkin, 0.8);
  for (let i = 0; i < N; i++) {
    for (let c = 0; c < 3; c++) {
      if (line[i]) out[i * 3 + c] = 0;
      if (tint[i]) out[i * 3 + c] = Math.round((skin[c] * tint[i] + out[i * 3 + c] * (255 - tint[i])) / 255);
    }
  }
  return layer(or(or(or(await withRim(own), line), neckSkin), pose.deco), out);
}

/** Silueta de la camiseta (siempre la de la cara normal). Por debajo de `limit` la piel es el brazo, que va con ella. */
const limit = C([0, 775])[1] * W;
const shirtRegion = (pose) => and(and(pose.body, torsoPoly), pose.skin.map((v, i) => (v && i < limit ? 0 : 1)));

/** Cabeza: lo que no es camiseta, más las puntas finas del pelo que se cuelan en su zona (las que no aguantan una apertura). */
const headMask = (pose) => {
  const shirt = shirtRegion(pose);
  return largestComponent(and(pose.body, not(and(shirt, or(shoulderLine, morph(morph(shirt, -4), 5))))));
};
const shirtMask = (pose) => and(shirtRegion(pose), not(headMask(pose)));

// ------------------------------------------------------------------ ojos
function convexHull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const p of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** Reduce un polígono a n puntos quitando los vértices que menos área aportan. */
function simplify(poly, n) {
  const p = poly.map((q) => [...q]);
  const area = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  while (p.length > n) {
    let bi = 0, ba = Infinity;
    for (let i = 0; i < p.length; i++) {
      const a = area(p[(i + p.length - 1) % p.length], p[i], p[(i + 1) % p.length]);
      if (a < ba) { ba = a; bi = i; }
    }
    p.splice(bi, 1);
  }
  return p;
}


/** px de las capas exportadas → px de lienzo (para la config de la web) */
const toCanvas = (v) => Math.round((v / K) * 10) / 10;

/** Centro de la elipse de radios rx, ry cuyo borde mejor pasa por los puntos (búsqueda que va afinando el paso). */
function fitCenter(pts, rx, ry) {
  const err = (cx, cy) => pts.reduce((a, [x, y]) => a + ((Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry)) ** 2, 0) / pts.length;
  // se empieza arriba a la izquierda de los puntos: lo que se ve del iris es su borde de abajo a la derecha
  let cx = Math.max(...pts.map((p) => p[0])) - rx, cy = Math.max(...pts.map((p) => p[1])) - ry, best = err(cx, cy);
  for (let step = 16; step > 0.05; ) {
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const e = err(cx + dx * step, cy + dy * step);
      if (e < best) { best = e; cx += dx * step; cy += dy * step; moved = true; break; }
    }
    if (!moved) step /= 2;
  }
  return { cx, cy, rx, ry, error: Math.sqrt(best) };
}

/**
 * Un ojo de una cara: deja en `rgbOut` el blanco limpio (sin iris, con la sombra del párpado de lado a lado), guarda el
 * iris como imagen aparte y devuelve el párpado y el recorrido del iris.
 */
async function buildEye(pose, rgbOut, name, file, boxSrc, pupil) {
  const box = boxMask(boxSrc);
  const eyeish = and(box, or(pose.sclera, pose.blue));
  // la línea negra del iris separa blanco y azul: se agrupan con una dilatación antes de elegir la mancha
  const open = and(eyeish, largestComponent(morph(eyeish, Math.round(5 * U))));
  const iris = largestComponent(and(open, pose.blue));
  const pts = [], bluePts = [], blueIds = [], whiteIds = [], shadeIds = [];
  for (let i = 0; i < N; i++) if (open[i]) {
    const p = [i % W, (i / W) | 0];
    pts.push(p);
    if (iris[i]) { bluePts.push([...p]); blueIds.push(i); }
    else if (pose.sclera[i]) (pose.rgb[i * 3] > 215 ? whiteIds : shadeIds).push(i);
  }
  const hull = convexHull(pts), hullMask = await polyMask(hull);
  pose.solid = or(pose.solid, hullMask);

  // párpado de arriba: el lado más largo de la abertura que queda en la parte superior (es una línea recta)
  const midY = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const top = pts.reduce((m, [x, y]) => (y < (m.get(x) ?? 1e9) ? m.set(x, y) : m), new Map());
  const xs = [...top.keys()].sort((a, b) => a - b), n = xs.length;
  const line = xs.slice(Math.round(n * 0.08), Math.round(n * 0.92)).map((x) => [x, top.get(x)]).filter(([, y]) => y < midY);
  const lx = line.reduce((a, p) => a + p[0], 0) / line.length, ly = line.reduce((a, p) => a + p[1], 0) / line.length;
  const slope = line.reduce((a, p) => a + (p[0] - lx) * (p[1] - ly), 0) / line.reduce((a, p) => a + (p[0] - lx) ** 2, 0);
  const lidDist = (x, y) => (y - ly - slope * (x - lx)) / Math.hypot(1, slope); // px por debajo del párpado

  // blanco del ojo limpio
  const white = medianColor(pose.rgb, whiteIds), shade = medianColor(pose.rgb, shadeIds);
  const erase = await soft(hullMask, 0.7);
  for (let i = 0; i < N; i++) if (erase[i]) {
    const t = clamp01(EYE.shade * U - lidDist(i % W, (i / W) | 0) + 0.5);
    for (let c = 0; c < 3; c++) rgbOut[i * 3 + c] = Math.round(((white[c] * (1 - t) + shade[c] * t) * erase[i] + rgbOut[i * 3 + c] * (255 - erase[i])) / 255);
  }

  // iris: se busca la elipse que sigue el borde del azul que da al blanco (el resto está cortado por los párpados)
  const ih = convexHull(bluePts), edge = [];
  const inner = morph(hullMask, -Math.round(5 * U));
  for (let k = 0; k < ih.length; k++) {
    const a = ih[k], b = ih[(k + 1) % ih.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < len; s++) {
      const p = [a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len];
      if (inner[idx(Math.round(p[0]), Math.round(p[1]))] && lidDist(...p) > 4 * U) edge.push(p);
    }
  }
  const hx0 = Math.min(...hull.map((p) => p[0])), hx1 = Math.max(...hull.map((p) => p[0]));
  const el = fitCenter(edge, (hx1 - hx0) * EYE.irisW, EYE.irisH * U), color = IRIS_COLOR, rim = EYE.rim * U;
  const RX = el.rx + rim, RY = el.ry + rim, sprite = new Uint8Array(N * 4);
  /** px por dentro (>0) de la elipse */
  const depth = (x, y, rx, ry, cy = el.cy) => { const d = Math.hypot((x - el.cx) / rx, (y - cy) / ry); return (1 - d) * Math.min(rx, ry); };
  // la pupila va en el centro del iris, pero nunca tan arriba que se la coma el párpado: asoma al menos 3/4
  // en el ojo estrecho se acorta: con la proporción del iris parecería una rendija de gato
  const pupilRX = el.rx * pupil, pupilRY = Math.min(el.ry * pupil, pupilRX * 1.25);
  const pupilY = Math.max(el.cy, ly + slope * (el.cx - lx) + pupilRY * 0.5);
  for (let y = Math.floor(el.cy - RY - 2); y <= el.cy + RY + 2; y++) for (let x = Math.floor(el.cx - RX - 2); x <= el.cx + RX + 2; x++) {
    const a = clamp01(depth(x, y, RX, RY) + 0.5), t = clamp01(depth(x, y, el.rx, el.ry) + 0.5), o = idx(x, y) * 4;
    if (!a) continue;
    const p = pupil ? clamp01(depth(x, y, pupilRX, pupilRY, pupilY) + 0.5) : 0;
    for (let c = 0; c < 3; c++) sprite[o + c] = Math.round(color[c] * t * (1 - p));
    sprite[o + 3] = Math.round(a * 255);
  }
  await toWebp(sprite, file);

  // Recorrido: con la mirada en EYE.rest el iris está justo donde lo dibujaste; mirando del todo a la derecha, medio
  // metido en el rabillo. Proporcional a cada ojo, para que los dos miren al mismo sitio y no bizquee.
  const m = (hx1 - 0.6 * el.rx - el.cx) / (1 - EYE.rest);
  const cxy = [pts.reduce((a, p) => a + p[0], 0) / pts.length, midY], grow = 3; // el recorte, un pelo mayor que el blanco
  const lid = simplify(hull, 30).map(([x, y]) => { const d = Math.hypot(x - cxy[0], y - cxy[1]); return [x + ((x - cxy[0]) / d) * grow, y + ((y - cxy[1]) / d) * grow]; });
  console.log(file, "elipse", [el.cx, el.cy, el.rx, el.ry].map(toCanvas), "error (px)", el.error.toFixed(1));
  return {
    id: name, file, hull: lid,
    data: { range: [toCanvas(m * (-1 - EYE.rest)), toCanvas(m * (1 - EYE.rest))], travelY: toCanvas(el.ry * 0.17), slope: Math.round(slope * 1000) / 1000, lid: lid.map((p) => p.map(toCanvas)) },
  };
}

// ------------------------------------------------------------------ pendientes: el colgante sale a su propia capa
/** Silueta del colgante dentro de su caja: lo metálico (gris) más la línea negra que lo rodea. */
function earringMask(pose, [[x0, y0], [x1, y1]]) {
  const metal = new Uint8Array(N), dark = new Uint8Array(N), box = new Uint8Array(N);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, y), r = pose.rgb[i * 3], g = pose.rgb[i * 3 + 1], b = pose.rgb[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    box[i] = 1;
    // metal = gris neutro (el pelo de alrededor es marrón muy oscuro y el fondo morado: los dos tienen más color)
    if (mx >= 36 && mx - mn <= 10 + 0.04 * mx) metal[i] = 1;
    else if (mx < 58) dark[i] = mx < 9 ? 2 : 1; // 2 = negro de línea; 1 = oscuro (suavizado del borde, pelo en sombra)
  }
  // Línea negra del colgante: lo negro pegado al metal. Hacia abajo se busca más lejos, porque el contorno del pincho
  // es muy inclinado y acaba en una punta larga.
  const near = morph(metal, 2), line = morph(metal, EAR_LINE_PX), below = new Uint8Array(N);
  for (let x = x0; x <= x1; x++) for (let y = y0, left = 0; y <= y1; y++) {
    const i = idx(x, y);
    left = metal[i] ? EAR_LINE_PX * 4 : left - 1;
    if (left > 0) below[i] = 1;
  }
  const m = metal.map((v, i) => (v || (dark[i] && near[i]) || (dark[i] === 2 && (line[i] || below[i])) ? 1 : 0));
  // eslabón, anilla y pincho son manchas grises separadas por línea negra: esa línea las une en una sola pieza
  const [lx, ly] = C([LINK.x, 0]).map((v, k) => (k ? y0 + LINK.h * U : v));
  for (let i = 0; i < N; i++) if (((i / W) | 0) < ly && Math.abs((i % W) - lx) > LINK.half * U) box[i] = 0;
  return largestComponent(and(fillHoles(largestComponent(m)), box));
}

/**
 * Borra de la cabeza lo que hay en `hole` y pinta lo que quedaba detrás: cada fila se rellena fundiendo el
 * color de justo fuera del hueco por la izquierda con el de la derecha. También decide si ahí detrás hay cabeza o fondo.
 */
function inpaint(pose, rgbOut, hole) {
  const M = 3; // se copia de un poco más allá del borde, para no arrastrar el suavizado de la línea
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!hole[idx(x, y)]) continue;
      const a = x;
      while (x < W - 1 && hole[idx(x + 1, y)]) x++;
      let sl = Math.max(0, a - 1 - M), sr = Math.min(W - 1, x + 1 + M);
      while (sl < a - 1 && hole[idx(sl, y)]) sl++;
      while (sr > x + 1 && hole[idx(sr, y)]) sr--;
      // si a un lado hay pelo y al otro fondo, detrás del colgante sigue el pelo: manda el lado que es cabeza
      const hl = pose.solid[idx(sl, y)], hr = pose.solid[idx(sr, y)];
      for (let q = a; q <= x; q++) {
        const i = idx(q, y), s = idx(hl !== hr ? (hl ? sl : sr) : q - a <= x - q ? sl : sr, y);
        const t = (q - a + 1) / (x - a + 2), l = idx(sl, y), z = idx(sr, y);
        for (let c = 0; c < 3; c++) rgbOut[i * 3 + c] = hl === hr ? Math.round(rgbOut[l * 3 + c] * (1 - t) + rgbOut[z * 3 + c] * t) : rgbOut[s * 3 + c];
        pose.solid[i] = pose.solid[s];
        pose.purple[i] = pose.purple[s];
      }
    }
  }
  // el relleno por filas deja rayas horizontales: se suavizan en vertical (solo dentro del hueco)
  const R = 4, src = Uint8Array.from(rgbOut);
  for (let i = 0; i < N; i++) {
    if (!hole[i]) continue;
    const sum = [0, 0, 0];
    let n = 0;
    for (let j = i - R * W; j <= i + R * W; j += W) {
      if (j < 0 || j >= N || !hole[j] || pose.solid[j] !== pose.solid[i]) continue;
      for (let c = 0; c < 3; c++) sum[c] += src[j * 3 + c];
      n++;
    }
    for (let c = 0; c < 3; c++) rgbOut[i * 3 + c] = Math.round(sum[c] / n);
  }
}

// ------------------------------------------------------------------ piercing de la nariz
/** Pinta el aro sobre la cara (y debajo, si se pasa, la aleta de la nariz). */
async function noseRing(rgb, [x, y], r, wing) {
  const at = (deg) => [x + r * Math.cos((deg * Math.PI) / 180), y + r * Math.sin((deg * Math.PI) / 180)].map((v) => v.toFixed(2)).join(" ");
  // arco en el sentido de las agujas del reloj, de a a b grados (0 = derecha, 90 = abajo)
  const arc = (a, b, color, width) => `<path d="M${at(a)} A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${at(b)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
  const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g transform="scale(${K}) translate(${PLACE.x} ${PLACE.y}) scale(${SCALE})">${body}</g></svg>`);
  const ring = svg(arc(60, 270, "#000", 5.6) + arc(60, 270, "#9a989a", 2.7) + arc(115, 190, "#fff", 1.5));
  // "darken": la sombra no tapa la línea de la nariz, que es más oscura
  const shade = wing ? [{ input: svg(`<path d="${wing.path}" fill="${wing.color}"/>`), blend: "darken" }] : [];
  return new Uint8Array(await sharp(Buffer.from(rgb), { raw: { width: W, height: H, channels: 3 } }).composite([...shade, { input: ring }]).removeAlpha().raw().toBuffer());
}

// ------------------------------------------------------------------ main
mkdirSync(OUT, { recursive: true });

const poses = {}, eyes = {}, rgbs = {};
for (const [pose, cfg] of Object.entries(POSES)) {
  poses[pose] = await buildPose(cfg);
  rgbs[pose] = Uint8Array.from(poses[pose].rgb);
  eyes[pose] = [];
  for (const [name, box] of Object.entries(REGIONS.eyes)) eyes[pose].push(await buildEye(poses[pose], rgbs[pose], name, `${name}${pose === "angry" ? "-angry" : ""}.webp`, box, PUPIL[pose]));
}
writeFileSync(EYES_JSON, JSON.stringify(Object.fromEntries(Object.entries(eyes).map(([p, list]) => [p, Object.fromEntries(list.map((e) => [e.id, e.data]))])), null, 2) + "\n");

// ---- pendiente: el colgante se recorta a su propia imagen y en las dos cabezas se pinta lo que tapaba
const earrings = {}, earringLayers = [];
for (const [name, boxSrc] of Object.entries(REGIONS.earrings)) {
  const box = boxSrc.map(C), cut = box[0][1];
  const mask = earringMask(poses.calm, box), alpha = await soft(mask, 0.8);
  let x0 = W, x1 = 0, y0 = H, y1 = 0, px = 0, pn = 0;
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const x = i % W, y = (i / W) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    if (y - cut < 3) { px += x; pn++; } // punto de giro: el centro del eslabón en la línea de corte
  }
  if (!pn) throw new Error(`No encuentro el pendiente ${name}: revisa REGIONS.earrings`);
  const pad = 3;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, full = Buffer.alloc(N * 4);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, y);
    for (let c = 0; c < 3; c++) full[i * 4 + c] = poses.calm.rgb[i * 3 + c];
    full[i * 4 + 3] = alpha[i];
  }
  await sharp(full, raw4).extract({ left: x0, top: y0, width: bw, height: bh }).webp({ quality: 95, effort: 6 }).toFile(path.join(OUT, `${name}.webp`));
  earringLayers.push({ input: await sharp(full, raw4).png().toBuffer() });
  earrings[name] = { box: [x0, y0, bw, bh].map(toCanvas), pivot: [px / pn, cut].map(toCanvas) };

  for (const p of Object.keys(POSES)) {
    // hueco un pelín más ancho que el colgante; empieza 2 px bajo el corte para que no se note la unión
    const hole = morph(p === "calm" ? mask : or(mask, earringMask(poses[p], box)), 2);
    for (let i = 0; i < (cut + 2) * W; i++) hole[i] = 0;
    inpaint(poses[p], rgbs[p], hole);
  }
}
writeFileSync(EARRINGS_JSON, JSON.stringify(earrings, null, 2) + "\n");

if (NOSE_RING) for (const p of Object.keys(POSES)) rgbs[p] = await noseRing(rgbs[p], NOSE_RING[p], NOSE_RING.r, p === "calm" ? NOSE_WING : null);
for (const p of Object.values(poses)) p.body = withoutRim(p);
const torsoMask = shirtMask(poses.calm);
await toWebp(await headLayer(poses.calm, rgbs.calm), "head.webp");
await toWebp(await headLayer(poses.angry, rgbs.angry), "head-angry.webp");
// el borde del escote trae mezclado algo de piel: se deja en negro para que no asome un hilo naranja al girar
const collar = morph(poses.calm.skin.map((v, i) => (v && i < limit ? 1 : 0)), 4);
await toWebp(await layer(torsoMask, poses.calm.rgb.map((v, i) => (collar[(i / 3) | 0] ? 0 : v))), "torso.webp");
// su reborde va en otra capa, DETRÁS de la cabeza: así las puntas del pelo siempre le caen por encima
await toWebp(await layer(and(await withRim(torsoMask), not(morph(neckSkin, 8))), new Uint8Array(N * 3).map((_, i) => ACCENT[i % 3])), "torso-rim.webp");
console.log("Capas generadas en", OUT);

// ---- avatar fijo (cabeza + iris en su sitio + pendiente + camiseta): se usa en la sección de contacto
const L = (n) => ({ input: path.join(OUT, n) });
const irisLayers = {};
for (const [p, list] of Object.entries(eyes)) {
  irisLayers[p] = [];
  for (const e of list) {
    const clip = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><polygon points="${e.hull.map((q) => q.join(",")).join(" ")}" fill="#fff"/></svg>`;
    irisLayers[p].push({ input: await sharp(path.join(OUT, e.file)).composite([{ input: Buffer.from(clip), blend: "dest-in" }]).png().toBuffer() });
  }
}
const stack = (p) => [L("torso-rim.webp"), L(p === "calm" ? "head.webp" : "head-angry.webp"), ...irisLayers[p], ...earringLayers, L("torso.webp")];
{
  const full = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(stack("calm")).png().toBuffer();
  const [x0, y0] = C([40, 0]), [x1] = C([800, 0]);
  const info = await sharp(full).extract({ left: x0, top: y0, width: x1 - x0, height: H - y0 }).resize({ width: 640 }).webp({ quality: 92, effort: 6 }).toFile(path.join(ROOT, "public", "avatar-static.webp"));
  console.log("avatar-static.webp", info.width, "x", info.height, "(width/height de la imagen en Contact.astro)");
}

// ---- vistas previas de depuración
if (DEBUG) {
  mkdirSync(DEBUG, { recursive: true });
  const base = (bg = "#131013") => sharp({ create: { width: W, height: H, channels: 3, background: bg } });
  const panel = { input: await sharp(path.join(OUT, "panel.webp")).resize(W, H, { fit: "fill" }).png().toBuffer() };
  await base().composite([panel, ...stack("calm")]).png().toFile(path.join(DEBUG, "preview.png"));
  await base().composite([panel, ...stack("angry")]).png().toFile(path.join(DEBUG, "preview-angry.png"));
  await base("#0f0").composite([L("head.webp")]).png().toFile(path.join(DEBUG, "head-on-green.png"));
  await base("#0f0").composite([L("head-angry.webp")]).png().toFile(path.join(DEBUG, "head-angry-on-green.png"));
  await base("#0f0").composite([L("torso.webp"), ...earringLayers]).png().toFile(path.join(DEBUG, "torso-on-green.png"));
  console.log("Vista previa en", DEBUG);
}
