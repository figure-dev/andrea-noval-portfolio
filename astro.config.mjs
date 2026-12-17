import { defineConfig } from "astro/config";

// Dirección pública: con ella se montan las URLs completas de la previsualización al compartir (Base.astro).
// Netlify indica en qué despliegue estamos: los de rama (p. ej. cartoon) usan su propia dirección, para que su tarjeta
// enseñe su propia imagen; la web principal y tu ordenador usan la de siempre.
const { CONTEXT, DEPLOY_PRIME_URL } = process.env;
const site = CONTEXT && CONTEXT !== "production" && DEPLOY_PRIME_URL ? DEPLOY_PRIME_URL : "https://andrea-noval-portfolio.netlify.app";

export default defineConfig({ site });
