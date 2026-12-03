#!/usr/bin/env node
/**
 * Genera las capas del avatar a partir de:
 *   avatar-calm.png        cara normal
 *   avatar-angry.png       misma pose, cara enfadada (se muestra unos segundos al hacer clic en el avatar)
 *   avatar-eyes-sheet.png  lámina de ojos: de aquí sale SOLO el iris (los párpados y pestañas son los del dibujo base)
 * NO toca panel.webp (el panel morado sale de scripts/make_panel.mjs).
 *
 *   node scripts/make_avatar_layers.mjs [carpeta-debug]
 *
 * Salida en public/layers/: head.webp, head-angry.webp, torso.webp, iris-l.webp, iris-r.webp, earring-l.webp,
 * earring-r.webp (los colgantes de los pendientes, recortados a su tamaño: se balancean aparte de la cabeza);
 * public/avatar-static.webp (el avatar entero en una imagen fija, para la sección de contacto);
 * src/config/avatar-eyes.json (párpados y recorrido de los iris) y src/config/avatar-earrings.json (sitio y punto de
 * giro de cada colgante). Los dos JSON los lee src/config/layers.ts.
 *
 * Cómo recorta: el fondo de la ilustración es morado / azul marino y el personaje (pelo, piel, línea negra) no, así
 * que se "inunda" el fondo desde el borde. El reborde morado del dibujo se conserva (lo morado pegado a la silueta).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = { calm: path.join(ROOT, "avatar-calm.png"), angry: path.join(ROOT, "avatar-angry.png"), eyes: path.join(ROOT, "avatar-eyes-sheet.png") };
const DEBUG = process.argv[2] ? path.resolve(process.argv[2]) : null;
const OUT = path.join(ROOT, "public", "layers");
const EYES_JSON = path.join(ROOT, "src", "config", "avatar-eyes.json");
const EARRINGS_JSON = path.join(ROOT, "src", "config", "avatar-earrings.json");

const CANVAS = { w: 1672, h: 941 }; // lienzo lógico de la web (src/config/layers.ts)
/** Las capas se exportan K veces más grandes que el lienzo para que no se vean blandas en pantallas grandes. */
const K = 1.4;
const W = Math.round(CANVAS.w * K), H = Math.round(CANVAS.h * K), N = W * H;
const SCALE = 0.71; // px de ilustración → px de lienzo
const PLACE = { x: 686, y: 50 }; // dónde cae el (0,0) de la ilustración en el lienzo
const BAND_PX = Math.round(14 * K); // grosor máximo del reborde morado que se conserva
const FEATHER_PX = Math.round(12 * K); // difuminado del corte cabeza/cuello
const EAR_LINE_PX = Math.round(4 * K); // grosor de la línea negra que rodea el metal de los pendientes

// Regiones en px de la ILUSTRACIÓN (1254x1254), válidas para las dos caras. Generosas: el color afina el borde.
const REGIONS = {
  // todo lo que queda por encima de la línea del cuello de la camiseta
  head: [[-50, -50], [1300, -50], [1300, 978], [870, 978], [850, 988], [805, 1008], [770, 1026], [700, 1052], [600, 1097], [520, 1126], [440, 1133], [400, 1112], [385, 1100], [372, 1062], [300, 1060], [-50, 1060]],
  // por arriba solo sube ~45 px sobre la línea del cuello: lo justo para tapar el difuminado de la cabeza sin que
  // asome un "doble" del cuello o del pelo por detrás al girarla
  torso: [[60, 1254], [185, 1140], [330, 1085], [372, 1052], [400, 1058], [440, 1080], [520, 1073], [600, 1045], [700, 1000], [770, 975], [810, 962], [860, 975], [1000, 980], [1150, 984], [1180, 1000], [1254, 1105], [1254, 1254]],
  // prolongación plana de la camiseta más allá del borde derecho/inferior de la ilustración
  torsoExt: [[1250, 1136], [1335, 1262], [60, 1262], [60, 1250], [1250, 1250]],
  shirtSample: [[600, 1180], [1000, 1240]],
  eyes: { "iris-l": [[535, 425], [725, 520]], "iris-r": [[785, 490], [935, 580]] },
  // colgante de cada pendiente (eslabón + pincho, lo que cuelga del aro). El borde de ARRIBA de la caja es la línea de
  // corte, justo bajo el aro: de ahí cuelga y sobre ese punto se balancea. El aro se queda en la cabeza.
  earrings: { "earring-l": [[350, 692], [410, 800]], "earring-r": [[846, 757], [898, 866]] },
};

/** Iris: de qué par de la lámina de ojos se copia (columna, fila; desde 0) y la rejilla de la lámina en px. */
const IRIS = {
  frame: [0, 0],
  size: 0.9, // tamaño del iris respecto al del dibujo base
  cols: [[68, 462], [578, 952], [1087, 1465]],
  rows: [[36, 156], [203, 318], [366, 474], [524, 636], [686, 793], [839, 960]],
};

/** px de ilustración → px de las capas exportadas */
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

const toWebp = (rgba, name) =>
  sharp(Buffer.from(rgba), { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 95, effort: 6 }).toFile(path.join(OUT, name));

// ------------------------------------------------------------------ una ilustración: cargar, clasificar y separar
async function buildPose(file) {
  const meta = await sharp(file).metadata();
  const sw = Math.round(meta.width * SCALE * K), sh = Math.round(meta.height * SCALE * K);
  const [ox, oy] = C([0, 0]);
  const scaled = sharp(file).removeAlpha().resize(sw, sh, { kernel: "lanczos3" });
  const place = async (img) =>
    new Uint8Array(
      await sharp({ create: { width: W, height: H, channels: 3, background: "#000" } })
        .composite([{ input: await img.png().toBuffer(), left: ox, top: oy }])
        .removeAlpha()
        .raw()
        .toBuffer(),
    );
  const cls = await place(scaled.clone().blur(0.7)); // para clasificar (menos ruido)
  const rgb = await place(scaled.clone()); // para pintar
  const seam = Math.min(H, oy + sh), right = Math.min(W, ox + sw); // más allá de aquí ya no hay ilustración

  const inImg = new Uint8Array(N);
  for (let y = oy; y < seam; y++) for (let x = ox; x < right; x++) inImg[idx(x, y)] = 1;

  // --- clasificación por color
  const purple = new Uint8Array(N), bgLike = new Uint8Array(N), sclera = new Uint8Array(N), blue = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!inImg[i]) { bgLike[i] = 1; continue; }
    const r = cls[i * 3], g = cls[i * 3 + 1], b = cls[i * 3 + 2];
    const isBlue = b > r + 25 && g > r + 10;
    const isPurple = b - r > 30 && g < 0.75 * b && !isBlue;
    const isNavy = b - r >= 3 && b >= 22 && r < 45 && g < 40;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    purple[i] = isPurple ? 1 : 0;
    bgLike[i] = isPurple || isNavy ? 1 : 0;
    blue[i] = isBlue ? 1 : 0;
    sclera[i] = mn > 120 && mx - mn < 45 ? 1 : 0;
  }

  // --- cabeza: lo que el fondo no alcanza desde el borde, dentro del polígono
  const headPoly = await polyMask(REGIONS.head.map(C));
  let head = and(not(floodFromBorder(bgLike)), headPoly);
  head = morph(morph(head, -2), 2); // quita hilos sueltos
  head = fillHoles(largestComponent(head));
  head = and(head, not(morph(purple, 1))); // huecos morados entre mechones
  head = largestComponent(morph(morph(head, -1), 1));

  // --- torso: polígono sin lo morado (la erosión + componente mayor descarta el fondo de más allá del contorno)
  const torsoImg = morph(largestComponent(morph(and(and(await polyMask(REGIONS.torso.map(C)), inImg), not(morph(purple, 2))), -3)), 3);
  const torso = or(torsoImg, await polyMask(REGIONS.torsoExt.map(C)));
  const [[sx0, sy0], [sx1, sy1]] = REGIONS.shirtSample.map(C);
  const ids = [];
  for (let y = sy0; y < Math.min(sy1, seam - 2); y += 2) for (let x = sx0; x < sx1; x += 2) ids.push(idx(x, y));
  const shirt = medianColor(rgb, ids);

  // difuminado del corte cabeza/cuello: el polígono, encogido y desenfocado
  const feather = await soft(morph(headPoly, -FEATHER_PX), FEATHER_PX / 2);

  return { rgb, inImg, purple, sclera, blue, head, torsoImg, torso, shirt, seam, right, feather };
}

/** Cercanía (0..1) al final de la ilustración por abajo o por la derecha: ahí todo se funde para no dejar un corte seco. */
const edgeFade = (pose, i, px) => Math.min(clamp01((pose.seam - ((i / W) | 0)) / px), clamp01((pose.right - (i % W)) / px));

/** RGBA de una silueta + su reborde morado original. `fade` (0..255 por píxel) atenúa el alfa. */
async function layer(pose, solid, color, fade) {
  // dilatación redonda (desenfoque + umbral): donde detrás hay panel morado, el reborde sigue la silueta sin escalones
  const near = (await soft(solid, BAND_PX / 2)).map((v) => (v > 6 ? 1 : 0));
  const band = and(and(pose.purple, near), pose.inImg);
  const a = await soft(or(solid, band), 0.8);
  const core = morph(solid, 1);
  const out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    if (!a[i]) continue;
    const bandFade = core[i] ? 1 : edgeFade(pose, i, 60 * K);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = color(i, c);
    out[i * 4 + 3] = Math.round(a[i] * bandFade * (fade ? fade[i] / 255 : 1));
  }
  return out;
}

const headLayer = (pose, rgb) => layer(pose, pose.head, (i, c) => rgb[i * 3 + c], pose.feather);

const torsoLayer = (pose) =>
  layer(pose, pose.torso, (i, c) => {
    if (!pose.inImg[i]) return pose.shirt[c];
    if (!pose.torsoImg[i]) return pose.purple[i] ? pose.rgb[i * 3 + c] : pose.shirt[c];
    const t = edgeFade(pose, i, 24 * K); // funde la imagen con el color plano cerca del corte
    return Math.round(pose.rgb[i * 3 + c] * t + pose.shirt[c] * (1 - t));
  });

// ------------------------------------------------------------------ ojos: los del dibujo base + el iris de la lámina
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

/** Deja el ojo en blanco liso (borra el iris, los brillos y la sombra dibujados) para que el iris móvil se deslice limpio. */
async function eraseIris(pose, rgbOut, hullMask) {
  const lum = (i) => pose.rgb[i * 3] + pose.rgb[i * 3 + 1] + pose.rgb[i * 3 + 2];
  const whites = [];
  for (let i = 0; i < N; i++) if (hullMask[i] && pose.sclera[i] && !pose.blue[i]) whites.push(i);
  const bright = whites.filter((i) => lum(i) > 540);
  const white = medianColor(pose.rgb, bright.length ? bright : whites);
  const erase = await soft(morph(hullMask, 1), 0.7);
  for (let i = 0; i < N; i++) if (erase[i]) for (let c = 0; c < 3; c++) rgbOut[i * 3 + c] = Math.round((white[c] * erase[i] + rgbOut[i * 3 + c] * (255 - erase[i])) / 255);
}

/**
 * Iris de la lámina de ojos, listo para pegar: la parte visible del iris dibujado (dentro de `hull`), el círculo al que
 * pertenece (cx, cy, r) y su pupila. En la lámina el párpado tapa la parte de arriba; esa parte se completa al pintar.
 */
async function sheetIris(file, [x0, y0, x1, y1]) {
  const { data: d, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const px = (x, y) => { const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const isBlue = ([r, g, b, a]) => a > 128 && b > r + 25 && g > r + 10;
  const isDark = ([r, g, b, a]) => a > 128 && Math.max(r, g, b) < 45;
  const blues = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (isBlue(px(x, y))) blues.push([x, y]);
  if (!blues.length) throw new Error("No encuentro el iris en la lámina de ojos");
  const hull = convexHull(blues.map((p) => [...p]));
  const bx0 = Math.min(...blues.map((p) => p[0])), bx1 = Math.max(...blues.map((p) => p[0])), by1 = Math.max(...blues.map((p) => p[1]));
  const r = (bx1 - bx0 + 1) / 2, cx = (bx0 + bx1) / 2, cy = by1 - r; // el borde inferior del iris se ve entero
  /** ¿Cuánto (px) queda el punto por dentro del polígono convexo? Negativo = fuera. */
  const inside = (x, y) => {
    let m = Infinity;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      m = Math.min(m, ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / len);
    }
    return m;
  };
  // pupila: lo negro dentro de la parte visible. Se ve entera por abajo; por arriba la corta el párpado.
  let p0 = Infinity, p1 = -Infinity, pb = -Infinity;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (isDark(px(x, y)) && inside(x, y) > 2) { p0 = Math.min(p0, x); p1 = Math.max(p1, x); pb = Math.max(pb, y); }
  const pr = (p1 - p0 + 1) / 2, pcx = (p0 + p1) / 2;
  // borde del párpado sobre la pupila: la primera fila del iris visible en esa columna
  let lidY = y0;
  while (lidY < y1 && inside(pcx, lidY) <= 0) lidY++;
  const lum = (c) => c[0] + c[1] + c[2];
  const cols = blues.map(([x, y]) => px(x, y)).sort((a, b) => lum(a) - lum(b));
  const dark = cols[Math.floor(cols.length * 0.15)].slice(0, 3); // azul oscuro del dibujo: relleno de la parte tapada
  /** Color de la lámina en (x, y) con interpolación bilineal + cuánto pertenece a la parte visible del iris (0..1). */
  const sample = (x, y) => {
    const fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy;
    const c = [0, 0, 0];
    for (const [ox, oy, wg] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
      const qx = Math.min(w - 1, fx + ox), qy = Math.min(info.height - 1, fy + oy);
      let q = px(qx, qy);
      if (isDark(q) && Math.abs(qx - pcx) <= pr + 2 && inside(qx, qy) > 0) q = px(Math.round(pcx - pr - 4), qy); // pupila en "U" fuera
      for (let k = 0; k < 3; k++) c[k] += q[k] * wg;
    }
    return { c, vis: clamp01(inside(x, y) - 0.5) };
  };
  /** Distancia (px de lámina, >0 dentro) a la pupila redonda: apoyada donde acababa la del dibujo. */
  const rp = Math.max(pr * 1.1, r * 0.3);
  const pupilDist = (x, y) => rp - Math.hypot(x - pcx, y - (pb - rp));
  return { cx, cy, r, lidY, pupilX: pcx, pupilDist, dark, sample };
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
    else if (mx < 58) dark[i] = mx < 21 ? 2 : 1; // 2 = negro de línea; 1 = oscuro (suavizado del borde, pelo en sombra)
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
  return and(fillHoles(largestComponent(m)), box);
}

/**
 * Borra de la cabeza lo que hay en `hole` y pinta lo que quedaba detrás: cada fila se rellena con el color de justo
 * fuera del hueco (mitad desde la izquierda, mitad desde la derecha). También decide si ahí detrás hay cabeza o fondo.
 */
function inpaint(pose, rgbOut, hole) {
  const M = 2; // se copia de un poco más allá del borde, para no arrastrar el suavizado de la línea
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!hole[idx(x, y)]) continue;
      const a = x;
      while (x < W - 1 && hole[idx(x + 1, y)]) x++;
      let sl = Math.max(0, a - 1 - M), sr = Math.min(W - 1, x + 1 + M);
      while (sl < a - 1 && hole[idx(sl, y)]) sl++;
      while (sr > x + 1 && hole[idx(sr, y)]) sr--;
      // si a un lado hay pelo y al otro fondo, detrás del colgante sigue el pelo: manda el lado que es cabeza
      const hl = pose.head[idx(sl, y)], hr = pose.head[idx(sr, y)];
      for (let q = a; q <= x; q++) {
        const i = idx(q, y), s = idx(hl !== hr ? (hl ? sl : sr) : q - a <= x - q ? sl : sr, y);
        for (let c = 0; c < 3; c++) rgbOut[i * 3 + c] = rgbOut[s * 3 + c];
        pose.head[i] = pose.head[s];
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
      if (j < 0 || j >= N || !hole[j] || pose.head[j] !== pose.head[i]) continue;
      for (let c = 0; c < 3; c++) sum[c] += src[j * 3 + c];
      n++;
    }
    for (let c = 0; c < 3; c++) rgbOut[i * 3 + c] = Math.round(sum[c] / n);
  }
}

// ------------------------------------------------------------------ main
mkdirSync(OUT, { recursive: true });

// ---- cara normal: de aquí salen también el torso, los párpados y los iris
const calm = await buildPose(SRC.calm);
const calmRgb = Uint8Array.from(calm.rgb);
const eyes = [], hullMasks = [];
for (const [e, [name, boxSrc]] of Object.entries(REGIONS.eyes).entries()) {
  const [[bx0, by0], [bx1, by1]] = boxSrc.map(C);
  const box = new Uint8Array(N);
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) box[idx(x, y)] = 1;
  // blanco + iris; la línea negra del iris los separa, así que se agrupan con una dilatación antes de elegir la mancha
  const eyeish = and(box, or(calm.sclera, calm.blue));
  const open = and(eyeish, largestComponent(morph(eyeish, 4)));
  const iris = largestComponent(and(open, calm.blue));
  const pts = [];
  let x0 = W, x1 = 0, y1 = 0;
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    const i = idx(x, y);
    if (open[i]) pts.push([x, y]);
    if (iris[i]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  const hull = convexHull(pts);
  const hullMask = await polyMask(hull);
  hullMasks.push(hullMask);
  calm.head = or(calm.head, morph(hullMask, 2)); // la abertura del ojo siempre forma parte de la cabeza
  await eraseIris(calm, calmRgb, hullMask);

  // tamaño y sitio del iris en este ojo (el del dibujo base)
  // algo más pequeño que el iris del dibujo base, para que entre los párpados quepa el iris de la lámina con su pupila
  const R = Math.round(((x1 - x0 + 1) / 2 + 2) * IRIS.size);
  const cx = Math.round((x0 + x1) / 2);
  // párpado de arriba en la columna del iris: de ahí cuelga el iris, igual que en la lámina
  const lidTop = Math.min(...pts.filter((p) => Math.abs(p[0] - cx) <= 2).map((p) => p[1]));
  // inclinación del ojo (eje largo de la abertura): el iris se desliza paralelo a los párpados
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxx = 0, sxy = 0;
  for (const p of pts) { sxx += (p[0] - mx) ** 2; sxy += (p[0] - mx) * (p[1] - my); }
  const slope = Math.round((sxy / sxx) * 1000) / 1000;

  // ---- sprite: el iris de la lámina, escalado al tamaño de este ojo y colgado del párpado como en la lámina
  const [c, r] = IRIS.frame, [sx0, sx1] = IRIS.cols[c], [sy0, sy1] = IRIS.rows[r], mid = Math.round((sx0 + sx1) / 2);
  const src = await sheetIris(SRC.eyes, e === 0 ? [sx0, sy0, mid, sy1] : [mid, sy0, sx1, sy1]);
  const f = R / src.r; // px exportados por px de lámina
  const X0 = cx, Y0 = lidTop - (src.lidY - src.cy) * f; // centro del círculo del iris
  const rim = 2.2 * K, sprite = new Uint8Array(N * 4);
  for (let y = Math.floor(Y0 - R - 2); y <= Math.ceil(Y0 + R + 2); y++) for (let x = Math.floor(X0 - R - 2); x <= Math.ceil(X0 + R + 2); x++) {
    const dist = Math.hypot(x - X0, y - Y0), a = clamp01(R + 0.5 - dist);
    if (!a) continue;
    const sx = src.cx + (x - X0) / f, sy = src.cy + (y - Y0) / f;
    const s = src.sample(sx, sy);
    const inner = clamp01(R - rim + 0.5 - dist); // 0 en el aro negro, 1 dentro
    const pup = clamp01(src.pupilDist(sx, sy) * f + 0.5); // pupila completa
    const i = idx(x, y) * 4;
    for (let k = 0; k < 3; k++) {
      let v = src.dark[k] * (1 - s.vis) + s.c[k] * s.vis; // el iris del dibujo; lo que tapaba el párpado, azul oscuro
      v = v * (1 - pup) + 11 * pup; // pupila redonda
      sprite[i + k] = Math.round(11 * (1 - inner) + v * inner);
    }
    sprite[i + 3] = Math.round(a * 255);
  }
  await toWebp(sprite, `${name}.webp`);

  // Recorrido del iris como desplazamiento (px de lienzo) respecto a donde queda dibujado: de "pegado al lagrimal
  // izquierdo" a "casi en el rabillo derecho". Cada ojo tiene el suyo, proporcional a su tamaño, para que los dos
  // iris ocupen siempre la misma posición relativa dentro de su ojo (si no, bizquea).
  const hx0 = Math.min(...hull.map((p) => p[0])), hx1 = Math.max(...hull.map((p) => p[0]));
  const range = [toCanvas(hx0 + R - X0), toCanvas(hx1 - R * 0.8 - X0)];
  eyes.push({ id: name, slope, range, travelY: 4, hull: simplify(hull, 14), lid: simplify(hull, 14).map((p) => p.map(toCanvas)) });
}

// ---- pendientes: cada colgante se recorta a su propia imagen y en la cabeza se pinta lo que tapaba
const earrings = [], earringLayers = [], earringHoles = [];
for (const [name, boxSrc] of Object.entries(REGIONS.earrings)) {
  const box = boxSrc.map(C), cut = box[0][1];
  const mask = earringMask(calm, box);
  const alpha = await soft(mask, 0.8);
  let x0 = W, x1 = 0, y0 = H, y1 = 0, px = 0, pn = 0;
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const x = i % W, y = (i / W) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    if (y - cut < 3) { px += x; pn++; } // punto de giro: el centro del eslabón en la línea de corte
  }
  if (!pn) throw new Error(`No encuentro el pendiente ${name}: revisa REGIONS.earrings`);
  const pad = 3;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, sprite = Buffer.alloc(bw * bh * 4), full = Buffer.alloc(N * 4);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, y), o = ((y - y0) * bw + (x - x0)) * 4;
    for (let c = 0; c < 3; c++) sprite[o + c] = full[i * 4 + c] = calm.rgb[i * 3 + c];
    sprite[o + 3] = full[i * 4 + 3] = alpha[i];
  }
  await sharp(sprite, { raw: { width: bw, height: bh, channels: 4 } }).webp({ quality: 95, effort: 6 }).toFile(path.join(OUT, `${name}.webp`));
  earringLayers.push({ input: await sharp(full, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer() });
  earrings.push({ id: name, box: [x0, y0, bw, bh].map(toCanvas), pivot: [px / pn, cut].map(toCanvas) });

  // hueco en la cabeza: un pelín más ancho que el colgante, y empieza 2 px bajo el corte para que no se note la unión
  const hole = morph(mask, 2);
  for (let i = 0; i < (cut + 2) * W; i++) hole[i] = 0;
  earringHoles.push(hole);
  inpaint(calm, calmRgb, hole);
}
writeFileSync(EARRINGS_JSON, JSON.stringify(Object.fromEntries(earrings.map(({ id, ...e }) => [id, e])), null, 2) + "\n");

await toWebp(await headLayer(calm, calmRgb), "head.webp");
await toWebp(await torsoLayer(calm), "torso.webp");
writeFileSync(EYES_JSON, JSON.stringify(Object.fromEntries(eyes.map((e) => [e.id, { range: e.range, travelY: e.travelY, slope: e.slope, lid: e.lid }])), null, 2) + "\n");

// ---- cara enfadada: solo la cabeza (misma pose → mismos párpados, iris y torso)
const angry = await buildPose(SRC.angry);
const angryRgb = Uint8Array.from(angry.rgb);
for (const hullMask of hullMasks) {
  angry.head = or(angry.head, morph(hullMask, 2));
  await eraseIris(angry, angryRgb, hullMask);
}
for (const hole of earringHoles) inpaint(angry, angryRgb, hole); // mismos pendientes: se quitan igual
await toWebp(await headLayer(angry, angryRgb), "head-angry.webp");

console.log("Capas generadas en", OUT);
console.log(JSON.stringify(eyes.map(({ id, range, slope }) => ({ id, range, slope }))));

// ---- avatar fijo (cabeza + torso + iris en su sitio, mirando de reojo): se usa en la sección de contacto
const irisLayers = [];
{
  for (const e of eyes) {
    const clip = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><polygon points="${e.hull.map((p) => p.join(",")).join(" ")}" fill="#fff"/></svg>`;
    const maskBuf = await sharp(Buffer.from(clip)).ensureAlpha().extractChannel("alpha").raw().toBuffer();
    const spr = await sharp(path.join(OUT, `${e.id}.webp`)).ensureAlpha().raw().toBuffer();
    for (let i = 0; i < N; i++) spr[i * 4 + 3] = Math.round((spr[i * 4 + 3] * maskBuf[i]) / 255);
    irisLayers.push({ input: await sharp(spr, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer() });
  }
  const [sx0, sy0] = C([70, 0]), [sx1] = C([1254, 0]);
  const full = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: path.join(OUT, "torso.webp") }, { input: path.join(OUT, "head.webp") }, ...irisLayers, ...earringLayers])
    .png()
    .toBuffer();
  await sharp(full)
    .extract({ left: sx0, top: sy0, width: Math.min(W, sx1) - sx0, height: H - sy0 })
    .resize({ width: 640 })
    .webp({ quality: 92, effort: 6 })
    .toFile(path.join(ROOT, "public", "avatar-static.webp"));
}

// ---- vistas previas de depuración
if (DEBUG) {
  mkdirSync(DEBUG, { recursive: true });
  const base = (bg = "#131013") => sharp({ create: { width: W, height: H, channels: 3, background: bg } });
  const L = (n) => ({ input: path.join(OUT, n) });
  const panel = { input: await sharp(path.join(OUT, "panel.webp")).resize(W, H, { fit: "fill" }).png().toBuffer() };
  await base().composite([panel, L("torso.webp"), L("head.webp"), ...irisLayers, ...earringLayers]).png().toFile(path.join(DEBUG, "preview.png"));
  await base().composite([panel, L("torso.webp"), L("head-angry.webp"), ...irisLayers, ...earringLayers]).png().toFile(path.join(DEBUG, "preview-angry.png"));
  await base("#0f0").composite([L("head.webp")]).png().toFile(path.join(DEBUG, "head-no-earrings.png"));
  await base("#0f0").composite(earringLayers).png().toFile(path.join(DEBUG, "earrings-on-green.png"));
  await base("#0f0").composite([L("iris-l.webp"), L("iris-r.webp")]).png().toFile(path.join(DEBUG, "iris-on-green.png"));
  console.log("Vista previa en", DEBUG);
}
