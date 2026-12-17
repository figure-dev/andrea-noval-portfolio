#!/usr/bin/env node
/**
 * Genera public/og.jpg (1200 × 630): la imagen que enseñan LinkedIn, WhatsApp, Slack… al compartir la web.
 * Usa el avatar de la rama actual (public/avatar-static.webp), así que hay que volver a ejecutarlo si cambia el avatar.
 * Se dibuja como una página HTML y se fotografía con Chrome, para usar las mismas tipografías que la web.
 *
 *   node scripts/make_og.mjs
 *
 * Si Chrome no está en la ruta de siempre: variable de entorno CHROME con la ruta al ejecutable.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const file = (...p) => pathToFileURL(path.join(ROOT, ...p)).href;
const font = (pkg, name) => file("node_modules", "@fontsource", pkg, "files", name);
const star = (x, y, r) => `<path transform="translate(${x} ${y}) scale(${r})" d="M0-1 .16-.16 1 0 .16.16 0 1-.16.16-1 0-.16-.16Z"/>`;

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Barlow; src: url("${font("barlow-condensed", "barlow-condensed-latin-800-italic.woff2")}"); }
@font-face { font-family: Mono; src: url("${font("jetbrains-mono", "jetbrains-mono-latin-500-normal.woff2")}"); }
* { margin: 0; box-sizing: border-box; }
body { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #131013; color: #e9e2e2; }
svg, img, div { position: absolute; }
.panel { left: 672px; top: 62px; width: 470px; height: 568px; overflow: hidden; clip-path: polygon(14% 0, 100% 1%, 86% 100%, 0 100%); }
.panel img { left: -560px; top: -105px; width: 1260px; }
.avatar { right: 0; bottom: 0; height: 604px; }
h1 { position: absolute; left: 70px; top: 118px; font: 800 italic 186px/.84 Barlow; text-transform: uppercase; }
p { position: absolute; left: 80px; font: 500 25px/1.5 Mono; white-space: nowrap; }
.role { top: 466px; color: #d3cff2; }
.tag { top: 508px; color: #a9a5b3; font-size: 21px; }
</style><body>
<svg width="1200" height="630" fill="#6a63cc">
  <g fill="none" stroke="#6a63cc"><ellipse cx="322" cy="272" rx="306" ry="112" stroke-width="3" transform="rotate(-12 322 272)"/><ellipse cx="310" cy="300" rx="275" ry="78" stroke-width="2" opacity=".3" transform="rotate(-13 310 300)"/></g>
  ${star(632, 92, 30)}${star(1150, 60, 30)}${star(640, 520, 24)}
  <g opacity=".85">${[0, 1, 2].flatMap((j) => [0, 1, 2, 3].filter((i) => (i + j) % 2 === 0).map((i) => `<rect x="${i * 20}" y="${570 + j * 20}" width="20" height="20"/>`)).join("")}</g>
</svg>
<div class="panel"><img src="${file("public", "layers", "panel.webp")}"></div>
<img class="avatar" src="${file("public", "avatar-static.webp")}">
<h1>Andrea<br>Noval</h1>
<p class="role">Full Stack Developer · IT Support</p>
<p class="tag">developing things_</p>
</body>`;

const dir = mkdtempSync(path.join(tmpdir(), "og-"));
try {
  const page = path.join(dir, "og.html"), shot = path.join(dir, "og.png");
  writeFileSync(page, html);
  // al doble de tamaño y reducido después: los bordes salen más finos
  execFileSync(CHROME, ["--headless=new", "--hide-scrollbars", "--allow-file-access-from-files", "--force-device-scale-factor=2", "--window-size=1200,900", `--user-data-dir=${path.join(dir, "perfil")}`, "--virtual-time-budget=4000", `--screenshot=${shot}`, pathToFileURL(page).href], { stdio: "ignore" });
  const info = await sharp(shot).extract({ left: 0, top: 0, width: 2400, height: 1260 }).resize(1200, 630).jpeg({ quality: 90, mozjpeg: true }).toFile(path.join(ROOT, "public", "og.jpg"));
  console.log(`public/og.jpg ${info.width} × ${info.height}, ${Math.round(info.size / 1024)} KB`);
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
