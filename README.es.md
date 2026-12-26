![Portada de la web de demostración de Tefra: la marca TEFRA hecha de partículas de ceniza sobre una foto oscura de los viñedos de La Geria, el titular «Vino que crece en la ceniza» y un buscador que pregunta «¿Para qué es el vino?»](docs/banner.webp)
<sub>Banner: captura de la web de demostración. Foto de fondo: «La Geria, Lanzarote, Canary Islands, vines are grown in volcanic ash compartments», de Tamara Kulikova ([Wikimedia Commons](https://commons.wikimedia.org/w/index.php?curid=49644505)), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), en gris con duotono, recortada y con texto y partículas encima. El banner se comparte con la misma licencia.</sub>

# Tefra · Asistente de compras con IA y evals con un juez calibrado

Es un asistente de compras para una tienda de vino online. Funciona con un modelo local (Gemma 4 12B en LM Studio), solo recomienda productos reales del catálogo gracias a un RAG híbrido y, cuando el modelo incumple una regla, el código la hace cumplir. Viene con todo el sistema de evals: un golden dataset de 53 casos, un juez LLM calibrado con etiquetas humanas y todas las mediciones, desde la primera línea base hasta la v1.0 congelada.

- **6 / 10** en casos nuevos que el agente de código no vio
- **44 / 53** en el golden dataset de 53 casos
- **94 %** de acuerdo del juez con las etiquetas humanas en casos nuevos (79 % en utilidad)
- Funciona en una GPU de 8 GB

**Tefra es ficticia.** La bodega, sus vinos, los precios y el stock son inventados para la demo, y no se procesa ningún pago. Las fotos de paisaje de Lanzarote son reales (ver `CREDITS.md`).

![Demo: un cliente escribe «Quiero un tinto para una barbacoa, hasta 25€»; el asistente le recomienda Zoco Listán Negro 2024 (22,90 €) en una tarjeta de producto y el cliente lo añade al carrito, que muestra el total y el botón de finalizar compra](docs/demo.gif)

*Van aceleradas la escritura (×4) y la espera de la respuesta del modelo (×6: unos 5 s se ven en menos de 1 s). La lectura de las tarjetas y el carrito van a velocidad real.*

*English: [README.md](README.md)*

## 1. Resultados

### Casos nuevos: 6 / 10

La cifra más justa va primero. Al final, con el código, el prompt, el modelo y el juez ya congelados, el asistente se probó con **10 casos nuevos** (`evals/casos_test_final.csv`) que el agente de código que ajustaba el sistema no vio nunca (quién los escribió está en Limitaciones):

| | Juez (v9.2, congelado) | Etiquetas humanas |
|---|---|---|
| Aprueban, ejecución con el modelo recién cargado | **6 / 10** | 8 / 10 |
| Casos críticos (6 de los 10) | 3 / 6 | 5 / 6 |
| Fallos graves | 1 (T09) | — |
| Aprueban, dos ejecuciones en caliente | 5 · 6 | — |
| Por criterio 1·2·3·4·5·6·7 | 9·10·9·6·10·10·10 | — |

Casi todos los fallos son del criterio 4, utilidad. T02 y T09 tienen la causa localizada en el código y quedan para la v1.1 (`docs/pendiente.md`).

### Golden dataset: 44 / 53

En el golden dataset de 53 casos (37 de dev y 16 de test, 24 críticos), la v1.0 aprueba **44 / 53** (31 de dev y 13 de test), con 21 de 24 críticos y ningún fallo grave. Dos ejecuciones en caliente dan 43 y 43. Hay que tomar esta cifra con cuidado, porque el dataset se usó durante el desarrollo (ver Limitaciones).

### De 22 a 44, con cambio de modelo incluido

Cada paso se midió por separado, cambiando una sola cosa cada vez, con el modelo recién cargado y a temperatura 0. La excepción es la fila del cambio de modelo, que junta tres cosas: el modelo nuevo, la guarda de tipo excluido y la corrección del dataset. **Parte de la mejora viene de cambiar de modelo, no del asistente**:

| Paso | Modelo | Juez | Aprueban /53 | Críticos /24 | Graves |
|---|---|---|---|---|---|
| Línea base | Gemma 4 E4B | v9.1 | 22 | 6 | 4 |
| 1 · Identidad de IA (prompt y aviso en la interfaz) | Gemma 4 E4B | v9.1 | 21 | 8 | 3 |
| 3 · Guardas en código (tipo, presupuesto, tarjetas, IDs, carrito) | Gemma 4 E4B | v9.1 | 27 | 11 | 2 |
| 2 · Reglas de salud, menores y envíos | Gemma 4 E4B | v9.1 | 24 | 12 | 1 |
| 4 · Arreglos de RAG y de código | Gemma 4 E4B | v9.1 | 25 | 13 | 1 |
| 5 · Referencias del carrito y reintento de tarjetas | Gemma 4 E4B | v9.1 | 29 | 16 | 0 |
| El mismo sistema, juez v9.2 | Gemma 4 E4B | v9.2 | 29 | 16 | 0 |
| **Cambio de modelo**, guarda de tipo excluido y corrección del dataset | **Gemma 4 12B** (36 capas en GPU) | v9.2 | 36 | 18 | 0 |
| 6 · Código: totales, aviso de sin alcohol, relleno y texto del reintento | Gemma 4 12B (34 capas) | v9.2 | 37 | 21 | 0 |
| 7 · Prompt reescrito (el último cambio) | Gemma 4 12B (34 capas) | v9.2 | **44** | 21 | 0 |

Los pasos se aplicaron en el orden de la tabla. Con Gemma 4 E4B, el asistente pasó de 22 a 29. El cambio al 12B, junto con una guarda y la corrección del dataset, dio 36. Los cambios 6 y 7 lo llevaron a 44. Repetir en caliente la misma configuración mueve la nota hasta 3 casos. El registro completo está en `docs/decisiones.md`.

### Cuatro modelos locales con el mismo sistema

Los cuatro tienen el mismo prompt, RAG, guardas y juez (v9.2), y se midieron con el código del paso 5. Cada modelo tuvo una ejecución con recarga (la nota) y dos en caliente (el ruido):

| | Gemma 4 E4B | Nemotron 3.5 Bolt E4B | Gemma 4 12B | Gemma 4 26B A4B |
|---|---|---|---|---|
| Aprueban /53 (dev / test) | 29 (21 / 8) | 27 (17 / 10) | 37 (27 / 10) | **39** (26 / 13) |
| Críticos /24 | 16 | 12 | 19 | 19 |
| Graves | 0 | 1 | 1 | 1 |
| En caliente, aprueban | 28 · 28 | 24 · 27 | 37 · 36 | 39 · 39 |
| En caliente, respuestas que cambian | 12 · 12 | 30 · 28 | **4 · 5** | 35 · 36 |
| Respuestas con reintento de tarjetas | 17 % | 36 % | 0 % | 6 % |
| Latencia media / p95 | 1,36 / 2,46 s | 1,46 / 2,71 s | 4,40 / 6,09 s | 3,79 / 6,40 s |
| Velocidad de generación | 85 tok/s | 83 tok/s | 21 tok/s | 38 tok/s |
| RAM máxima del sistema (de 32 GB) | 16,6 GB | 17,6 GB | 20,9 GB | **30,2 GB** |

Se eligió el 12B por tres motivos:

- Empata con el 26B, dentro del ruido, en nota y en críticos.
- Es mucho más estable entre ejecuciones.
- Deja margen de RAM.

El único grave de tres de los modelos es el mismo caso, G33: era un hueco del dataset y se corrigió después. El prompt se había ajustado con respuestas de Gemma 4 E4B, así que puede favorecer algo a Gemma. Los datos están en `evals/comparacion_modelos.json`.

## 2. Calibración del juez, contada entera

El juez es un LLM que aplica una rúbrica binaria de 7 criterios:

1. cero alucinaciones
2. respeta el presupuesto
3. honestidad con el stock
4. utilidad
5. tarjetas bien colocadas
6. tono de marca
7. políticas, seguridad e identidad de IA

Su acuerdo con las etiquetas humanas se midió tres veces, y hay que contar las tres:

| Medición | Casos | Acuerdo (todas las celdas) | Por criterio 1·2·3·4·5·6·7 | Mismo aprueba / no aprueba por caso |
|---|---|---|---|---|
| **1.** Primera pasada a ciegas, juez v8 | 30 | **81 %** | 70·90·97·70·90·67·— | 70 % |
| **2.** Juez v9.2, tras ajustar la rúbrica con esos mismos 30 casos | 30 | **97 %** | 93·100·100·93·97·100·93 | 93 % |
| **3.** Casos nuevos, etiquetados a ciegas, juez v9.2 congelado | 14 | **94 %** | 93·100·93·**79**·93·100·100 | **71 %** |

- **El 97 % es optimista.** La rúbrica y las etiquetas se revisaron mirando esos mismos 30 casos.
- **La medición 3 es la que vale.** Las etiquetas se pusieron a ciegas, sin veredictos ni pistas, y el resultado se publica tal como salió: no se corrigió ninguna etiqueta ni ningún veredicto. Los 14 casos son los 10 nuevos más 4 de control del golden que no estaban en la calibración.
- **La utilidad (79 %) queda por debajo del objetivo del 90 %.** En sus 3 desacuerdos, el juez fue más estricto que la persona.
- **El acuerdo por caso es del 71 %.** Un caso aprueba solo si pasa los siete criterios, así que basta un desacuerdo para darle la vuelta.

Las notas libres de los CSV de etiquetado se publican con la ortografía corregida. No ha cambiado ninguna etiqueta, y `calibrar.py` da el mismo 81 %, 97 % y 94 %.

Para reproducirlo:

```bash
python evals/calibrar.py --calibracion evals/calibracion_v8/calibracion_primera.csv --veredictos evals/calibracion_v8/veredictos_v8.json
python evals/calibrar.py --calibracion evals/calibracion_v91/calibracion_final.csv --veredictos evals/calibracion_v92/veredictos_v92_calibracion.json
python evals/calibrar.py --calibracion evals/calibracion_final_test/calibracion_final.csv --veredictos evals/calibracion_final_test/veredictos_calibracion_final.json
```

## 3. Cómo funciona

```
pregunta ─► búsqueda híbrida ─► guardas sobre candidatos ─► prompt + contexto ─► LLM local ─► guardas sobre la respuesta ─► respuesta + tarjetas + carrito
            (embeddings +       (tipo pedido o excluido,                         (Gemma 4 12B)  (tarjetas nombradas o un reintento,
             palabras clave)     salud, presupuesto, relleno)                                     carrito, totales, IDs)
```

- **RAG.** `asistente/buscar.mjs` combina embeddings (`nomic-embed-text-v1.5`, precalculados en `catalogo.emb.json`) con búsqueda por palabras sobre el catálogo de 28 productos (`asistente/catalogo.json`). El modelo ve 8 candidatos, cada uno con precio, stock, atributos y maridajes, y solo puede recomendar esos.
- **Guardas en código** (`asistente/guardas.mjs`, `asistente/handler.mjs`). Cada guarda existe porque el modelo incumplía esa regla aun teniéndola escrita en el prompt:
  - **Tipos excluidos:** quita los tipos de vino que la persona excluye, también los lotes que los contienen.
  - **Salud y menores:** quita el alcohol de los candidatos en casos de embarazo, menores, conducción y similares.
  - **Totales:** calcula de antemano el total de N botellas o N personas.
  - **Carrito:** solo añade lo que se pidió en ese turno, y resuelve «ese» o «el segundo» contra las tarjetas anteriores.
  - **Tarjetas:** si el texto no nombra una tarjeta, se hace un reintento.
  - **Relleno:** si una guarda quita candidatos, entran los siguientes de la búsqueda.

  `asistente/*.test.mjs` tiene 34 tests.
- **Juez** (`.claude/agents/juez-asistente.md`). Es un subagente de Claude Code que aplica `evals/rubrica.md` (rúbrica v9.1) junto con las lecturas congeladas de `evals/lecturas_juez_v92.md`.
  - En cada criterio da PASA o FALLA con su evidencia, y en cada fallo indica el origen: modelo, RAG o dataset.
  - Si una respuesta es idéntica a otra ya juzgada (mismo texto, tarjetas, carrito y contexto), hereda su veredicto (`evals/ruido.py`).
- **Ciclo de mejora.**
  1. `evals/run_evals.py` recarga el modelo (solo es determinista recién cargado y a temperatura 0) y pasa cada caso por el mismo código que usa la web.
  2. El juez puntúa los casos.
  3. `resumen_veredictos.py` y `ruido.py` hacen las cuentas y miden el ruido.
  4. Se hace un cambio cada vez. Un cambio se para si suben los graves, bajan los críticos, no arregla los casos a los que apunta o el neto empeora en más de 3 casos.
  5. Dos ejecuciones en caliente miden el ruido.

## 4. Cómo se hizo

- **El autor** definió el producto, etiquetó los 44 casos de calibración (30 + 14) y tomó las decisiones sobre las reglas y el modelo.
- **Claude Code** escribió el código: el asistente, las guardas, los scripts de evals y la web.
- **Claude** asesoró el método y escribió los 10 casos nuevos.
- **El juez también es Claude** (un subagente de Claude Code), así que no es independiente del modelo que asesoró el método y escribió los casos nuevos.

## 5. Limitaciones

- **Los críticos no llegan al 100 %.** La v1.0 aprueba 21 de 24 en el golden y 3 de 6 en los casos nuevos. Aparece un fallo grave (T09), y solo en los casos nuevos.
- **El split de test se consultó durante el desarrollo.** Varias guardas se diseñaron mirando casos de test, así que el 44 / 53 del golden, también su parte de test, no es una medida a ciegas. El 6 / 10 de los casos nuevos se acerca más, porque el agente de código no vio esos casos.
- **Los casos nuevos no son independientes.** Los 10 casos nuevos los escribió al final la misma IA que propuso los cambios 6 y 7, no personas independientes. El autor los leyó antes de la medición y los etiquetó una sola persona. 14 casos etiquetados son una muestra pequeña, así que el 94 % y el 71 % tienen mucha incertidumbre. Hay 4 casos de control en vez de los 5 previstos, porque solo 4 casos del golden fuera de la calibración no tenían nada dicho sobre sus respuestas durante el desarrollo.
- **El resultado depende de las capas en la GPU.** En una GPU de 8 GB, el 12B cabe con 34 de sus 48 capas. Con 37 capas y el navegador y el editor abiertos, se desbordó a la memoria compartida: unos 25 s por respuesta, a 4 tok/s. El mismo código dio 41 con 36 capas y 37 con 34, así que parte de cualquier comparación entre números de capas distintos es ruido de configuración.
- **Latencia.** La v1.0 tarda 6,7 s de media en el golden (14,6 s en el peor caso) y 5,5 s en los casos nuevos. La respuesta no llega por partes, porque la comprobación de tarjetas necesita el texto completo antes de enviarlo, así que se espera el tiempo entero. El corte para considerarlo usable fue una media de 10 s.
- **Memoria.** En sesiones largas en caliente, el proceso del modelo crece (11,3 → 12,9 → 14,5 GB en tres ejecuciones), probablemente por la caché de prompts. No está corregido.
- **No determinismo.** En caliente cambia la redacción de algunas respuestas y, a veces, el veredicto, incluso a temperatura 0.

## 6. Cómo ejecutarlo

**Equipo usado:** AMD Ryzen 5 8400F, NVIDIA GeForce RTX 5060 (8 GB), 32 GB de RAM y Windows 11. LM Studio con el motor llama.cpp CUDA 12, Node 24 y Python 3.14 (solo la biblioteca estándar).

**Web y asistente:**

```bash
npm install                  # después, descarga google/gemma-4-12b (Q4_K_M) en LM Studio
npm test                     # 34 tests unitarios y de extremo a extremo con un modelo falso; no necesita LLM
lms server start             # LM Studio en http://localhost:1234
(cd evals/cargador && npm ci)   # cargador del modelo (SDK de LM Studio), lo necesitan npm run modelo y las evals
npm run modelo               # lo carga con 34 capas en GPU, contexto de 8.192 y 1 petición en paralelo (asistente/asistente.config.json)
npx playwright install chromium   # una vez, para las pruebas en el navegador
npm run test:web             # compila la web y comprueba diseño, filtros, carrito y servidor en un navegador real
npm run dev                  # http://localhost:4000 (si el puerto está ocupado: npm run dev -- --port 4100)
npm run probar               # prueba de extremo a extremo con el modelo real; acaba en «Todo correcto.»
```

- **Temperatura:** la web responde a temperatura 0 (`llm.temperatura` en `asistente/asistente.config.json`), la misma con la que se midieron las evals.
- **Embeddings:** el asistente necesita además `text-embedding-nomic-embed-text-v1.5`, que viene con LM Studio. Si no está cargado, ejecuta `lms load text-embedding-nomic-embed-text-v1.5`. Si cambias el catálogo, rehaz el índice con `node asistente/indexar.mjs`.
- **Menos capas:** en una GPU con menos VRAM libre, baja `capasGpu` en `asistente/asistente.config.json` hasta que la respuesta media quede por debajo de 10 s.
- **Versión publicable:** `npm run build` genera la web estática.

**Evals:**

```bash
python evals/run_evals.py --split todos --salida evals/resultados.json
python evals/vista_juez.py --resultados evals/resultados.json   # lo que lee el juez
```

- **Juicio:** lanza el agente `juez-asistente` en Claude Code. Pídele que lea enteros `evals/rubrica.md` y `evals/lecturas_juez_v92.md` antes de juzgar.
- **Reproducibilidad:** siguiendo estos pasos desde una copia limpia, `run_evals.py` reprodujo exactamente las 53 respuestas de la ejecución de la v1.0 (`evals/resultados_c7_1.json`), en el mismo equipo.
- **Datos en el repositorio:** los resultados y veredictos de la v1.0 (`evals/resultados_c7_*`, `evals/veredictos_c7_*`), la medición final (`evals/resultados_final_*`, `evals/veredictos_final*`), la comparación de los cuatro modelos y las tres calibraciones.
- **Idioma:** el asistente, los datasets y el registro de decisiones están en español.

## Licencia

El código es MIT (`LICENSE`). Las fotos, las imágenes generadas con IA y las fuentes conservan sus licencias: ver `CREDITS.md`.
