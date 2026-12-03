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
  /** Sprite del iris (lienzo completo, transparente salvo el iris). Sale de la lámina de ojos. */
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
  { id: "torso", src: "layers/torso.webp", shift: [0, 0] }, // quieto: la cabeza gira sobre el cuello sin despegarse
];

export const head = {
  src: "layers/head.webp",
  /** Misma cabeza con la cara enfadada (se alterna con `src` al hacer clic en el avatar). */
  angrySrc: "layers/head-angry.webp",
  /** Punto sobre el que gira la cabeza (base del cuello). */
  pivot: [1084, 824] as Point,
  /** Centro aproximado de la cara: sirve para calcular hacia dónde mira. */
  faceCenter: [1200, 455] as Point,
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

/** lid, range, travelY y slope los genera scripts/make_avatar_layers.mjs (avatar-eyes.json): no hace falta copiarlos a mano. */
export const eyes: EyeConfig[] = (["iris-l", "iris-r"] as const).map((id) => ({
  id,
  src: `layers/${id}.webp`,
  range: eyeData[id].range as unknown as readonly [number, number],
  travelY: eyeData[id].travelY,
  slope: eyeData[id].slope,
  lid: eyeData[id].lid as unknown as readonly Point[],
}));

export interface EarringConfig {
  id: string;
  /** Imagen del colgante, recortada a su tamaño (no ocupa el lienzo entero como el resto de capas). */
  src: string;
  /** Dónde va en el lienzo (px de lienzo): [x, y, ancho, alto]. */
  box: readonly [number, number, number, number];
  /** Punto del que cuelga (px de lienzo): gira sobre él. */
  pivot: Point;
  /** Multiplica la frecuencia del balanceo: con valores distintos los dos pendientes no se mueven a la vez. */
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
      ["earring-r", 1.13],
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

/** Punto de la ilustración original (1254 × 1254) → px de lienzo. Mismos SCALE y PLACE que make_avatar_layers.mjs. */
const ill = (x: number, y: number): Point => [Math.round((686 + x * 0.71) * 10) / 10, Math.round((50 + y * 0.71) * 10) / 10];
const strand = (id: string, root: Point, tip: Point, width: number): HairStrand => ({ id, root, tip, width: Math.round(width * 0.71) });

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
    // l-1 lleva las DOS puntas de encima de la oreja como un solo mechón: por separado, tan juntas y cada una a su
    // ritmo, se movían una contra otra y quedaba raro.
    strand("l-1", ill(228, 438), ill(178, 578), 110),
    strand("t-2", ill(429, 123), ill(311, 48), 110), // (arriba a la izquierda)
    strand("l-3", ill(315, 661), ill(155, 645), 110),
    strand("l-4", ill(312, 716), ill(187, 740), 110),
    strand("l-5", ill(309, 736), ill(258, 840), 100),
    strand("l-6", ill(383, 878), ill(241, 884), 110),
    strand("l-7", ill(434, 937), ill(303, 972), 110),
    strand("l-8", ill(464, 982), ill(359, 1018), 110),
    // lado derecho
    strand("r-1", ill(1042, 296), ill(1130, 440), 120),
    strand("r-2", ill(1017, 416), ill(1052, 560), 110),
    strand("r-3", ill(966, 556), ill(1028, 615), 100),
    strand("r-4", ill(927, 648), ill(1025, 678), 100),
    strand("r-5", ill(788, 922), ill(885, 912), 100),
    // arriba
    strand("t-1", ill(810, 180), ill(750, 5), 130),
  ] as HairStrand[],
};

/** Enfado: al hacer clic en el avatar la cabeza cambia a `head.angrySrc` durante unos segundos. */
export const angry = {
  /** Cuánto dura el enfado (ms). */
  duration: 2600,
  /** Zona clicable (px de lienzo): elipse inscrita en este rectángulo, sobre la cabeza. */
  hit: { x: 790, y: 55, w: 700, h: 700 },
  /**
   * Dónde va el cartelito "no tocar" en escritorio (px de lienzo): a la derecha de la cabeza y a media altura, que es
   * la zona del lienzo que nunca se recorta. Se ancla por su borde DERECHO (`right` = hueco hasta el borde del
   * lienzo) para que el texto no se salga de la pantalla. En móvil lo recoloca el CSS de Hero.astro.
   */
  hint: { right: 14, y: 470 },
};

/** Capas por delante de la cabeza (p. ej. flequillo suelto). Vacío por ahora. */
export const frontLayers: ShiftLayer[] = [
  // { id: "hair-front", src: "layers/hair-front.webp", shift: [18, 10] },
];
