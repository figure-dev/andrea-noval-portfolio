export interface Project {
  title: string;
  year: string;
  stack: string[];
  description: string;
  /** Enlace público (ficha en la tienda, web, repo…). Sin enlace, la fila no es clicable. */
  href?: string;
  /** Aclaración que se muestra bajo la descripción, p. ej. por qué no hay código ni capturas. */
  note?: string;
}

// Proyectos hechos en empresa: descritos en genérico (sin nombre del cliente, sin capturas ni código) y sin enlace.
export const projects: Project[] = [
  {
    title: "Moito por ler",
    year: "2026",
    stack: ["TypeScript", "Astro", "Capacitor", "Laravel"],
    description:
      "Red social de lectura. App Android e iOS de una comunidad de lectores, con frontend Astro empaquetado en el dispositivo y API Laravel como backend. Incluye login con Google, acceso biométrico y actualizaciones OTA.",
    note: "app publicada · código privado",
    // href: "",  ← pega aquí el enlace público (tienda o web) cuando lo tengas
  },
  {
    title: "Agente de IA para Jira",
    year: "2026",
    stack: ["TypeScript", "Node.js / Fastify", "PostgreSQL", "Docker"],
    description:
      "Agente que resuelve incidencias de Jira de principio a fin: investiga el repositorio en GitLab, implementa la corrección, la prueba en contenedores Docker aislados y la despliega en el entorno de pruebas. Avisa por correo a quien abrió la incidencia y solo publica en producción cuando esa persona confirma que funciona.",
    note: "proyecto de empresa · código privado",
  },
  {
    title: "Arnoia",
    year: "2026",
    stack: ["Vue", "TypeScript", "Capacitor", "Tailwind"],
    description:
      "App nativa para clientes de la distribuidora de libros: catálogo, pedidos, escáner de códigos de barras (ISBN), notificaciones push, biometría y actualizaciones OTA sin pasar por las stores. Disponible en 13 idiomas.",
    note: "app publicada · código privado",
    // href: "",  ← pega aquí el enlace público (tienda o web) cuando lo tengas
  },
  {
    title: "Extracción de metadatos editoriales",
    year: "2026",
    stack: ["PHP", "Laravel", "XML / ONIX", "Redis / Horizon"],
    description:
      "Pipeline que descarga y procesa a diario los feeds XML ONIX del catálogo editorial nacional. Normaliza los metadatos de los libros (autores, temáticas, formatos, portadas) mediante colas con reintentos y cargas incrementales o completas.",
    note: "proyecto de empresa · código privado",
  },
];
