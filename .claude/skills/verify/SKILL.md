---
name: verify
description: Comprueba la web de Tefra de punta a punta en un navegador real. Úsala después de cualquier cambio en src/, index.html, vite.config.ts, public/ o asistente/server.mjs, y siempre antes de dar un cambio de la web por terminado.
---

# Verificar la web

1. `npm install` si falta `node_modules`. La primera vez, también `npx playwright install chromium`.
2. `npm test`: 34 pruebas del asistente. No necesita ningún modelo.
3. `npm run test:web`: compila y prueba la web en Chromium. Tarda unos 4 minutos.
4. Si algo falla, arregla la causa. No subas márgenes ni borres comprobaciones para que pase.

## Qué cubre `pruebas/web.test.mjs`

- Seis tamaños de pantalla: textos fuera de la pantalla, scroll horizontal, saltos de diseño, bloques que no aparecen y errores de consola.
- Puntos de ceniza: se apagan del todo al llegar la foto de La Geria y no vuelven hasta la noche.
- Los más pedidos: las pestañas van directas al vino elegido y no se cruzan los textos.
- Filtros: ninguna tarjeta se monta sobre otra **en ningún fotograma**, y la barra no se mueve bajo el cursor.
- Carrito con la API lenta y sin API, ficha de producto y direcciones mal formadas en el servidor.

## Lo que hay que mirar a mano

Que el resultado final sea correcto no significa que la animación lo sea: el fallo de los filtros pasó así una revisión.

- **Animación nueva o cambiada:** graba los fotogramas (`Page.startScreencast` de CDP) y míralos uno a uno.
- **Cambio visual:** haz capturas a 390 y 1440 px y míralas.
- **Safari y móviles reales:** estas pruebas solo usan Chromium. Dilo al entregar; no lo des por probado.

## Al arreglar un fallo

Añade antes una prueba que falle con el código antiguo y pase con el nuevo.
