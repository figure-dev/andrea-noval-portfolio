# Portfolio · Andrea Noval

Astro + TypeScript. Hero con ilustración por capas cuyos **ojos y cabeza siguen al ratón**
(inspirado en [robbowen.digital](https://robbowen.digital/)).

## Ver en local

Necesitas **Node.js 22.23.4 o superior** (https://nodejs.org; comprueba con `node -v`).
Si no puedes actualizar Node: `npm install astro@5` funciona con versiones anteriores.

```bash
unzip andrea-noval-portfolio.zip
cd andrea-noval-portfolio
npm install
npm run dev
```

Abre **http://localhost:4321** y mueve el ratón.
Añade `?debug` a la URL para ver las zonas de los ojos y los valores de la mirada, o `?gaze=x,y` (de -1 a 1) para
fijar una mirada concreta.

Otros comandos:

| Comando           | Qué hace                                  |
|-------------------|-------------------------------------------|
| `npm run dev`     | Servidor de desarrollo con recarga en vivo |
| `npm run build`   | Genera la web estática en `dist/`          |
| `npm run preview` | Sirve `dist/` para probar la build         |
| `npm run check`   | Comprueba los tipos de TypeScript          |

## Estructura

```
├── public/
│   ├── layers/              ← CAPAS del avatar (webp con transparencia, mismo lienzo)
│   │   ├── panel.webp       (panel morado de fondo)
│   │   ├── torso.webp
│   │   ├── torso-rim.webp
│   │   ├── head.webp        (cabeza normal, con el blanco del ojo sin iris)
│   │   ├── head-angry.webp  (misma cabeza, cara enfadada: sale al hacer clic)
│   │   ├── iris-l.webp · iris-l-angry.webp
│   │   ├── iris-r.webp · iris-r-angry.webp
│   │   └── earring-l.webp  (colgante del pendiente)
│   └── favicon.svg
├── scripts/                 ← generadores de capas (Node + sharp)
│   ├── make_avatar_layers.mjs   (cabezas, torso e iris a partir de avatar-sheet.png)
│   └── make_panel.mjs           (panel morado de fondo)
├── src/
│   ├── config/layers.ts     ← manifiesto de capas: rutas, pivote, intensidades, enfado
│   ├── config/avatar-eyes.json ← párpados y recorrido de los iris (lo genera el script)
│   ├── scripts/hero-parallax.ts ← motor de la animación (puntero → ojos/cabeza/capas)
│   ├── components/
│   │   ├── Hero.astro       ← escenario de capas + texto, nav, tags, decoración
│   │   ├── About.astro · Work.astro · Contact.astro
│   ├── data/projects.ts     ← tus proyectos
│   ├── layouts/Base.astro
│   ├── pages/index.astro
│   └── styles/global.css    ← colores, tipografías, grano
├── avatar-sheet.png         ← ilustración de origen (cara normal + enfadada)
├── reference-sketch.png     ← boceto original de la portada
├── LAYERS.md                ← cómo regenerar las capas y ajustar el movimiento
└── README.md
```

## Cómo funciona la animación

```
.stage  (lienzo 1672×941 escalado "cover", anclado abajo-derecha)
 ├─ panel.webp         parallax lento, sentido contrario
 ├─ torso-rim.webp     quieto, reborde de la camiseta, por detrás de la cabeza
 ├─ torso.webp         quieto, por delante de la cabeza
 └─ .head              gira (rotateY/X/Z) sobre la base del cuello
     ├─ head.webp / head-angry.webp   (se alternan al hacer clic en el avatar)
     ├─ .eye  (clip-path = párpado)
     │    └─ iris-l.webp   se mueve dentro del recorte
     └─ .eye
          └─ iris-r.webp
```

1. Se calcula el vector desde **la cara del personaje** hasta el puntero (no desde el centro de la pantalla),
   normalizado a −1…1, para que realmente te mire.
2. Ese vector se suaviza con inercia distinta: **ojos rápidos** (0.35), **cabeza algo más lenta** (0.18) y **fondo más
   lento** (0.12). Primero mueves los ojos y luego la cabeza te sigue: se siente natural.
3. Sin ratón (o tras 4 s quieto) hace microgestos aleatorios con los ojos.
4. Respeta `prefers-reduced-motion`, se pausa fuera de pantalla y funciona con táctil.

## Qué personalizar primero

1. **Textos**: `Hero.astro` (nombre, frase, tags), `About.astro`, `Contact.astro`.
2. **Proyectos**: `src/data/projects.ts`.
3. **Avatar**: para cambiar el dibujo o ajustar el movimiento, sigue `LAYERS.md`.
4. **Previsualización al compartir** (LinkedIn, WhatsApp…): título y descripción en `src/layouts/Base.astro`; la imagen
   `public/og.jpg` se regenera con `node scripts/make_og.mjs` (si cambias el avatar, vuelve a ejecutarlo). La dirección
   de la web está en `astro.config.mjs`.
5. **Colores**: variables CSS en `src/styles/global.css` (`--accent` es el violeta).
6. **Publicar**: `npm run build` y sube `dist/` a Netlify / Vercel / GitHub Pages / Cloudflare Pages.
