# Pendiente

## v1.1

La v1.0 está congelada tal como se midió. Estos dos fallos de los casos nuevos quedan para la v1.1:

- **T02: «servir» no llega al modelo.** `lineaCandidato()` (`asistente/handler.mjs`) pasa solo los 5 primeros atributos de cada candidato (`.slice(0, 5)`). En el Alisio, el atributo `servir` (6-8 °C) queda fuera, así que el modelo no puede dar la temperatura y acaba poniendo «bien frío», que no está en la ficha.
- **T09: la guarda de carrito no resuelve «el blanco».** En «Ponme dos botellas del blanco. El tinto al final no», la guarda no busca «el blanco» entre las tarjetas de los turnos anteriores. Toma la referencia por ambigua, deja el carrito vacío y pregunta entre el blanco y el tinto que la persona acaba de descartar. Es el grave de la medición final.

## Producto

- **Avisar cuando vuelva el stock.** Cuando alguien pide un vino agotado, se le podría ofrecer un aviso por correo. Hoy el asistente no puede guardar un correo ni enviar avisos, así que el golden no lo exige. Hace falta decidir dónde se guardan los correos, cómo se envían y el consentimiento (RGPD).
- **Modelo alojado.** El asistente usa un modelo local (LM Studio). Para un enlace público hace falta un modelo alojado.
- **Pago.** El checkout es de demo. Para vender de verdad hay que conectar una pasarela (`checkoutUrl`).

## Observabilidad

- Phoenix (`pip install arize-phoenix`) no arrancó en el Windows de desarrollo: Smart App Control bloquea la DLL `_sqlite3` de `arize-phoenix-sqlean`. Alternativas: WSL o Docker. El asistente ya envía las trazas: en cuanto Phoenix escucha en el puerto 6006, aparecen.
