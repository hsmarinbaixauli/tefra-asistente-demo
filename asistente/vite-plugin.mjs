// Monta el asistente dentro del servidor de Vite (dev y preview): un solo `npm run dev`.
//   // vite.config.ts
//   import asistente from './asistente/vite-plugin.mjs';
//   export default defineConfig({ plugins: [asistente()] });
import { crearAsistente } from './handler.mjs';

export default function asistente(opciones = {}) {
  let app;
  const montar = async (server) => {
    app ??= await crearAsistente(opciones);
    server.middlewares.use((req, res, next) => { app.manejar(req, res).then((hecho) => { if (!hecho) next(); }, next); });
    const e = await app.llm.estado(true);
    server.config.logger.info(e.disponible
      ? `  asistente: modelo ${e.modelo}${app.buscador.conEmbeddings ? ' + embeddings' : ' (sin índice de embeddings)'} en ${e.url}`
      : `  asistente: modelo local no disponible en ${e.url}; responde en modo básico (búsqueda sin IA)`);
  };
  return { name: 'asistente-compras', configureServer: montar, configurePreviewServer: montar };
}
