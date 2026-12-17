import { CANVAS, hair } from "../config/layers";

/**
 * Pelo que se mueve SIN capas aparte: la cabeza se dibuja en un <canvas> WebGL y cada mechón de `hair.strands`
 * dobla la imagen a su alrededor (nada en la raíz, lo máximo en la punta). Como se deforma la imagen entera, no hay
 * recortes ni huecos que rellenar.
 *
 * Si el navegador no tiene WebGL (o lo pierde), no pasa nada: se quedan las imágenes normales, con el pelo quieto.
 */
export interface HairWarp {
  /** `bends`: cuánto se dobla cada mechón (-1..1, mismo orden que hair.strands). `angry`: qué cabeza se dibuja. */
  draw(bends: ArrayLike<number>, angry: boolean): void;
}

const N = hair.strands.length;

const VERT = `
attribute vec2 pos;
varying vec2 uv;
void main() {
  uv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D tex;
uniform sampler2D mask;  // 1 = piel (cara, oreja, cuello): ahí no se deforma nada
uniform vec2 size;       // lienzo lógico (px)
uniform vec4 strand[${N}]; // raíz.xy, punta.xy (px de lienzo)
uniform vec2 shape[${N}];  // medio ancho (px), desplazamiento de la punta (px, con signo)
varying vec2 uv;
void main() {
  vec2 p = uv * size;
  vec2 d = vec2(0.0);
  float total = 0.0;
  for (int i = 0; i < ${N}; i++) {
    vec2 axis = strand[i].zw - strand[i].xy;
    float len = length(axis);
    vec2 dir = axis / len;
    vec2 nrm = vec2(-dir.y, dir.x);
    vec2 q = p - strand[i].xy;
    float t = dot(q, dir) / len;                 // 0 en la raíz, 1 en la punta
    // Crece de la raíz a la punta y ahí se queda: lo que hay más allá de la punta (el reborde lila) se mueve
    // exactamente lo mismo que la punta, nunca más.
    float along = smoothstep(0.0, 1.0, t) * (1.0 - smoothstep(1.35, 2.0, t));
    // A los lados se apaga MUY poco a poco (campana ancha). Si se apagara en una franja estrecha, la imagen se
    // aplastaría o estiraría justo ahí, que es donde está la línea negra del contorno del mechón.
    float lat = dot(q, nrm) / shape[i].x;
    float w = along * exp(-lat * lat);
    d += nrm * (shape[i].y * w);
    total += w;
  }
  // donde se pisan varios mechones se hace la media, para que no se sumen y se pasen de rosca
  d /= max(1.0, total);
  d *= 1.0 - texture2D(mask, uv).r; // la piel (cara, oreja, cuello) no se toca
  gl_FragColor = texture2D(tex, (p - d) / size);
}`;

export async function initHairWarp(
  canvas: HTMLCanvasElement,
  calm: HTMLImageElement,
  angry: HTMLImageElement,
  onLost: () => void,
): Promise<HairWarp | null> {
  if (!N) return null;
  try {
    await Promise.all([calm.decode(), angry.decode()]);
  } catch {
    return null;
  }
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram()!;
  if (!vs || !fs) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const texture = (img: HTMLImageElement) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return t;
  };
  const textures = [texture(calm), texture(angry)];
  if (gl.getError() !== gl.NO_ERROR) return null;

  // Máscara de piel (a 1/4 de tamaño): protege cara, oreja, cuello, ojos y aros. Hay una por cara, porque
  // la enfadada no coincide al milímetro. Se saca de la propia imagen por el color y se
  // difumina mucho, para que la deformación se apague poco a poco al acercarse a la piel.
  const mw = Math.round(CANVAS.w / 4);
  const mh = Math.round(CANVAS.h / 4);
  const small = document.createElement("canvas");
  small.width = mw;
  small.height = mh;
  const ctx = small.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const skinMask = (img: HTMLImageElement) => {
    ctx.clearRect(0, 0, mw, mh);
    ctx.drawImage(img, 0, 0, mw, mh);
    const px = ctx.getImageData(0, 0, mw, mh).data;
    let a = new Float32Array(mw * mh);
    let b = new Float32Array(mw * mh);
    for (let i = 0; i < mw * mh; i++) {
      const r = px[i * 4], g = px[i * 4 + 1], bl = px[i * 4 + 2];
      const skin = r > 140 && r > g && g > 70 && r - bl > 35;
      const light = Math.min(r, g, bl) > 110; // blanco del ojo, dientes y metal
      a[i] = px[i * 4 + 3] > 128 && (skin || light) ? 1 : 0;
    }
    const R = 7; // radio del difuminado (px de la máscara = 28 px de lienzo), tres pasadas
    for (let pass = 0; pass < 6; pass++) {
      const horizontal = pass % 2 === 0;
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
        let sum = 0;
        for (let k = -R; k <= R; k++) {
          const xx = horizontal ? Math.min(mw - 1, Math.max(0, x + k)) : x;
          const yy = horizontal ? y : Math.min(mh - 1, Math.max(0, y + k));
          sum += a[yy * mw + xx];
        }
        b[y * mw + x] = sum / (2 * R + 1);
      }
      [a, b] = [b, a];
    }
    const maskPx = new Uint8Array(mw * mh);
    for (let i = 0; i < mw * mh; i++) {
      const t = Math.min(1, Math.max(0, (a[i] - 0.02) / 0.4)); // en el borde de la piel ya protege del todo
      maskPx[i] = Math.round(t * t * (3 - 2 * t) * 255);
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, mw, mh, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, maskPx);
    return t;
  };
  gl.activeTexture(gl.TEXTURE1);
  const masks = [skinMask(calm), skinMask(angry)];
  gl.activeTexture(gl.TEXTURE0);
  if (gl.getError() !== gl.NO_ERROR) return null;

  gl.uniform1i(gl.getUniformLocation(prog, "mask"), 1);
  gl.uniform1i(gl.getUniformLocation(prog, "tex"), 0);
  gl.uniform2f(gl.getUniformLocation(prog, "size"), CANVAS.w, CANVAS.h);
  gl.uniform4fv(gl.getUniformLocation(prog, "strand"), new Float32Array(hair.strands.flatMap((s) => [...s.root, ...s.tip])));
  const shapeLoc = gl.getUniformLocation(prog, "shape");
  const shape = new Float32Array(N * 2);
  // desplazamiento máximo de la punta: proporcional a lo largo que es el mechón
  const reach = hair.strands.map((s) => Math.hypot(s.tip[0] - s.root[0], s.tip[1] - s.root[1]) * hair.flex);

  // Caja que ocupa la cabeza (px de la máscara, las dos caras juntas): fuera de ella todo es transparente
  ctx.clearRect(0, 0, mw, mh);
  for (const img of [calm, angry]) ctx.drawImage(img, 0, 0, mw, mh);
  const drawn = ctx.getImageData(0, 0, mw, mh).data;
  let [x0, y0, x1, y1] = [mw, mh, 0, 0];
  for (let i = 0; i < mw * mh; i++) {
    if (!drawn[i * 4 + 3]) continue;
    const x = i % mw;
    const y = (i / mw) | 0;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
  }

  let dirty = true;
  let lost = false;
  const fit = () => {
    // resolución de pantalla, sin pasar de la de la imagen (más no aporta nada)
    const w = Math.min(calm.naturalWidth, Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2)));
    if (!w || w === canvas.width) return;
    canvas.width = w;
    canvas.height = Math.round((w * CANVAS.h) / CANVAS.w);
    gl.viewport(0, 0, canvas.width, canvas.height);
    // Solo se dibuja la zona de la cabeza, con margen para lo que se doblan las puntas: el resto del lienzo (más de la
    // mitad) es transparente y calcularlo era lo que más cargaba la gráfica. En WebGL la y va de abajo arriba.
    const m = Math.max(...reach) + 8;
    const sx = canvas.width / CANVAS.w;
    const sy = canvas.height / CANVAS.h;
    const left = Math.max(0, Math.floor((x0 * 4 - m) * sx));
    const bottom = Math.max(0, Math.floor((CANVAS.h - y1 * 4 - m) * sy));
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(left, bottom, Math.ceil((x1 * 4 + m) * sx) - left, Math.ceil((CANVAS.h - y0 * 4 + m) * sy) - bottom);
    dirty = true;
  };
  fit();
  new ResizeObserver(fit).observe(canvas);
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true;
    onLost();
  });

  let lastAngry: boolean | null = null;
  const last = new Float32Array(N).fill(NaN);
  return {
    draw(bends, angryNow) {
      if (lost) return;
      let changed = dirty || angryNow !== lastAngry;
      for (let i = 0; i < N; i++) {
        const v = bends[i] * reach[i];
        if (!(Math.abs(v - last[i]) < 0.03)) changed = true; // menos de 0,03 px no se ve: no se redibuja
        shape[i * 2] = hair.strands[i].width;
        shape[i * 2 + 1] = v;
      }
      if (!changed) return;
      for (let i = 0; i < N; i++) last[i] = shape[i * 2 + 1];
      dirty = false;
      lastAngry = angryNow;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, masks[angryNow ? 1 : 0]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures[angryNow ? 1 : 0]);
      gl.uniform2fv(shapeLoc, shape);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
