/**
 * ÚNICA fuente de verdad de la ilustración por capas.
 *
 * Todas las capas son PNG/WebP con transparencia y el MISMO tamaño de lienzo
 * (CANVAS), así que no hace falta posicionar nada: solo apilarlas.
 * Las coordenadas (pivote, centro de la cara) están en píxeles del lienzo.
 *
 * Orden de dibujado (de atrás hacia delante):
 *   backLayers → head (+ ojos dentro) → frontLayers
 */

import earringData from "./avatar-earrings.json";
import eyeData from "./avatar-eyes.json";

export const CANVAS = { w: 1672, h: 941 } as const;

export type Point = readonly [x: number, y: number];

/** Capa que solo se desplaza un poco con el ratón (parallax). */
export interface ShiftLayer {
  id: string;
  src: string;
  /** Desplazamiento máximo en px de lienzo cuando la mirada está al límite. [x, y] */
  shift: readonly [number, number];
}

export interface EyeConfig {
  id: string;
  /** Con qué cara se ve este ojo. */
  pose: "calm" | "angry";
  /** Sprite del iris (lienzo completo, transparente salvo el iris). */
  src: string;
  /** Contorno del párpado: el iris solo se ve dentro de este polígono. */
  lid: readonly Point[];
  /**
   * Recorrido horizontal del iris en px de lienzo, como desplazamiento respecto a donde está dibujado:
   * [mirando del todo a la izquierda, mirando del todo a la derecha].
   */
  range: readonly [number, number];
  /** Recorrido vertical máximo del iris (px de lienzo). */
  travelY: number;
  /** Inclinación del ojo (dy/dx): al moverse en horizontal el iris sube o baja siguiendo los párpados. */
  slope: number;
}

/** Capas por detrás de la cabeza. */
export const backLayers: ShiftLayer[] = [
  { id: "panel", src: "layers/panel.webp", shift: [-4, 0] }, // sin desplazamiento vertical: llega justo al borde inferior
  { id: "torso-rim", src: "layers/torso-rim.webp", shift: [0, 0] }, // reborde de la camiseta: quieto, como ella, pero detrás del pelo
];

export const head = {
  src: "layers/head.webp",
  /** Misma cabeza con la cara enfadada (se alterna con `src` al hacer clic en el avatar). */
  angrySrc: "layers/head-angry.webp",
  /** Punto sobre el que gira la cabeza (base del cuello). */
  pivot: [1168, 797] as Point,
  /** Centro aproximado de la cara: sirve para calcular hacia dónde mira. */
  faceCenter: [1204, 463] as Point,
  /**
   * Mirada "de reposo": la que corresponde a la pose DIBUJADA (cabeza girada un poco a la derecha y hacia abajo).
   * Rango de la mirada: -1 (izquierda/arriba) … 1 (derecha/abajo). Con la mirada = reposo no se aplica
   * ninguna transformación, así que la web se ve exactamente como tu ilustración.
   */
  restGaze: [0.25, 0.1] as readonly [number, number],
  /**
   * Movimiento máximo de la cabeza. Sin desplazamiento: solo gira alrededor de `pivot` (base del cuello), así el
   * cuello no se separa de la camiseta.
   */
  maxTranslate: [0, 0] as readonly [number, number], // px de lienzo
  maxRotateZ: 3, // deg
  maxRotateY: 8, // deg (giro "3D")
  maxRotateX: 5, // deg (asentir)
};

/** Mirada de los ojos en reposo (-1 izquierda … 1 derecha): de reojo hacia el nombre, como en el dibujo. */
export const eyeRestGaze = [-0.7, 0] as const;

/**
 * Cada cara tiene sus propios ojos (en la enfadada están un poco más abajo): se ven unos u otros según `pose`.
 * lid, range, travelY y slope los genera scripts/make_avatar_layers.mjs (avatar-eyes.json): no hace falta copiarlos a mano.
 */
export const eyes: EyeConfig[] = (["calm", "angry"] as const).flatMap((pose) =>
  (["iris-l", "iris-r"] as const).map((id) => ({
    id,
    pose,
    src: `layers/${id}${pose === "angry" ? "-angry" : ""}.webp`,
    range: eyeData[pose][id].range as unknown as readonly [number, number],
    travelY: eyeData[pose][id].travelY,
    slope: eyeData[pose][id].slope,
    lid: eyeData[pose][id].lid as unknown as readonly Point[],
  })),
);

export interface EarringConfig {
  id: string;
  /** Imagen del colgante, recortada a su tamaño (no ocupa el lienzo entero como el resto de capas). */
  src: string;
  /** Dónde va en el lienzo (px de lienzo): [x, y, ancho, alto]. */
  box: readonly [number, number, number, number];
  /** Punto del que cuelga (px de lienzo): gira sobre él. */
  pivot: Point;
  /** Multiplica la frecuencia del balanceo: con valores distintos, si hay varios, no se mueven a la vez. */
  speed: number;
}

/**
 * Pendientes: el colgante (eslabón + pincho) se balancea como un péndulo cuando la cabeza se mueve; el aro va fijo en
 * la cabeza. box y pivot los genera scripts/make_avatar_layers.mjs (avatar-earrings.json).
 */
export const earrings = {
  /** Balanceos por segundo. Más alto = más nervioso. */
  frequency: 1.5,
  /** Cuánto se frena: 0 = no para nunca, 1 = vuelve sin oscilar. */
  damping: 0.12,
  /** Empuje que recibe al mover la cabeza (grados/s por cada unidad de mirada recorrida). */
  kick: 170,
  /** Empujón extra cuando haces enfadar al avatar (grados/s). */
  poke: 260,
  /** Ángulo máximo a cada lado (grados). */
  maxAngle: 30,
  items: (
    [
      ["earring-l", 1],
    ] as const
  ).map(
    ([id, speed]): EarringConfig => ({
      id,
      src: `layers/${id}.webp`,
      box: earringData[id].box as unknown as EarringConfig["box"],
      pivot: earringData[id].pivot as unknown as Point,
      speed,
    }),
  ),
};

/** Mechón de pelo que se dobla (px de lienzo). No es una capa: deforma la imagen de la cabeza a su alrededor. */
export interface HairStrand {
  id: string;
  /** Donde el mechón sale de la melena: ahí no se mueve nada. */
  root: Point;
  /** La punta: es lo que más se mueve. */
  tip: Point;
  /** Medio ancho de la zona que arrastra consigo. */
  width: number;
}

/** Punto de la ilustración (cara normal de avatar-sheet.png, 887 × 887) → px de lienzo. Mismos SCALE y PLACE que make_avatar_layers.mjs. */
const ill = (x: number, y: number): Point => [Math.round((730 + x * 1.03) * 10) / 10, Math.round((30 + y * 1.03) * 10) / 10];
const strand = (id: string, root: Point, tip: Point, width: number): HairStrand => ({ id, root, tip, width: Math.round(width * 1.03) });

/**
 * Pelo: las puntas de la melena se balancean cuando la cabeza se mueve (src/scripts/hair-warp.ts). Con `?debug` en
 * la URL se ve cada mechón dibujado encima (raíz = punto, punta = final de la línea).
 */
export const hair = {
  /** Balanceos por segundo. */
  frequency: 1.1,
  /** Cuánto se frena: 0 = no para nunca, 1 = vuelve sin oscilar. */
  damping: 0.22,
  /** Empuje al mover la cabeza. */
  kick: 8,
  /** Empujón extra cuando haces enfadar al avatar. */
  poke: 4,
  /** Cuánto se desplaza la punta como mucho, en proporción a lo largo que es el mechón. */
  flex: 0.15,
  /** Vaivén suave permanente, como una brisa (0 = nada; 1 = lo máximo que da de sí el mechón). */
  breeze: 0.3,
  /** Coordenadas en px de la ilustración original; `ill` las pasa a lienzo. */
  strands: [
    // lado izquierdo de la imagen, de arriba abajo
    // (la raíz va bien metida en la melena: así se mueve el mechón entero y no solo el reborde de la punta)
    // (el ancho es grande a propósito: cada mechón arrastra un buen trozo de melena y se apaga muy poco a poco)
    strand("l-1", ill(225, 215), ill(135, 137), 75),
    strand("t-2", ill(385, 45), ill(212, 86), 70), // (la punta larga de arriba a la izquierda)
    strand("l-3", ill(200, 290), ill(88, 350), 75),
    strand("l-4", ill(205, 360), ill(125, 440), 70),
    strand("l-5", ill(205, 520), ill(110, 503), 70),
    strand("l-6", ill(225, 545), ill(137, 593), 70),
    strand("l-7", ill(275, 590), ill(163, 627), 75),
    strand("l-8", ill(315, 630), ill(224, 688), 75),
    // lado derecho
    strand("r-1", ill(705, 170), ill(786, 318), 85),
    strand("r-2", ill(700, 285), ill(780, 374), 75),
    strand("r-3", ill(690, 340), ill(704, 446), 70),
    strand("r-4", ill(470, 630), ill(568, 644), 65),
    // arriba
    strand("t-1", ill(520, 130), ill(517, 12), 95),
    strand("t-3", ill(665, 185), ill(722, 90), 75),
  ] as HairStrand[],
};

/** Enfado: al hacer clic en el avatar la cabeza cambia a `head.angrySrc` durante unos segundos. */
export const angry = {
  /** Cuánto dura el enfado (ms). */
  duration: 2600,
  /**
   * Mirada mientras está enfadado: sigue al ratón, pero siempre de reojo. Para enfadarlo hay que hacer clic en su cara,
   * y mirando al frente (iris centrado, rodeado de blanco) parece asustado. `minSide`: lo mínimo que se van los ojos
   * hacia un lado (0 = puede mirar al frente, 1 = siempre en el rabillo).
   */
  minSide: 0.5,
  /** Zona clicable (px de lienzo): elipse inscrita en este rectángulo, sobre la cabeza. */
  hit: { x: 815, y: 40, w: 735, h: 640 },
  /**
   * Dónde va el cartelito "no tocar" en escritorio (px de lienzo): a la derecha de la cabeza y a media altura, que es
   * la zona del lienzo que nunca se recorta. Se ancla por su borde DERECHO (`right` = hueco hasta el borde del
   * lienzo) para que el texto no se salga de la pantalla. En móvil lo recoloca el CSS de Hero.astro.
   */
  hint: { right: 14, y: 470 },
};

/** Capas por delante de la cabeza (la camiseta; también valdría un flequillo suelto). */
export const frontLayers: ShiftLayer[] = [
  // quieta y por delante de la cabeza: el cuello se mete por dentro del escote y al girar no se ve la unión
  { id: "torso", src: "layers/torso.webp", shift: [0, 0] },
  // { id: "hair-front", src: "layers/hair-front.webp", shift: [18, 10] },
];
