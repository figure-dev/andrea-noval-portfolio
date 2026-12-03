# Cómo cortar tu ilustración en capas

El proyecto ya funciona con **capas placeholder** generadas automáticamente desde tu boceto
(`public/layers/*.webp`). Se ve bien, pero al estar recortadas "a máscara" hay pequeños artefactos en los bordes
del pelo. Para el resultado final, corta la ilustración de verdad en tu programa (Photoshop, Krita, Photopea,
Procreate…) y sustituye los archivos. **No hay que tocar código**, solo `src/config/layers.ts` si añades capas.

## Reglas de oro

1. **Mismo lienzo para todas las capas**: 1672 × 941 px (o el doble, 3344 × 1882, para pantallas retina; si cambias
   la proporción actualiza `CANVAS` en `src/config/layers.ts`).
2. **PNG o WebP con transparencia**. Cada capa lleva su contenido *en su posición original*; no recortes al tamaño
   del objeto. Así se apilan sin posicionar nada.
3. **Rellena lo que queda oculto**: al mover la cabeza se descubre lo que había detrás. Pinta (aunque sea a lo
   rápido) el pelo por detrás de la oreja, el cuello bajo la barbilla, el panel detrás del pelo, etc.
4. **Los textos y adornos NO van en la imagen** (nombre, nav, tags, estrellas, órbita, tablero de ajedrez…): ya
   son HTML/SVG/CSS en `Hero.astro`. Exporta el fondo sin ellos.

## Capas que usa el proyecto (de atrás hacia delante)

| Archivo        | Qué contiene                                                    | Movimiento |
|----------------|-----------------------------------------------------------------|------------|
| `panel.webp`   | El panel morado de textura tras el personaje, **completo** (rellena la zona que tapa la cabeza) | Muy lento, en sentido contrario |
| `torso.webp`   | Camiseta y hombros                                               | Casi nada |
| `head.webp`    | Cabeza + pelo + orejas + aros de los pendientes + cuello. **Ojos SIN iris** (solo el blanco del ojo y los párpados/pestañas) y **sin los colgantes** de los pendientes (detrás va pintado el pelo) | Gira, se desplaza, asiente |
| `earring-l.webp`, `earring-r.webp` | El colgante de cada pendiente (eslabón + pincho). Son las únicas capas recortadas a su tamaño, no a lienzo completo: su sitio y su punto de giro están en `src/config/avatar-earrings.json` | Van con la cabeza y se balancean como un péndulo |
| `iris-l.webp`  | Solo el iris+pupila+brillo del ojo izquierdo (el del lado izquierdo de la imagen) | Se mueve dentro del párpado |
| `iris-r.webp`  | Idem, ojo derecho                                                | Idem |

### Capas opcionales para más profundidad (recomendado)

Añádelas a `backLayers` / `frontLayers` en `src/config/layers.ts` (ahí hay un ejemplo comentado):

- `hair-front.webp` → mechones del flequillo sobre la cara. Se mueve **más** que la cabeza → mucha sensación 3D.
- `hair-back.webp` → pelo de detrás de las orejas/nuca. Se mueve **menos** que la cabeza.
- `eyelids.webp` (párpados cerrados) → si quieres parpadeo (ver "Ideas" abajo).

## Ajustar el movimiento

Abre la web con `?debug` al final de la URL (`http://localhost:4321/?debug`): abajo a la izquierda ves la mirada en
vivo, en magenta la zona por la que se mueve cada iris y en verde la zona clicable del avatar. Con `?gaze=x,y` (rango -1..1, por
ejemplo `/?gaze=1,0.5`) fijas una mirada concreta sin mover el ratón.

En `src/config/layers.ts`:

- `head.pivot` → punto de giro de la cabeza (base del cuello).
- `head.faceCenter` → punto desde el que se calcula hacia dónde mira.
- `head.maxRotate*` → cuánto gira la cabeza.
- `eyeRestGaze` → hacia dónde miran los ojos cuando no hay ratón.
- `angry` → duración del enfado y zona clicable.
- `hair` → balanceo del pelo. No usa capas: cada mechón de `hair.strands` (raíz, punta y ancho) dobla la imagen de
  la cabeza a su alrededor (`src/scripts/hair-warp.ts`, con WebGL; sin WebGL el pelo se queda quieto). Ajustes:
  `frequency`, `damping`, `kick`, `poke`, `flex` (cuánto se dobla) y `breeze` (vaivén suave permanente; 0 lo quita).
  Con `?debug` se ven los mechones dibujados encima y con `?hair=1` (o `-1`) se quedan doblados a tope hacia un lado.
  Para añadir un mechón, apunta raíz y punta en px de la ilustración original y añade una línea a `strands`.
- `earrings` → balanceo de los pendientes: `frequency` (rapidez), `damping` (cuánto tarda en pararse), `kick` (cuánto
  se mueven al girar la cabeza), `poke` (sacudida al enfadar al avatar) y `maxAngle` (tope). Con `?swing=20` en la URL
  se quedan quietos en ese ángulo, para revisar cómo se ven inclinados.

La velocidad con la que cabeza y ojos siguen al ratón está en `src/scripts/hero-parallax.ts` (los `lerp` del paso 2).

## Regenerar las capas del avatar

Las capas del personaje salen de tres imágenes:

- `avatar-calm.png` y `avatar-angry.png` (1254 × 1254): la misma pose con la cara normal y la enfadada.
- `avatar-eyes-sheet.png`: lámina con pares de ojos (3 columnas × 6 filas, fondo transparente). De ella se usa
  solo el iris.

```bash
node scripts/make_avatar_layers.mjs
```

- `head.webp` y `head-angry.webp`: las dos cabezas con sus ojos (párpados y pestañas del dibujo) y el blanco del ojo
  liso, sin iris.
- `torso.webp`: la camiseta (sale de `avatar-calm.png`).
- `iris-l.webp` e `iris-r.webp`: el iris de la lámina (el par elegido en `IRIS.frame`: columna, fila) escalado a cada
  ojo, con pupila redonda. Es lo que se mueve dentro del párpado. `IRIS.size` cambia su tamaño.
- `earring-l.webp` y `earring-r.webp`: los colgantes de los pendientes, recortados de la cabeza (se detectan por su
  color gris dentro de las cajas `REGIONS.earrings`; el borde de arriba de cada caja es el punto del que cuelgan).
- Escribe `src/config/avatar-eyes.json` (párpados y recorrido de los iris) y `src/config/avatar-earrings.json` (sitio
  y punto de giro de los colgantes); `layers.ts` los lee solo.
- No toca `panel.webp`: el panel morado de fondo se genera aparte con `node scripts/make_panel.mjs`.
- Tamaño y posición del avatar: `SCALE` y `PLACE` al principio del script. Las regiones (`REGIONS`)
  están en píxeles de la ilustración; si cambias de dibujo o de pose hay que revisarlas.

## Ideas para ampliar

- **Parpadeo**: añade `eyelids.webp` encima de los iris (dentro de `.head`) y alterna `opacity` 0↔1 durante
  ~120 ms cada 3–6 s con `setTimeout` aleatorio.
- **Mirada con el móvil**: usa `deviceorientation` en `hero-parallax.ts` para sustituir al puntero.
- **Cabeza más "3D"**: sube `maxRotateY` y separa en más capas (flequillo, orejas) con `shift` distintos.
