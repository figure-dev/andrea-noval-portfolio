import { CANVAS, angry as angryCfg, earrings as earCfg, eyeRestGaze, hair as hairCfg, head as headCfg } from "../config/layers";
import { initHairWarp, type HairWarp } from "./hair-warp";

interface Vec {
  x: number;
  y: number;
}

const clamp = (v: number, min = -1, max = 1) => Math.min(max, Math.max(min, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Suavizado `t` por fotograma a 120 fps, ajustado al tiempo real: se mueve igual de rápido en cualquier pantalla. */
const smooth = (t: number, dt: number) => 1 - Math.pow(1 - t, dt * 120);
/** Respuesta más sensible cerca del personaje y sin pasarse lejos. */
const ease = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.8);

export function initHeroParallax(root: HTMLElement): void {
  const stage = root.querySelector<HTMLElement>("[data-stage]");
  const head = root.querySelector<HTMLElement>("[data-head]");
  if (!stage || !head) return;

  const shiftLayers = [...root.querySelectorAll<HTMLElement>("[data-shift]")].map((el) => ({
    el,
    x: Number(el.dataset.shiftX ?? 0),
    y: Number(el.dataset.shiftY ?? 0),
  }));
  const irises = [...root.querySelectorAll<HTMLElement>("[data-iris]")].map((el) => ({
    el,
    min: Number(el.dataset.rangeMin ?? 0),
    max: Number(el.dataset.rangeMax ?? 0),
    y: Number(el.dataset.travelY ?? 0),
    slope: Number(el.dataset.slope ?? 0),
  }));
  const floaters = [...root.querySelectorAll<HTMLElement>("[data-float]")].map((el) => ({
    el,
    k: Number(el.dataset.float ?? 1),
  }));
  // Colgantes de los pendientes: péndulos (ángulo en grados, positivo = la punta se va a la izquierda)
  const swingers = [...root.querySelectorAll<HTMLElement>("[data-earring]")].map((el, i) => ({
    el,
    speed: Number(el.dataset.speed ?? 1),
    dir: i % 2 ? -1 : 1,
    angle: 0,
    vel: 0,
  }));
  const hud = root.querySelector<HTMLElement>("[data-hud]");

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Depuración: ?gaze=0.8,-0.3 fija la mirada (rango -1..1) para revisar una pose concreta sin mover el ratón
  const params = new URLSearchParams(location.search);
  const forced = params.get("gaze")?.split(",").map(Number);
  const forcedGaze: Vec | null = forced && forced.length === 2 && forced.every(Number.isFinite) ? { x: forced[0], y: forced[1] } : null;
  // ?swing=20 deja los pendientes quietos en ese ángulo (grados)
  const forcedSwing = params.has("swing") && Number.isFinite(Number(params.get("swing"))) ? Number(params.get("swing")) : null;

  // ?hair=1 deja todos los mechones de pelo doblados a tope hacia un lado (-1 = hacia el otro)
  // Con varios valores (?hair=1,-1,0.5) se reparten por turnos entre los mechones: sirve para ver vecinos doblados
  // en sentidos distintos.
  const hairList = (params.get("hair") ?? "").split(",").map(Number);
  const forcedHair = params.has("hair") && hairList.every(Number.isFinite) ? hairList : null;

  // Mechones de pelo: cada uno se dobla hacia los lados de su eje raíz→punta (bend -1..1)
  const strands = hairCfg.strands.map((s, i) => {
    const len = Math.hypot(s.tip[0] - s.root[0], s.tip[1] - s.root[1]) || 1;
    return {
      // perpendicular al mechón: hacia ahí se dobla con bend positivo
      nx: -(s.tip[1] - s.root[1]) / len,
      ny: (s.tip[0] - s.root[0]) / len,
      speed: 0.85 + ((i * 37) % 30) / 100, // cada mechón a su ritmo
      phase: i * 1.7,
      bend: 0,
      vel: 0,
    };
  });
  const bends = new Float32Array(strands.length);
  let warp: HairWarp | null = null;
  const fx = root.querySelector<HTMLCanvasElement>("[data-head-fx]");
  const [calmImg, angryImg] = [head.querySelector<HTMLImageElement>(".head__calm"), head.querySelector<HTMLImageElement>(".head__angry")];
  if (fx && calmImg && angryImg && (!reduceMotion || forcedHair !== null)) {
    const off = () => {
      warp = null;
      head.classList.remove("has-fx");
    };
    initHairWarp(fx, calmImg, angryImg, off).then((w) => {
      if (!w) return;
      w.draw(bends, stage.classList.contains("is-angry"));
      warp = w;
      head.classList.add("has-fx");
    });
  }

  // Al enfadar al avatar la cabeza se sacude: pendientes y pelo reciben un empujón
  root.addEventListener("avatar:poke", () => {
    for (const s of swingers) s.vel += s.dir * earCfg.poke * (0.7 + Math.random() * 0.6);
    for (const s of strands) s.vel += (Math.random() < 0.5 ? -1 : 1) * hairCfg.poke * (0.5 + Math.random() * 0.5);
  });

  // Escala lienzo → pantalla (el stage se adapta al viewport con CSS)
  let scale = stage.clientWidth / CANVAS.w;
  new ResizeObserver(() => (scale = stage.clientWidth / CANVAS.w)).observe(stage);

  // Dónde está la cara en pantalla: los ojos te miran a ti, no al centro de la web
  const faceOnScreen = (): Vec => {
    const r = stage.getBoundingClientRect();
    return {
      x: r.left + (headCfg.faceCenter[0] / CANVAS.w) * r.width,
      y: r.top + (headCfg.faceCenter[1] / CANVAS.h) * r.height,
    };
  };

  const pointer: Vec = { x: innerWidth * 0.5, y: innerHeight * 0.5 };
  let hasPointer = false;
  let lastMove = 0;

  const onMove = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    hasPointer = true;
    lastMove = performance.now();
  };
  addEventListener("pointermove", onMove, { passive: true });
  addEventListener("pointerdown", onMove, { passive: true });
  // Si el ratón sale de la ventana, vuelve a mirar al frente
  document.documentElement.addEventListener("mouseleave", () => (hasPointer = false));

  // Estado suavizado: los ojos son más rápidos que la cabeza (primero miras, luego giras)
  const eye: Vec = { x: eyeRestGaze[0], y: eyeRestGaze[1] };
  const headS: Vec = { x: headCfg.restGaze[0], y: headCfg.restGaze[1] };
  const body: Vec = { x: headCfg.restGaze[0], y: headCfg.restGaze[1] };

  // Microgestos de los ojos cuando no hay ratón
  let saccade: Vec = { x: 0, y: 0 };
  let nextSaccade = 0;

  let visible = true;
  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting), { threshold: 0 }).observe(root);

  // Para los pendientes: instante y posición de la cabeza en el fotograma anterior
  let prevT = 0;
  let prevH: Vec | null = null;

  let angrySide = -1;

  let raf = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible) return;

    // 1) Vector de mirada normalizado (-1..1) desde la cara hasta el puntero
    const face = faceOnScreen();
    const idle = !forcedGaze && (!hasPointer || now - lastMove > 4000);
    let g: Vec;
    const rest: Vec = { x: headCfg.restGaze[0], y: headCfg.restGaze[1] };
    if (forcedGaze) {
      g = forcedGaze;
    } else if (reduceMotion) {
      g = { ...rest };
    } else if (idle) {
      if (now > nextSaccade) {
        saccade = { x: (Math.random() - 0.5) * 0.7, y: (Math.random() - 0.5) * 0.4 };
        nextSaccade = now + 1200 + Math.random() * 2600;
      }
      // En reposo vuelve a la pose dibujada, con pequeñas derivas alrededor
      g = {
        x: rest.x + saccade.x * 0.6 + Math.sin(now / 2400) * 0.1,
        y: rest.y + saccade.y * 0.6 + Math.cos(now / 3100) * 0.07,
      };
    } else {
      const range = Math.max(innerWidth, innerHeight) * 0.45;
      g = { x: ease(clamp((pointer.x - face.x) / range)), y: ease(clamp((pointer.y - face.y) / range)) };
    }

    // Objetivo de los ojos: en reposo, la mirada de reojo del dibujo (eyeRestGaze); con puntero, la mirada normal;
    // enfadado, hacia el ratón pero siempre de reojo (angry.minSide)
    const isAngry = stage.classList.contains("is-angry");
    // Lado hacia el que mira enfadado. El margen entre los dos umbrales evita que los ojos salten de un lado a otro
    // cuando el ratón está justo en medio. Sin ratón, hacia la izquierda, como en el dibujo.
    if (idle || g.x < 0.08) angrySide = -1;
    else if (g.x > 0.22) angrySide = 1;
    const ge: Vec =
      isAngry && !forcedGaze
        ? { x: angrySide * (angryCfg.minSide + (1 - angryCfg.minSide) * clamp(g.x * angrySide, 0, 1)), y: g.y }
        : !forcedGaze && (reduceMotion || idle)
        ? {
            x: Math.min(1.05, g.x - rest.x + eyeRestGaze[0]),
            y: g.y - rest.y + eyeRestGaze[1],
          }
        : g;

    // 2) Suavizado: inercia distinta por parte del cuerpo (con ?gaze= se salta: la pose se aplica al instante)
    const dt = Math.min(0.05, Math.max(0, (now - prevT) / 1000));
    prevT = now;
    const step = (t: number) => (forcedGaze ? 1 : smooth(t, dt));
    const [kEye, kHead, kBody] = [step(0.35), step(0.18), step(0.12)];
    eye.x = lerp(eye.x, ge.x, kEye);
    eye.y = lerp(eye.y, ge.y, kEye);
    headS.x = lerp(headS.x, g.x, kHead);
    headS.y = lerp(headS.y, g.y, kHead);
    body.x = lerp(body.x, g.x, kBody);
    body.y = lerp(body.y, g.y, kBody);

    // 3) Aplicar transformaciones (todo relativo a la pose dibujada)
    const hx = headS.x - headCfg.restGaze[0];
    const hy = headS.y - headCfg.restGaze[1];
    const bx = body.x - headCfg.restGaze[0];
    const by = body.y - headCfg.restGaze[1];
    const [mx, my] = headCfg.maxTranslate;
    head.style.transform =
      `perspective(1400px) translate3d(${hx * mx * scale}px, ${hy * my * scale}px, 0) ` +
      `rotateY(${hx * headCfg.maxRotateY}deg) rotateX(${-hy * headCfg.maxRotateX}deg) ` +
      `rotateZ(${hx * headCfg.maxRotateZ}deg)`;

    for (const i of irises) {
      // Los dos iris ocupan la misma posición relativa dentro de su ojo (t): así miran al mismo sitio y no bizquea.
      // En horizontal siguen la inclinación del ojo para no esconderse bajo el párpado.
      const t = (clamp(eye.x) + 1) / 2;
      const dx = lerp(i.min, i.max, t);
      const dy = dx * i.slope + clamp(eye.y) * i.y;
      i.el.style.transform = `translate3d(${dx * scale}px, ${dy * scale}px, 0)`;
    }
    // Pendientes: muelle amortiguado. Cuelgan en vertical aunque la cabeza se incline (target) y se quedan atrás
    // cuando la cabeza se mueve (kick), así que al parar siguen balanceándose un rato.
    const dhx = prevH ? hx - prevH.x : 0;
    const dhy = prevH ? hy - prevH.y : 0;
    prevH = { x: hx, y: hy };
    for (const s of swingers) {
      if (forcedSwing !== null) {
        s.angle = forcedSwing;
      } else if (reduceMotion) {
        s.angle = 0;
      } else {
        const w = 2 * Math.PI * earCfg.frequency * s.speed;
        const target = -hx * headCfg.maxRotateZ;
        s.vel += (-w * w * (s.angle - target) - 2 * earCfg.damping * w * s.vel) * dt + earCfg.kick * (dhx + 0.35 * dhy * s.dir);
        s.angle += s.vel * dt;
        if (Math.abs(s.angle) > earCfg.maxAngle) {
          s.angle = Math.sign(s.angle) * earCfg.maxAngle;
          s.vel *= -0.3; // tope: rebota un poco
        }
      }
      s.el.style.transform = `rotate(${s.angle.toFixed(2)}deg)`;
    }
    // Pelo: igual que los pendientes, pero más blando. El empuje es la parte del movimiento de la cabeza que va de
    // lado respecto al mechón (el pelo se queda atrás), más un vaivén suave de fondo.
    if (warp) {
      for (const [i, s] of strands.entries()) {
        if (forcedHair !== null) {
          s.bend = forcedHair[i % forcedHair.length];
        } else {
          const w = 2 * Math.PI * hairCfg.frequency * s.speed;
          const target = hairCfg.breeze * Math.sin((now / 1000) * 1.3 * s.speed + s.phase);
          s.vel += (-w * w * (s.bend - target) - 2 * hairCfg.damping * w * s.vel) * dt - hairCfg.kick * (dhx * s.nx + 0.5 * dhy * s.ny);
          s.bend = clamp(s.bend + s.vel * dt);
        }
        bends[i] = s.bend;
      }
      warp.draw(bends, isAngry);
    }
    for (const l of shiftLayers) {
      l.el.style.transform = `translate3d(${bx * l.x * scale}px, ${by * l.y * scale}px, 0)`;
    }
    for (const f of floaters) {
      f.el.style.transform = `translate3d(${bx * f.k * -10}px, ${by * f.k * -10}px, 0)`;
    }

    if (hud) {
      hud.textContent = `gaze ${g.x.toFixed(2)}, ${g.y.toFixed(2)} · eye ${eye.x.toFixed(2)}, ${eye.y.toFixed(2)} · ${idle ? "idle" : "pointer"}`;
    }
  };
  raf = requestAnimationFrame(frame);

  // Limpieza por si algún día usas View Transitions
  document.addEventListener("astro:before-swap", () => cancelAnimationFrame(raf), { once: true });
}
