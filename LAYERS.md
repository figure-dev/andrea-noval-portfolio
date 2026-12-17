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
| `head.webp`    | Cabeza + pelo + orejas + aros de los pendientes + cuello. **Ojos SIN iris** (solo el blanco del ojo y los párpados/pestañas) y **sin los colgantes** de los pendientes (detrás va pintado el pelo) | Gira, se desplaza, asiente |
| `earring-l.webp` | El colgante del pendiente (eslabón + pincho). Es la única capa recortada a su tamaño, no a lienzo completo: su sitio y su punto de giro están en `src/config/avatar-earrings.json` | Va con la cabeza y se balancea como un péndulo |
| `iris-l.webp`, `iris-r.webp` | Solo el iris de cada ojo (l = el del lado izquierdo de la imagen) | Se mueven dentro del párpado |
| `head-angry.webp`, `iris-l-angry.webp`, `iris-r-angry.webp` | Lo mismo para la cara enfadada | Igual |
| `torso-rim.webp` | Reborde lila de la camiseta, por detrás de la cabeza | Quieta |
| `torso.webp`   | Camiseta y hombros, por delante del cuello | Quieta |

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
- `angry` → duración del enfado, cuánto mira de reojo mientras tanto (`minSide`) y zona clicable.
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

Las capas del personaje salen de una sola imagen, `avatar-sheet.png`: la misma pose dos veces, a la izquierda la cara
normal y a la derecha la enfadada.

```bash
node scripts/make_avatar_layers.mjs
```

- `head.webp` y `head-angry.webp`: las dos cabezas, con el blanco del ojo liso (sin iris) y sin el colgante.
- El piercing de la nariz lo dibuja el script sobre las dos cabezas: sitio y tamaño en `NOSE_RING` (`null` lo quita).
  A la cara normal le añade además la sombra de la aleta (`NOSE_WING`), que en la lámina solo tiene la enfadada.
- `torso.webp`: la camiseta (de la cara normal). Va **por delante** de la cabeza: el cuello se mete por dentro del
  escote y así no se ve la unión al girar.
- `iris-l.webp`, `iris-r.webp` y `iris-l-angry.webp`, `iris-r-angry.webp`: los iris de cada cara. Se redibujan
  enteros (en la ilustración los tapa el párpado) con el color y la posición del dibujo. Tamaño: `EYE.irisW` e
  `EYE.irisH`. Pupila: `PUPIL` (0 = sin pupila).
- `earring-l.webp`: el colgante del pendiente, recortado dentro de la caja `REGIONS.earrings` (el borde de arriba de la
  caja es el punto del que cuelga).
- `public/avatar-static.webp`: el avatar fijo de la sección de contacto.
- Escribe `src/config/avatar-eyes.json` (párpados y recorrido de los iris de cada cara) y
  `src/config/avatar-earrings.json` (sitio y punto de giro del colgante); `layers.ts` los lee solo.
- No toca `panel.webp`: el panel morado de fondo se genera aparte con `node scripts/make_panel.mjs`.
- Tamaño y posición del avatar: `SCALE` y `PLACE` al principio del script (y los mismos números en `ill`, en
  `layers.ts`). Las regiones (`REGIONS`) están en píxeles de la ilustración; si cambias de dibujo o de pose hay que
  revisarlas, igual que los mechones de `hair.strands`.
- El morado del dibujo se cambia por el lila de la web: si cambias `--accent` en `global.css`, cambia también `ACCENT` en
  el script y vuelve a ejecutarlo.
- Los adornos sueltos (rayitas y rayo) son `POSES.*.extras`: con una caja vacía (`[[0, 0], [0, 0]]`) desaparecen.

## Ideas para ampliar

- **Parpadeo**: añade `eyelids.webp` encima de los iris (dentro de `.head`) y alterna `opacity` 0↔1 durante
  ~120 ms cada 3–6 s con `setTimeout` aleatorio.
- **Mirada con el móvil**: usa `deviceorientation` en `hero-parallax.ts` para sustituir al puntero.
- **Cabeza más "3D"**: sube `maxRotateY` y separa en más capas (flequillo, orejas) con `shift` distintos.
